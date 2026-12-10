//! Opt-in execution sandboxing for Windows x64 and Linux x64.
//!
//! - **Default (`Standard`)**: Win32 Job Objects (`KILL_ON_JOB_CLOSE`) on Windows;
//!   `setsid` + `kill(-pgid, SIGTERM -> SIGKILL)` on Linux. Workspace Trust gates ALL runs.
//! - **Opt-In Linux (`LinuxBubblewrap`)**: Wraps user code execution inside `bwrap`
//!   (`--unshare-pid`, `--die-with-parent`, read-only OS mounts, writable workspace/cache only,
//!   and optional `--unshare-net`), plus Landlock / seccomp kernel probe.
//! - **Opt-In Windows (`WindowsRestrictedToken`)**: Enforces Win32 Job Object memory/process
//!   ceilings (`JOB_OBJECT_LIMIT_PROCESS_MEMORY`, `JOB_OBJECT_LIMIT_ACTIVE_PROCESS`) and
//!   prepares Restricted Token (`DISABLE_MAX_PRIVILEGE` / `SANDBOX_INERT`) launch flags,
//!   plus actionable Defender/SmartScreen guidance without ever triggering silent UAC.

use crate::toolchain::resolve_toolchain_binary;
use return_core::{PlatformDirs, TargetOs};
use serde::{Deserialize, Serialize};
use std::path::Path;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum SandboxMode {
    /// Default: Windows Job Object kill-tree / Linux process-group kill-tree.
    Standard,
    /// Opt-in Linux: bubblewrap (`bwrap`) mount + PID + optional network namespace isolation.
    LinuxBubblewrap,
    /// Opt-in Windows: Job Object memory/process limits + Restricted Token (no admin privileges).
    WindowsRestrictedToken,
}

