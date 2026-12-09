use crate::{PluginError, PluginResult};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::path::Path;
use std::process::Stdio;
use tokio::io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader};
use tokio::process::{Child, ChildStdin, Command};
use tokio::sync::Mutex;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct LocalTaskDefinition {
    pub id: String,
    pub label: String,
    pub command: String,
    #[serde(default)]
    pub args: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct TaskOutput {
    pub exit_code: i32,
    pub stdout: String,
    pub stderr: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct BreakpointSpec {
    pub file_path: String,
    pub line: usize,
}

/// Executes a local build/test task inside the workspace directory.
pub async fn run_local_task(task: &LocalTaskDefinition, cwd: &Path) -> PluginResult<TaskOutput> {
    let out = Command::new(&task.command)
        .args(&task.args)
        .current_dir(cwd)
        .output()
        .await?;

    Ok(TaskOutput {
        exit_code: out.status.code().unwrap_or(-1),
        stdout: String::from_utf8_lossy(&out.stdout).into_owned(),
        stderr: String::from_utf8_lossy(&out.stderr).into_owned(),
    })
}

/// Minimal local Debug Adapter Protocol (DAP) stdio client (`codelldb`, `debugpy`, etc.).
pub struct DapClient {
    _child: Mutex<Child>,
    stdin: Mutex<ChildStdin>,
    seq: Mutex<u64>,
}

impl DapClient {
    pub async fn spawn(adapter_cmd: &str, args: &[String], cwd: &Path) -> PluginResult<Self> {
        let mut child = Command::new(adapter_cmd)
            .args(args)
            .current_dir(cwd)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .kill_on_drop(true)
            .spawn()?;

        let stdin = child
            .stdin
            .take()
            .ok_or_else(|| PluginError::Dap("Failed to capture DAP stdin".into()))?;

        // Drain stdout in background to prevent pipe backpressure
        if let Some(stdout) = child.stdout.take() {
            tokio::spawn(async move {
                let mut reader = BufReader::new(stdout);
                let mut header = String::new();
                while let Ok(n) = reader.read_line(&mut header).await {
                    if n == 0 {
                        break;
                    }
                    if let Some(rest) = header.trim().strip_prefix("Content-Length:") {
                        if let Ok(len) = rest.trim().parse::<usize>() {
                            let mut blank = String::new();
                            let _ = reader.read_line(&mut blank).await;
                            let mut body = vec![0u8; len];
                            let _ = reader.read_exact(&mut body).await;
                        }
                    }
                    header.clear();
                }
            });
        }

        let client = Self {
            _child: Mutex::new(child),
            stdin: Mutex::new(stdin),
            seq: Mutex::new(1),
        };
        client
            .send_request(
                "initialize",
                json!({
                    "adapterID": "return-dap",
                    "linesStartAt1": true,
                    "columnsStartAt1": true,
                    "pathFormat": "path"
                }),
            )
            .await?;
        Ok(client)
    }

    pub async fn send_request(&self, command: &str, arguments: Value) -> PluginResult<u64> {
        let mut seq_guard = self.seq.lock().await;
        let seq = *seq_guard;
        *seq_guard += 1;
        drop(seq_guard);

        let body = format_dap_request(seq, command, arguments);
        let bytes = serde_json::to_vec(&body)?;
        let header = format!("Content-Length: {}\r\n\r\n", bytes.len());
        let mut stdin = self.stdin.lock().await;
        stdin.write_all(header.as_bytes()).await?;
        stdin.write_all(&bytes).await?;
        stdin.flush().await?;
        Ok(seq)
    }

    pub async fn set_breakpoints(
        &self,
        file_path: &str,
        lines: &[usize],
    ) -> PluginResult<u64> {
        let bps: Vec<Value> = lines.iter().map(|&l| json!({ "line": l })).collect();
        self.send_request(
            "setBreakpoints",
            json!({
                "source": { "path": file_path },
                "breakpoints": bps
            }),
        )
        .await
    }
}

pub fn format_dap_request(seq: u64, command: &str, arguments: Value) -> Value {
    json!({
        "seq": seq,
        "type": "request",
        "command": command,
        "arguments": arguments
    })
}
