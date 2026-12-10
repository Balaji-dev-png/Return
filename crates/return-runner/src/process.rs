//! Cross-platform process execution & kill-tree isolation for Windows x64 and Linux x64.
//!
//! - **Windows**: Win32 Job Object (`JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE`) so Stop terminates
//!   the full process tree cleanly (including grandchildren), plus `GenerateConsoleCtrlEvent` for Ctrl+C.
//! - **Linux**: Dedicated session/process group (`setsid` / `setpgid(0, 0)`) and kill-tree via
//!   `kill(-pgid, SIGTERM)` followed by grace period and `kill(-pgid, SIGKILL)`.

use serde::{Deserialize, Serialize};
use std::io::{Read, Write};
use std::path::Path;
use std::process::{Child, Command, Stdio};
use std::time::{Duration, Instant};
use thiserror::Error;

#[derive(Debug, Error)]
pub enum ProcessError {
    #[error("Workspace is in Restricted Mode. Trust the workspace to execute local code.")]
    UntrustedWorkspace,
    #[error("Failed to spawn process `{program}`: {source}")]
    Spawn {
        program: String,
        #[source]
        source: std::io::Error,
    },
    #[error("I/O error while communicating with child process: {0}")]
    Io(#[from] std::io::Error),
    #[error("OS process-group / Job Object error: {0}")]
    Isolation(String),
}

pub type ProcessResult<T> = Result<T, ProcessError>;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ProcessRunOutput {
    pub stdout: String,
    pub stderr: String,
    pub exit_code: i32,
    pub signal: Option<i32>,
    pub duration_ms: u64,
    pub killed_by_timeout: bool,
}

/// Manages a running child process and guarantees full process-tree termination on Stop.
pub struct ManagedProcess {
    child: Child,
    #[cfg(windows)]
    job_handle: isize,
    #[cfg(unix)]
    pgid: i32,
}

impl ManagedProcess {
    /// Spawns `program` with `args` in `cwd`, placing it inside a Windows Job Object
    /// or Linux session/process group so Stop can kill the entire process tree.
    pub fn spawn(
        program: &str,
        args: &[String],
        cwd: &Path,
        workspace_trusted: bool,
    ) -> ProcessResult<Self> {
        if !workspace_trusted {
            return Err(ProcessError::UntrustedWorkspace);
        }

        let mut cmd = Command::new(program);
        cmd.args(args)
            .current_dir(cwd)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());

        #[cfg(unix)]
        {
            use std::os::unix::process::CommandExt;
            // Start child in its own session & process group (`setsid`) so `kill(-pgid, ...)`
            // cleanly tears down the entire tree on Stop.
            unsafe {
                cmd.pre_exec(|| {
                    if libc::setsid() == -1 {
                        let _ = libc::setpgid(0, 0);
                    }
                    Ok(())
                });
            }
        }

        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            const CREATE_NEW_PROCESS_GROUP: u32 = 0x0000_0200;
            cmd.creation_flags(CREATE_NEW_PROCESS_GROUP);
        }

        let child = cmd.spawn().map_err(|source| ProcessError::Spawn {
            program: program.to_string(),
            source,
        })?;

        #[cfg(unix)]
        let pgid = child.id() as i32;

        #[cfg(windows)]
        let job_handle = attach_windows_job_object(&child)?;

