//! `return-ext-bridge`: Optional isolated Node.js Extension Host IPC bridge.
//!
//! Runs strictly out-of-process over Content-Length framed JSON-RPC stdio so that
//! the Rust UI/core stays completely decoupled from Node.js. Disabled by default
//! unless explicitly enabled by the user for legacy VS Code `.vsix` extensions.

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::path::PathBuf;
use thiserror::Error;

#[derive(Debug, Error)]
pub enum BridgeError {
    #[error("Node.js extension host bridge is disabled")]
    Disabled,
    #[error("Workspace is in Restricted Mode; extension host cannot start")]
    UntrustedWorkspace,
    #[error("Invalid JSON-RPC frame: {0}")]
    InvalidFrame(String),
    #[error("I/O error: {0}")]
    Io(#[from] std::io::Error),
    #[error("Serialization error: {0}")]
    Serde(#[from] serde_json::Error),
}

pub type BridgeResult<T> = Result<T, BridgeError>;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct NodeBridgeConfig {
    pub enabled: bool,
    pub node_binary: PathBuf,
    pub host_script: PathBuf,
    pub workspace_trusted: bool,
    pub max_memory_mb: u32,
}

impl Default for NodeBridgeConfig {
    fn default() -> Self {
        Self {
            enabled: false,
            node_binary: PathBuf::from(if cfg!(windows) { "node.exe" } else { "node" }),
            host_script: PathBuf::from("ext-host/bootstrap.mjs"),
            workspace_trusted: false,
            max_memory_mb: 512,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct BridgeRpcRequest {
    pub jsonrpc: String,
    pub id: u64,
    pub method: String,
    pub params: Value,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub enum BridgeStatus {
    Stopped,
    Running { pid: u32, active_extensions: usize },
}

/// Encodes a JSON-RPC payload with `Content-Length` framing for stdio IPC.
pub fn encode_rpc_frame(req: &BridgeRpcRequest) -> BridgeResult<String> {
    let body = serde_json::to_string(req)?;
    Ok(format!("Content-Length: {}\r\n\r\n{}", body.len(), body))
}

/// Decodes a single `Content-Length` framed JSON-RPC message.
pub fn decode_rpc_frame(raw: &str) -> BridgeResult<Value> {
    let (header, body) = raw
        .split_once("\r\n\r\n")
        .ok_or_else(|| BridgeError::InvalidFrame("Missing CRLF separator".into()))?;
    let expected_len: usize = header
        .lines()
        .find_map(|l| l.strip_prefix("Content-Length:"))
        .ok_or_else(|| BridgeError::InvalidFrame("Missing Content-Length header".into()))?
        .trim()
        .parse()
        .map_err(|_| BridgeError::InvalidFrame("Non-numeric Content-Length".into()))?;

    if body.len() < expected_len {
        return Err(BridgeError::InvalidFrame("Truncated frame body".into()));
    }
    Ok(serde_json::from_str(&body[..expected_len])?)
}

/// Builds the Node.js spawn argument vector with memory limit and isolated env flags.
pub fn build_isolated_node_args(cfg: &NodeBridgeConfig) -> BridgeResult<Vec<String>> {
    if !cfg.enabled {
        return Err(BridgeError::Disabled);
    }
    if !cfg.workspace_trusted {
        return Err(BridgeError::UntrustedWorkspace);
    }
    Ok(vec![
        format!("--max-old-space-size={}", cfg.max_memory_mb.clamp(128, 2048)),
        "--no-warnings".to_string(),
        cfg.host_script.to_string_lossy().to_string(),
    ])
}

/// Builds a standard `extHost/activateByEvent` JSON-RPC request.
pub fn build_activate_event_request(id: u64, event: &str) -> BridgeRpcRequest {
    BridgeRpcRequest {
        jsonrpc: "2.0".to_string(),
        id,
        method: "extHost/activateByEvent".to_string(),
        params: json!({ "activationEvent": event }),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rpc_frame_roundtrip_works() {
        let req = build_activate_event_request(7, "onLanguage:rust");
        let encoded = encode_rpc_frame(&req).unwrap();
        let decoded = decode_rpc_frame(&encoded).unwrap();
        assert_eq!(decoded["id"], 7);
        assert_eq!(decoded["method"], "extHost/activateByEvent");
        assert_eq!(decoded["params"]["activationEvent"], "onLanguage:rust");
    }

    #[test]
    fn bridge_enforces_opt_in_and_workspace_trust() {
        let mut cfg = NodeBridgeConfig::default();
        assert!(matches!(build_isolated_node_args(&cfg), Err(BridgeError::Disabled)));

        cfg.enabled = true;
        assert!(matches!(
            build_isolated_node_args(&cfg),
            Err(BridgeError::UntrustedWorkspace)
        ));

        cfg.workspace_trusted = true;
        let args = build_isolated_node_args(&cfg).unwrap();
        assert!(args.iter().any(|a| a == "--max-old-space-size=512"));
    }
}
