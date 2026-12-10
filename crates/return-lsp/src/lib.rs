//! `return-lsp`: Local async stdio LSP client & standalone external formatter runner.

pub mod client;
pub mod formatter;
pub mod installer;
pub mod protocol;

pub use client::{parse_publish_diagnostics, LspClient, PublishedDiagnostics};
pub use formatter::run_local_formatter;
pub use installer::{
    bundled_language_servers, encode_semantic_tokens_data, extract_document_links,
    is_server_installed, BundledLspServer, DocumentLinkItem, LspCapabilityMatrix, RawSemanticToken,
};
pub use protocol::{read_frame, write_frame, LspError, LspResult};

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum DiagnosticSeverity {
    Error,
    Warning,
    Info,
    Hint,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Diagnostic {
    pub line: usize,
    pub column: usize,
    pub end_line: usize,
    pub end_column: usize,
    pub severity: DiagnosticSeverity,
    pub message: String,
    pub source: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct LanguageServerConfig {
    pub language_id: String,
    pub command: String,
    #[serde(default)]
    pub args: Vec<String>,
    #[serde(default)]
    pub formatter_command: Option<String>,
}
