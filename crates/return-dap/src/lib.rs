//! `return-dap`: Debug Adapter Protocol (DAP) client, `launch.json` + compound config parser,
//! breakpoint types (line, conditional, logpoint, function, data), and adapter registry
//! for Rust (CodeLLDB), JS/TS (`js-debug`), and Python (`debugpy`).

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::HashMap;
use thiserror::Error;

#[derive(Debug, Error)]
pub enum DapError {
    #[error("Invalid launch.json: {0}")]
    InvalidLaunchConfig(String),
    #[error("Unknown adapter: {0}")]
    UnknownAdapter(String),
    #[error("DAP protocol error: {0}")]
    Protocol(String),
}

pub type DapResult<T> = Result<T, DapError>;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum DapAdapterKind {
    CodeLldb,
    JsDebug,
    Debugpy,
}

impl DapAdapterKind {
    pub fn adapter_type(&self) -> &'static str {
        match self {
            Self::CodeLldb => "lldb",
            Self::JsDebug => "pwa-node",
            Self::Debugpy => "python",
        }
    }

    pub fn binary_name(&self) -> &'static str {
        match self {
            Self::CodeLldb => "codelldb",
            Self::JsDebug => "node",
            Self::Debugpy => "python3",
        }
    }

    pub fn from_type_str(s: &str) -> Option<Self> {
        match s.to_ascii_lowercase().as_str() {
            "lldb" | "codelldb" | "rust" => Some(Self::CodeLldb),
            "node" | "pwa-node" | "js-debug" | "javascript" | "typescript" => Some(Self::JsDebug),
            "python" | "debugpy" => Some(Self::Debugpy),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum BreakpointSpec {
    Line {
        file: String,
        line: usize,
        enabled: bool,
    },
    Conditional {
        file: String,
        line: usize,
        condition: String,
        enabled: bool,
    },
    Logpoint {
        file: String,
        line: usize,
        log_message: String,
        enabled: bool,
    },
    Function {
        name: String,
        condition: Option<String>,
        enabled: bool,
    },
    Data {
        variable_name: String,
        access_type: String, // "read" | "write" | "readWrite"
        enabled: bool,
    },
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct LaunchConfig {
    pub name: String,
    #[serde(rename = "type")]
    pub adapter_type: String,
    pub request: String, // "launch" | "attach"
    #[serde(default)]
    pub program: Option<String>,
    #[serde(default)]
    pub args: Vec<String>,
    #[serde(default)]
    pub cwd: Option<String>,
    #[serde(default)]
    pub pre_launch_task: Option<String>,
    #[serde(default)]
    pub env: HashMap<String, String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct CompoundLaunchConfig {
    pub name: String,
    pub configurations: Vec<String>,
    #[serde(default)]
    pub stop_all: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct LaunchFile {
    #[serde(default = "default_launch_version")]
    pub version: String,
    #[serde(default)]
    pub configurations: Vec<LaunchConfig>,
    #[serde(default)]
    pub compounds: Vec<CompoundLaunchConfig>,
}

fn default_launch_version() -> String {
    "0.2.0".to_string()
}

pub fn parse_launch_json(raw: &str) -> DapResult<LaunchFile> {
    serde_json::from_str::<LaunchFile>(raw)
        .map_err(|e| DapError::InvalidLaunchConfig(e.to_string()))
}

/// Encode a DAP message using standard `Content-Length: N\r\n\r\n<body>` framing.
pub fn encode_dap_frame(payload: &Value) -> String {
    let body = payload.to_string();
    format!("Content-Length: {}\r\n\r\n{}", body.len(), body)
}

/// Build standard DAP JSON request packets with monotonically increasing sequence numbers.
pub struct DapRequestBuilder {
    seq: u64,
}

impl Default for DapRequestBuilder {
    fn default() -> Self {
        Self { seq: 1 }
    }
}

impl DapRequestBuilder {
    pub fn new() -> Self {
        Self::default()
    }

    fn next_seq(&mut self) -> u64 {
        let s = self.seq;
        self.seq += 1;
        s
    }

    pub fn initialize(&mut self, adapter_id: &str) -> Value {
        json!({
            "seq": self.next_seq(),
            "type": "request",
            "command": "initialize",
            "arguments": {
                "clientID": "return",
                "clientName": "return",
                "adapterID": adapter_id,
                "linesStartAt1": true,
                "columnsStartAt1": true,
                "supportsVariableType": true,
                "supportsEvaluateForHovers": true,
                "supportsLogPoints": true,
                "supportsDataBreakpoints": true,
                "supportsFunctionBreakpoints": true,
            }
        })
    }

    pub fn set_breakpoints(&mut self, source_path: &str, specs: &[&BreakpointSpec]) -> Value {
        let mut bps = Vec::new();
        for spec in specs {
            match spec {
                BreakpointSpec::Line { line, enabled: true, .. } => {
                    bps.push(json!({ "line": line }));
                }
                BreakpointSpec::Conditional { line, condition, enabled: true, .. } => {
                    bps.push(json!({ "line": line, "condition": condition }));
                }
                BreakpointSpec::Logpoint { line, log_message, enabled: true, .. } => {
                    bps.push(json!({ "line": line, "logMessage": log_message }));
                }
                _ => {}
            }
        }
        json!({
            "seq": self.next_seq(),
            "type": "request",
            "command": "setBreakpoints",
            "arguments": {
                "source": { "path": source_path },
                "breakpoints": bps,
            }
        })
    }

    pub fn control(&mut self, command: &str, thread_id: i64) -> Value {
        json!({
            "seq": self.next_seq(),
            "type": "request",
            "command": command,
            "arguments": { "threadId": thread_id }
        })
    }

    pub fn evaluate(&mut self, expression: &str, frame_id: i64, context: &str) -> Value {
        json!({
            "seq": self.next_seq(),
            "type": "request",
            "command": "evaluate",
            "arguments": {
                "expression": expression,
                "frameId": frame_id,
                "context": context,
            }
        })
    }
}

/// Interpolate `{var}` expressions in a DAP logpoint template against local variables.
pub fn interpolate_logpoint(template: &str, locals: &HashMap<String, String>) -> String {
    let mut out = String::with_capacity(template.len());
    let mut chars = template.chars().peekable();
    while let Some(c) = chars.next() {
        if c == '{' {
            let mut key = String::new();
            let mut closed = false;
            for inner in chars.by_ref() {
                if inner == '}' {
                    closed = true;
                    break;
                }
                key.push(inner);
            }
            if closed {
                let trimmed = key.trim();
                if let Some(val) = locals.get(trimmed) {
                    out.push_str(val);
                } else {
                    out.push_str(&format!("<undefined:{trimmed}>"));
                }
            } else {
                out.push('{');
                out.push_str(&key);
            }
        } else {
            out.push(c);
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_launch_json_with_compounds() {
        let raw = r#"{
            "version": "0.2.0",
            "configurations": [
                { "name": "Rust (CodeLLDB)", "type": "lldb", "request": "launch", "program": "${workspaceFolder}/target/debug/return" },
                { "name": "Python (debugpy)", "type": "python", "request": "launch", "program": "scripts/bench.py" }
            ],
            "compounds": [
                { "name": "Full Stack Local", "configurations": ["Rust (CodeLLDB)", "Python (debugpy)"], "stop_all": true }
            ]
        }"#;
        let parsed = parse_launch_json(raw).unwrap();
        assert_eq!(parsed.configurations.len(), 2);
        assert_eq!(parsed.compounds.len(), 1);
        assert_eq!(DapAdapterKind::from_type_str(&parsed.configurations[0].adapter_type), Some(DapAdapterKind::CodeLldb));
    }

    #[test]
    fn builds_dap_frame_and_interpolates_logpoints() {
        let mut builder = DapRequestBuilder::new();
        let req = builder.initialize("lldb");
        let framed = encode_dap_frame(&req);
        assert!(framed.starts_with("Content-Length: "));
        assert!(framed.contains("\"supportsLogPoints\":true"));

        let mut locals = HashMap::new();
        locals.insert("line".to_string(), "42".to_string());
        locals.insert("mode".to_string(), "\"monochrome\"".to_string());
        assert_eq!(
            interpolate_logpoint("Hit line {line} in {mode}", &locals),
            "Hit line 42 in \"monochrome\""
        );
    }
}