        Ok(Self {
            child,
            #[cfg(windows)]
            job_handle,
            #[cfg(unix)]
            pgid,
        })
    }

    pub fn pid(&self) -> u32 {
        self.child.id()
    }

    /// Sends a graceful Ctrl+C / SIGINT interrupt to the running process group.
    pub fn send_ctrl_c(&self) -> ProcessResult<()> {
        #[cfg(unix)]
        {
            let res = unsafe { libc::kill(-self.pgid, libc::SIGINT) };
            if res != 0 {
                return Err(ProcessError::Isolation(
                    std::io::Error::last_os_error().to_string(),
                ));
            }
            Ok(())
        }
        #[cfg(windows)]
        {
            use windows_sys::Win32::System::Console::{GenerateConsoleCtrlEvent, CTRL_C_EVENT};
            let ok = unsafe { GenerateConsoleCtrlEvent(CTRL_C_EVENT, self.child.id()) };
            if ok == 0 {
                return Err(ProcessError::Isolation(
                    "GenerateConsoleCtrlEvent failed; use kill_tree() to terminate Job Object".into(),
                ));
            }
            Ok(())
        }
    }

    /// Terminates the entire process tree:
    /// - Linux: `SIGTERM` to `-pgid`, waits up to `grace_ms`, then escalates to `SIGKILL`.
    /// - Windows: `TerminateJobObject` on the assigned Win32 Job Object.
    pub fn kill_tree(&mut self, grace_ms: u64) -> ProcessResult<()> {
        #[cfg(unix)]
        {
            unsafe {
                let _ = libc::kill(-self.pgid, libc::SIGTERM);
            }
            let deadline = Instant::now() + Duration::from_millis(grace_ms);
            while Instant::now() < deadline {
                if let Ok(Some(_)) = self.child.try_wait() {
                    return Ok(());
                }
                std::thread::sleep(Duration::from_millis(25));
            }
            unsafe {
                let _ = libc::kill(-self.pgid, libc::SIGKILL);
            }
            let _ = self.child.wait();
            Ok(())
        }
        #[cfg(windows)]
        {
            let _ = grace_ms;
            use windows_sys::Win32::System::JobObjects::TerminateJobObject;
            if self.job_handle != 0 {
                unsafe {
                    let _ = TerminateJobObject(self.job_handle as _, 130);
                }
            }
            let _ = self.child.kill();
            let _ = self.child.wait();
            Ok(())
        }
    }

    /// Writes optional `stdin_data`, closes stdin, waits up to `timeout` (killing the full tree
    /// on timeout), and collects stdout, stderr, exit code, and signal.
    pub fn run_to_completion(
        mut self,
        stdin_data: Option<&str>,
        timeout: Duration,
    ) -> ProcessResult<ProcessRunOutput> {
        let started = Instant::now();

        if let Some(mut stdin) = self.child.stdin.take() {
            if let Some(payload) = stdin_data {
                let _ = stdin.write_all(payload.as_bytes());
                let _ = stdin.flush();
            }
            drop(stdin);
        }

        let mut stdout_pipe = self.child.stdout.take();
        let mut stderr_pipe = self.child.stderr.take();

        let stdout_thread = std::thread::spawn(move || {
            let mut buf = String::new();
            if let Some(ref mut pipe) = stdout_pipe {
                let _ = pipe.read_to_string(&mut buf);
            }
            buf
        });

        let stderr_thread = std::thread::spawn(move || {
            let mut buf = String::new();
            if let Some(ref mut pipe) = stderr_pipe {
                let _ = pipe.read_to_string(&mut buf);
            }
            buf
        });

        let mut killed_by_timeout = false;
        let status = loop {
            if let Some(st) = self.child.try_wait()? {
                break Some(st);
            }
            if started.elapsed() >= timeout {
                killed_by_timeout = true;
                let _ = self.kill_tree(300);
                break self.child.try_wait().ok().flatten();
            }
            std::thread::sleep(Duration::from_millis(15));
        };

        let stdout = stdout_thread.join().unwrap_or_default();
        let stderr = stderr_thread.join().unwrap_or_default();

        let (exit_code, signal) = extract_exit_status(status, killed_by_timeout);

        Ok(ProcessRunOutput {
            stdout,
            stderr,
            exit_code,
            signal,
            duration_ms: started.elapsed().as_millis() as u64,
            killed_by_timeout,
        })
    }
}

#[cfg(windows)]
impl Drop for ManagedProcess {
    fn drop(&mut self) {
        use windows_sys::Win32::Foundation::CloseHandle;
        if self.job_handle != 0 {
            unsafe {
                CloseHandle(self.job_handle as _);
            }
            self.job_handle = 0;
        }
    }
}

#[cfg(windows)]
fn attach_windows_job_object(child: &Child) -> ProcessResult<isize> {
    use std::mem::{size_of, zeroed};
    use std::os::windows::io::AsRawHandle;
    use windows_sys::Win32::Foundation::CloseHandle;
    use windows_sys::Win32::System::JobObjects::{
        AssignProcessToJobObject, CreateJobObjectW, JobObjectExtendedLimitInformation,
        SetInformationJobObject, JOBOBJECT_EXTENDED_LIMIT_INFORMATION,
        JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,
    };

    unsafe {
        let job = CreateJobObjectW(std::ptr::null(), std::ptr::null());
        if job.is_null() {
            return Err(ProcessError::Isolation("CreateJobObjectW returned null".into()));
        }

        let mut info: JOBOBJECT_EXTENDED_LIMIT_INFORMATION = zeroed();
        info.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;

        let ok = SetInformationJobObject(
            job,
            JobObjectExtendedLimitInformation,
            &info as *const _ as *const _,
            size_of::<JOBOBJECT_EXTENDED_LIMIT_INFORMATION>() as u32,
        );
        if ok == 0 {
            CloseHandle(job);
            return Err(ProcessError::Isolation("SetInformationJobObject failed".into()));
        }

        let proc_handle = child.as_raw_handle();
        let assigned = AssignProcessToJobObject(job, proc_handle as _);
        if assigned == 0 {
            // If parent is already in a nested job without breakaway on older Win10 builds,
            // keep running with kill fallback rather than crashing.
            CloseHandle(job);
            return Ok(0);
        }

        Ok(job as isize)
    }
}

fn extract_exit_status(
    status: Option<std::process::ExitStatus>,
    killed_by_timeout: bool,
) -> (i32, Option<i32>) {
    if killed_by_timeout {
        return (124, None);
    }
    let Some(st) = status else {
        return (-1, None);
    };
    if let Some(code) = st.code() {
        return (code, None);
    }
    #[cfg(unix)]
    {
        use std::os::unix::process::ExitStatusExt;
        if let Some(sig) = st.signal() {
            return (128 + sig, Some(sig));
        }
    }
    (-1, None)
}