impl Default for SandboxMode {
    fn default() -> Self {
        Self::Standard
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SandboxPolicy {
    pub mode: SandboxMode,
    pub workspace_trusted: bool,
    pub workspace_root: String,
    pub allow_network: bool,
    pub memory_limit_mb: u32,
    pub max_active_processes: u32,
}

impl SandboxPolicy {
    pub fn standard(workspace_root: impl Into<String>, workspace_trusted: bool) -> Self {
        Self {
            mode: SandboxMode::Standard,
            workspace_trusted,
            workspace_root: workspace_root.into(),
            allow_network: true,
            memory_limit_mb: 1024,
            max_active_processes: 32,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SandboxCapabilities {
    pub target_os: TargetOs,
    pub bwrap_available: bool,
    pub bwrap_path: Option<String>,
    pub landlock_supported: bool,
    pub seccomp_supported: bool,
    pub windows_job_limits_supported: bool,
    pub windows_restricted_token_supported: bool,
    pub defender_exclusion_hint: Option<String>,
    pub bwrap_install_hint: Option<String>,
    pub uac_never_silent: bool,
}

/// Probes host OS sandboxing capabilities without requiring elevated privileges.
pub fn probe_sandbox_capabilities(target_os: TargetOs) -> SandboxCapabilities {
    let cache_dir = PlatformDirs::resolve()
        .map(|d| d.run_cache_dir)
        .unwrap_or_else(|_| r"%LOCALAPPDATA%\return\run-cache".to_string());

    match target_os {
        TargetOs::Linux => {
            let bwrap = resolve_toolchain_binary("bwrap", TargetOs::Linux);
            let lsm = std::fs::read_to_string("/sys/kernel/security/lsm").unwrap_or_default();
            let landlock_supported = lsm.contains("landlock");
            let seccomp_supported = Path::new("/proc/self/status")
                .is_file()
                && std::fs::read_to_string("/proc/self/status")
                    .map(|s| s.contains("Seccomp:"))
                    .unwrap_or(false);

            SandboxCapabilities {
                target_os,
                bwrap_available: bwrap.available,
                bwrap_path: bwrap.resolved_path,
                landlock_supported,
                seccomp_supported,
                windows_job_limits_supported: false,
                windows_restricted_token_supported: false,
                defender_exclusion_hint: None,
                bwrap_install_hint: Some(
                    "Ubuntu/Debian: sudo apt install -y bubblewrap | Fedora: sudo dnf install -y bubblewrap | Arch: sudo pacman -S bubblewrap"
                        .to_string(),
                ),
                uac_never_silent: true,
            }
        }
        TargetOs::Windows => SandboxCapabilities {
            target_os,
            bwrap_available: false,
            bwrap_path: None,
            landlock_supported: false,
            seccomp_supported: false,
            windows_job_limits_supported: true,
            windows_restricted_token_supported: true,
            defender_exclusion_hint: Some(format!(
                "If Windows Defender / SmartScreen flags freshly compiled binaries, you may optionally exclude the local run cache (run in an elevated PowerShell prompt yourself — return never triggers UAC silently): Add-MpPreference -ExclusionPath \"{cache_dir}\""
            )),
            bwrap_install_hint: None,
            uac_never_silent: true,
        },
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SandboxedInvocation {
    pub program: String,
    pub args: Vec<String>,
    pub mode: SandboxMode,
    pub job_memory_limit_bytes: Option<u64>,
    pub job_max_processes: Option<u32>,
    pub restricted_token: bool,
}

/// Wraps a `(program, args)` command according to `SandboxPolicy`.
/// Enforces Workspace Trust regardless of sandbox mode.
pub fn wrap_command_with_sandbox(
    program: &str,
    args: &[String],
    policy: &SandboxPolicy,
    cache_dir: &str,
) -> Result<SandboxedInvocation, String> {
    if !policy.workspace_trusted {
        return Err(
            "Workspace is in Restricted Mode. Trust this workspace before running code."
                .to_string(),
        );
    }

    match policy.mode {
        SandboxMode::Standard => Ok(SandboxedInvocation {
            program: program.to_string(),
            args: args.to_vec(),
            mode: SandboxMode::Standard,
            job_memory_limit_bytes: None,
            job_max_processes: None,
            restricted_token: false,
        }),
        SandboxMode::LinuxBubblewrap => {
            let mut bwrap_args: Vec<String> = vec![
                "--die-with-parent".into(),
                "--unshare-pid".into(),
                "--ro-bind".into(),
                "/usr".into(),
                "/usr".into(),
                "--ro-bind-try".into(),
                "/bin".into(),
                "/bin".into(),
                "--ro-bind-try".into(),
                "/lib".into(),
                "/lib".into(),
                "--ro-bind-try".into(),
                "/lib64".into(),
                "/lib64".into(),
                "--ro-bind-try".into(),
                "/etc".into(),
                "/etc".into(),
                "--proc".into(),
                "/proc".into(),
                "--dev".into(),
                "/dev".into(),
                "--tmpfs".into(),
                "/tmp".into(),
                "--bind".into(),
                policy.workspace_root.clone(),
                policy.workspace_root.clone(),
            ];
            if !cache_dir.is_empty() && cache_dir != "/tmp" {
                bwrap_args.extend([
                    "--bind-try".into(),
                    cache_dir.to_string(),
                    cache_dir.to_string(),
                ]);
            }
            if !policy.allow_network {
                bwrap_args.push("--unshare-net".into());
            }
            bwrap_args.extend(["--chdir".into(), policy.workspace_root.clone(), "--".into()]);
            bwrap_args.push(program.to_string());
            bwrap_args.extend(args.iter().cloned());

            Ok(SandboxedInvocation {
                program: "bwrap".to_string(),
                args: bwrap_args,
                mode: SandboxMode::LinuxBubblewrap,
                job_memory_limit_bytes: Some(
                    (policy.memory_limit_mb.clamp(128, 8192) as u64) * 1024 * 1024,
                ),
                job_max_processes: Some(policy.max_active_processes.clamp(4, 128)),
                restricted_token: false,
            })
        }
        SandboxMode::WindowsRestrictedToken => Ok(SandboxedInvocation {
            program: program.to_string(),
            args: args.to_vec(),
            mode: SandboxMode::WindowsRestrictedToken,
            job_memory_limit_bytes: Some(
                (policy.memory_limit_mb.clamp(128, 8192) as u64) * 1024 * 1024,
            ),
            job_max_processes: Some(policy.max_active_processes.clamp(4, 128)),
            restricted_token: true,
        }),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn wraps_linux_bubblewrap_with_network_isolation_and_workspace_bind() {
        let policy = SandboxPolicy {
            mode: SandboxMode::LinuxBubblewrap,
            workspace_trusted: true,
            workspace_root: "/home/dev/project".into(),
            allow_network: false,
            memory_limit_mb: 512,
            max_active_processes: 16,
        };
        let wrapped = wrap_command_with_sandbox(
            "python3",
            &["main.py".into()],
            &policy,
            "/home/dev/.cache/return/run-cache",
        )
        .unwrap();
        assert_eq!(wrapped.program, "bwrap");
        assert!(wrapped.args.contains(&"--unshare-net".to_string()));
        assert!(wrapped.args.contains(&"--die-with-parent".to_string()));
        assert!(wrapped.args.contains(&"/home/dev/project".to_string()));
        assert_eq!(wrapped.args.last().map(|s| s.as_str()), Some("main.py"));
    }

    #[test]
    fn windows_restricted_token_enforces_job_limits_and_trust_gate() {
        let untrusted = SandboxPolicy {
            mode: SandboxMode::WindowsRestrictedToken,
            workspace_trusted: false,
            workspace_root: r"C:\work\app".into(),
            allow_network: false,
            memory_limit_mb: 512,
            max_active_processes: 16,
        };
        assert!(wrap_command_with_sandbox("py", &["-3".into(), "a.py".into()], &untrusted, "").is_err());

        let mut trusted = untrusted;
        trusted.workspace_trusted = true;
        let wrapped =
            wrap_command_with_sandbox("py", &["-3".into(), "a.py".into()], &trusted, "").unwrap();
        assert!(wrapped.restricted_token);
        assert_eq!(wrapped.job_memory_limit_bytes, Some(512 * 1024 * 1024));
        assert_eq!(wrapped.job_max_processes, Some(16));

        let win_caps = probe_sandbox_capabilities(TargetOs::Windows);
        assert!(win_caps.uac_never_silent);
        assert!(win_caps.defender_exclusion_hint.unwrap().contains("Add-MpPreference"));
    }
}
