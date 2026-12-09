use crate::protocol::{
    read_frame, write_frame, JsonRpcNotification, JsonRpcRequest, JsonRpcResponse, LspError,
    LspResult,
};
use crate::{Diagnostic, DiagnosticSeverity, LanguageServerConfig};
use serde_json::{json, Value};
use std::collections::HashMap;
use std::path::Path;
use std::process::Stdio;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;
use tokio::io::BufReader;
use tokio::process::{Child, ChildStdin, Command};
use tokio::sync::{broadcast, oneshot, Mutex};

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct PublishedDiagnostics {
    pub uri: String,
    pub diagnostics: Vec<Diagnostic>,
}

/// Async local stdio LSP client (`rust-analyzer`, `typescript-language-server`,
/// `pyright-langserver`, `gopls`, etc.). Communicates strictly with local child processes.
pub struct LspClient {
    _child: Mutex<Child>,
    stdin: Arc<Mutex<ChildStdin>>,
    next_id: AtomicU64,
    pending: Arc<Mutex<HashMap<u64, oneshot::Sender<LspResult<Value>>>>>,
    diag_tx: broadcast::Sender<PublishedDiagnostics>,
}

impl LspClient {
    pub async fn spawn(config: &LanguageServerConfig, workspace_root: &Path) -> LspResult<Self> {
        let mut child = Command::new(&config.command)
            .args(&config.args)
            .current_dir(workspace_root)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .kill_on_drop(true)
            .spawn()?;

        let stdin = child
            .stdin
            .take()
            .ok_or_else(|| LspError::Framing("Failed to capture LSP stdin".into()))?;
        let stdout = child
            .stdout
            .take()
            .ok_or_else(|| LspError::Framing("Failed to capture LSP stdout".into()))?;

        let pending: Arc<Mutex<HashMap<u64, oneshot::Sender<LspResult<Value>>>>> =
            Arc::new(Mutex::new(HashMap::new()));
        let (diag_tx, _) = broadcast::channel(64);

        let pending_reader = Arc::clone(&pending);
        let diag_sender = diag_tx.clone();
        tokio::spawn(async move {
            let mut reader = BufReader::new(stdout);
            while let Ok(Some(bytes)) = read_frame(&mut reader).await {
                let Ok(msg) = serde_json::from_slice::<JsonRpcResponse>(&bytes) else {
                    continue;
                };
                if let Some(id) = msg.id {
                    if let Some(tx) = pending_reader.lock().await.remove(&id) {
                        if let Some(err) = msg.error {
                            let _ = tx.send(Err(LspError::Rpc {
                                code: err.code,
                                message: err.message,
                            }));
                        } else {
                            let _ = tx.send(Ok(msg.result.unwrap_or(Value::Null)));
                        }
                    }
                } else if msg.method.as_deref() == Some("textDocument/publishDiagnostics") {
                    if let Some(params) = msg.params {
                        if let Some(pub_diag) = parse_publish_diagnostics(&params) {
                            let _ = diag_sender.send(pub_diag);
                        }
                    }
                }
            }
        });

        let client = Self {
            _child: Mutex::new(child),
            stdin: Arc::new(Mutex::new(stdin)),
            next_id: AtomicU64::new(1),
            pending,
            diag_tx,
        };

        client.initialize(workspace_root).await?;
        Ok(client)
    }

    pub fn subscribe_diagnostics(&self) -> broadcast::Receiver<PublishedDiagnostics> {
        self.diag_tx.subscribe()
    }

    pub async fn request(&self, method: &str, params: Option<Value>) -> LspResult<Value> {
        let id = self.next_id.fetch_add(1, Ordering::Relaxed);
        let (tx, rx) = oneshot::channel();
        self.pending.lock().await.insert(id, tx);

        let req = JsonRpcRequest {
            jsonrpc: "2.0".into(),
            id,
            method: method.into(),
            params,
        };
        let bytes = serde_json::to_vec(&req)?;
        {
            let mut stdin = self.stdin.lock().await;
            write_frame(&mut *stdin, &bytes).await?;
        }

        rx.await.map_err(|_| LspError::Closed)?
    }

    pub async fn notify(&self, method: &str, params: Option<Value>) -> LspResult<()> {
        let notif = JsonRpcNotification {
            jsonrpc: "2.0".into(),
            method: method.into(),
            params,
        };
        let bytes = serde_json::to_vec(&notif)?;
        let mut stdin = self.stdin.lock().await;
        write_frame(&mut *stdin, &bytes).await
    }

    async fn initialize(&self, workspace_root: &Path) -> LspResult<()> {
        let root_uri = format!("file://{}", workspace_root.display());
        let _ = self
            .request(
                "initialize",
                Some(json!({
                    "processId": std::process::id(),
                    "rootUri": root_uri,
                    "capabilities": {
                        "textDocument": {
                            "completion": { "completionItem": { "snippetSupport": true } },
                            "hover": { "contentFormat": ["markdown", "plaintext"] },
                            "signatureHelp": {},
                            "definition": {},
                            "references": {},
                            "rename": { "prepareSupport": true },
                            "codeAction": {},
                            "formatting": {},
                            "publishDiagnostics": {}
                        }
                    }
                })),
            )
            .await?;
        self.notify("initialized", Some(json!({}))).await
    }

