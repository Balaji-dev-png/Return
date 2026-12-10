//! `return-plugins`: Local Extism/Wasmtime WASM plugins, hybrid Git (`gitoxide` + `git` CLI),
//! cross-platform `portable-pty` terminal, local Task Runner, and local DAP Debugger.

pub mod contributions;
pub mod dap;
pub mod git;
pub mod terminal;
pub mod wasm;

pub use contributions::{
    should_activate, validate_sideload_manifest, ContributedCommand, ContributedKeybinding,
    ContributedLanguage, ContributedMenuItem, ContributedSettingProperty, ContributedSnippet,
    ContributedTheme, ContributedView, ExtensionContributions, ExtensionPackageManifest,
    ExtensionRuntimeKind, OpenVsxPolicy,
};
pub use dap::{format_dap_request, run_local_task, BreakpointSpec, DapClient, LocalTaskDefinition, TaskOutput};
pub use git::{
    compute_text_diff, git_blame_file, git_stage_and_commit, inspect_repo_status, BlameLine,
    DiffLine, DiffLineKind, GitFileStatus, GitStatusSummary,
};
pub use terminal::TerminalManager;
pub use wasm::{validate_capabilities, WasmPluginHost};

use serde::{Deserialize, Serialize};
use thiserror::Error;

#[derive(Debug, Error)]
pub enum PluginError {
    #[error("I/O error: {0}")]
    Io(#[from] std::io::Error),
    #[error("Serialization error: {0}")]
    Serde(#[from] serde_json::Error),
    #[error("Not found: {0}")]
    NotFound(String),
    #[error("Capability denied: {0}")]
    CapabilityDenied(String),
    #[error("WASM plugin error: {0}")]
    Wasm(String),
    #[error("Git error: {0}")]
    Git(String),
    #[error("Terminal PTY error: {0}")]
    Terminal(String),
    #[error("DAP error: {0}")]
    Dap(String),
}

pub type PluginResult<T> = Result<T, PluginError>;

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct PluginCapabilities {
    #[serde(default)]
    pub read_workspace: bool,
    #[serde(default)]
    pub write_buffers: bool,
    #[serde(default)]
    pub register_commands: bool,
    #[serde(default)]
    pub allow_network: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct PluginManifest {
    pub id: String,
    pub name: String,
    pub version: String,
    pub wasm_entry: String,
    #[serde(default)]
    pub capabilities: PluginCapabilities,
}