    pub async fn did_open(&self, uri: &str, language_id: &str, text: &str) -> LspResult<()> {
        self.notify(
            "textDocument/didOpen",
            Some(json!({
                "textDocument": {
                    "uri": uri,
                    "languageId": language_id,
                    "version": 1,
                    "text": text,
                }
            })),
        )
        .await
    }

    pub async fn did_change(&self, uri: &str, version: i32, text: &str) -> LspResult<()> {
        self.notify(
            "textDocument/didChange",
            Some(json!({
                "textDocument": { "uri": uri, "version": version },
                "contentChanges": [{ "text": text }]
            })),
        )
        .await
    }

    pub async fn completion(&self, uri: &str, line: u32, character: u32) -> LspResult<Value> {
        self.request(
            "textDocument/completion",
            Some(json!({
                "textDocument": { "uri": uri },
                "position": { "line": line, "character": character }
            })),
        )
        .await
    }

    pub async fn hover(&self, uri: &str, line: u32, character: u32) -> LspResult<Value> {
        self.request(
            "textDocument/hover",
            Some(json!({
                "textDocument": { "uri": uri },
                "position": { "line": line, "character": character }
            })),
        )
        .await
    }

    pub async fn signature_help(&self, uri: &str, line: u32, character: u32) -> LspResult<Value> {
        self.request(
            "textDocument/signatureHelp",
            Some(json!({
                "textDocument": { "uri": uri },
                "position": { "line": line, "character": character }
            })),
        )
        .await
    }

    pub async fn goto_definition(&self, uri: &str, line: u32, character: u32) -> LspResult<Value> {
        self.request(
            "textDocument/definition",
            Some(json!({
                "textDocument": { "uri": uri },
                "position": { "line": line, "character": character }
            })),
        )
        .await
    }

    pub async fn references(&self, uri: &str, line: u32, character: u32) -> LspResult<Value> {
        self.request(
            "textDocument/references",
            Some(json!({
                "textDocument": { "uri": uri },
                "position": { "line": line, "character": character },
                "context": { "includeDeclaration": true }
            })),
        )
        .await
    }

    pub async fn rename(
        &self,
        uri: &str,
        line: u32,
        character: u32,
        new_name: &str,
    ) -> LspResult<Value> {
        self.request(
            "textDocument/rename",
            Some(json!({
                "textDocument": { "uri": uri },
                "position": { "line": line, "character": character },
                "newName": new_name
            })),
        )
        .await
    }

    pub async fn code_actions(&self, uri: &str, line: u32, character: u32) -> LspResult<Value> {
        self.request(
            "textDocument/codeAction",
            Some(json!({
                "textDocument": { "uri": uri },
                "range": {
                    "start": { "line": line, "character": character },
                    "end": { "line": line, "character": character }
                },
                "context": { "diagnostics": [] }
            })),
        )
        .await
    }

    pub async fn formatting(&self, uri: &str, tab_size: u32, insert_spaces: bool) -> LspResult<Value> {
        self.request(
            "textDocument/formatting",
            Some(json!({
                "textDocument": { "uri": uri },
                "options": {
                    "tabSize": tab_size,
                    "insertSpaces": insert_spaces
                }
            })),
        )
        .await
    }
}

pub fn parse_publish_diagnostics(params: &Value) -> Option<PublishedDiagnostics> {
    let uri = params.get("uri")?.as_str()?.to_string();
    let items = params.get("diagnostics")?.as_array()?;
    let mut diagnostics = Vec::with_capacity(items.len());

    for item in items {
        let range = item.get("range")?;
        let start = range.get("start")?;
        let end = range.get("end")?;
        let severity_num = item.get("severity").and_then(|s| s.as_u64()).unwrap_or(1);
        let severity = match severity_num {
            1 => DiagnosticSeverity::Error,
            2 => DiagnosticSeverity::Warning,
            3 => DiagnosticSeverity::Info,
            _ => DiagnosticSeverity::Hint,
        };
        diagnostics.push(Diagnostic {
            line: start.get("line").and_then(|v| v.as_u64()).unwrap_or(0) as usize,
            column: start.get("character").and_then(|v| v.as_u64()).unwrap_or(0) as usize,
            end_line: end.get("line").and_then(|v| v.as_u64()).unwrap_or(0) as usize,
            end_column: end.get("character").and_then(|v| v.as_u64()).unwrap_or(0) as usize,
            severity,
            message: item
                .get("message")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string(),
            source: item
                .get("source")
                .and_then(|v| v.as_str())
                .unwrap_or("lsp")
                .to_string(),
        });
    }

    Some(PublishedDiagnostics { uri, diagnostics })
}
