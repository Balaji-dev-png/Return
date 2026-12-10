//! Bundled language server registry (10 confirmed languages), full 12-capability LSP spec matrix,
//! local auto-installer commands, Document Links extraction, and Semantic Tokens delta encoder.

use serde::{Deserialize, Serialize};
use std::process::Command;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct LspCapabilityMatrix {
    pub completion: bool,
    pub hover: bool,
    pub signature_help: bool,
    pub diagnostics: bool,
    pub formatting: bool,
    pub rename: bool,
    pub code_actions: bool,
    pub semantic_tokens: bool,
    pub inlay_hints: bool,
    pub folding_ranges: bool,
    pub document_links: bool,
    pub workspace_edit: bool,
}

impl Default for LspCapabilityMatrix {
    fn default() -> Self {
        Self {
            completion: true,
            hover: true,
            signature_help: true,
            diagnostics: true,
            formatting: true,
            rename: true,
            code_actions: true,
            semantic_tokens: true,
            inlay_hints: true,
            folding_ranges: true,
            document_links: true,
            workspace_edit: true,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct BundledLspServer {
    pub language_id: String,
    pub display_name: String,
    pub server_name: String,
    pub binary: String,
    pub args: Vec<String>,
    pub install_command: String,
    pub grammar_engine: String, // "tree-sitter" | "textmate-fallback"
    pub capabilities: LspCapabilityMatrix,
}

/// Returns the 10 confirmed bundled language servers with auto-install commands.
pub fn bundled_language_servers() -> Vec<BundledLspServer> {
    vec![
        BundledLspServer {
            language_id: "rust".into(),
            display_name: "Rust".into(),
            server_name: "rust-analyzer".into(),
            binary: "rust-analyzer".into(),
            args: vec![],
            install_command: "rustup component add rust-analyzer".into(),
            grammar_engine: "tree-sitter".into(),
            capabilities: LspCapabilityMatrix::default(),
        },
        BundledLspServer {
            language_id: "python".into(),
            display_name: "Python".into(),
            server_name: "pyright / ruff".into(),
            binary: "pyright-langserver".into(),
            args: vec!["--stdio".into()],
            install_command: "pip install pyright ruff".into(),
            grammar_engine: "tree-sitter".into(),
            capabilities: LspCapabilityMatrix::default(),
        },
        BundledLspServer {
            language_id: "typescript".into(),
            display_name: "TypeScript".into(),
            server_name: "typescript-language-server".into(),
            binary: "typescript-language-server".into(),
            args: vec!["--stdio".into()],
            install_command: "npm install -g typescript typescript-language-server".into(),
            grammar_engine: "tree-sitter".into(),
            capabilities: LspCapabilityMatrix::default(),
        },
        BundledLspServer {
            language_id: "javascript".into(),
            display_name: "JavaScript".into(),
            server_name: "typescript-language-server".into(),
            binary: "typescript-language-server".into(),
            args: vec!["--stdio".into()],
            install_command: "npm install -g typescript typescript-language-server".into(),
            grammar_engine: "tree-sitter".into(),
            capabilities: LspCapabilityMatrix::default(),
        },
        BundledLspServer {
            language_id: "html".into(),
            display_name: "HTML".into(),
            server_name: "vscode-html-language-server".into(),
            binary: "vscode-html-language-server".into(),
            args: vec!["--stdio".into()],
            install_command: "npm install -g vscode-langservers-extracted".into(),
            grammar_engine: "tree-sitter".into(),
            capabilities: LspCapabilityMatrix::default(),
        },
        BundledLspServer {
            language_id: "css".into(),
            display_name: "CSS".into(),
            server_name: "vscode-css-language-server".into(),
            binary: "vscode-css-language-server".into(),
            args: vec!["--stdio".into()],
            install_command: "npm install -g vscode-langservers-extracted".into(),
            grammar_engine: "tree-sitter".into(),
            capabilities: LspCapabilityMatrix::default(),
        },
        BundledLspServer {
            language_id: "json".into(),
            display_name: "JSON".into(),
            server_name: "vscode-json-language-server".into(),
            binary: "vscode-json-language-server".into(),
            args: vec!["--stdio".into()],
            install_command: "npm install -g vscode-langservers-extracted".into(),
            grammar_engine: "tree-sitter".into(),
            capabilities: LspCapabilityMatrix::default(),
        },
        BundledLspServer {
            language_id: "markdown".into(),
            display_name: "Markdown".into(),
            server_name: "marksman".into(),
            binary: "marksman".into(),
            args: vec!["server".into()],
            install_command: "brew install marksman || cargo install marksman".into(),
            grammar_engine: "textmate-fallback".into(),
            capabilities: LspCapabilityMatrix::default(),
        },
        BundledLspServer {
            language_id: "c".into(),
            display_name: "C".into(),
            server_name: "clangd".into(),
            binary: "clangd".into(),
            args: vec!["--background-index".into()],
            install_command: "apt install clangd || brew install llvm".into(),
            grammar_engine: "tree-sitter".into(),
            capabilities: LspCapabilityMatrix::default(),
        },
        BundledLspServer {
            language_id: "cpp".into(),
            display_name: "C++".into(),
            server_name: "clangd".into(),
            binary: "clangd".into(),
            args: vec!["--background-index".into()],
            install_command: "apt install clangd || brew install llvm".into(),
            grammar_engine: "tree-sitter".into(),
            capabilities: LspCapabilityMatrix::default(),
        },
    ]
}

/// Probe whether a language server binary is currently installed on local `PATH`.
pub fn is_server_installed(binary: &str) -> bool {
    Command::new(binary)
        .arg("--version")
        .output()
        .map(|o| o.status.success())
        .unwrap_or(false)
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct DocumentLinkItem {
    pub line: usize,
    pub start_col: usize,
    pub end_col: usize,
    pub target: String,
    pub kind: String, // "url" | "import" | "include"
}

/// Extract LSP `textDocument/documentLink` targets (URLs, relative imports, `#include`).
pub fn extract_document_links(text: &str) -> Vec<DocumentLinkItem> {
    let mut links = Vec::new();
    for (line_idx, line) in text.lines().enumerate() {
        // HTTP/HTTPS links
        if let Some(pos) = line.find("https://").or_else(|| line.find("http://")) {
            let rest = &line[pos..];
            let len = rest
                .find(|c: char| c.is_whitespace() || matches!(c, '"' | '\'' | ')' | '>' | ']'))
                .unwrap_or(rest.len());
            if len > 8 {
                links.push(DocumentLinkItem {
                    line: line_idx,
                    start_col: pos,
                    end_col: pos + len,
                    target: rest[..len].to_string(),
                    kind: "url".into(),
                });
            }
        }
        // Relative JS/TS import or C/C++ #include
        for marker in ["from \"./", "from './", "from \"../", "from '../", "#include \""] {
            if let Some(pos) = line.find(marker) {
                let quote_start = pos + marker.find(['"', '\'']).unwrap_or(0) + 1;
                let quote_char = line.as_bytes()[quote_start - 1] as char;
                if let Some(rel_end) = line[quote_start..].find(quote_char) {
                    links.push(DocumentLinkItem {
                        line: line_idx,
                        start_col: quote_start,
                        end_col: quote_start + rel_end,
                        target: line[quote_start..quote_start + rel_end].to_string(),
                        kind: if marker.starts_with("#include") {
                            "include".into()
                        } else {
                            "import".into()
                        },
                    });
                }
            }
        }
    }
    links
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct RawSemanticToken {
    pub line: u32,
    pub start_char: u32,
    pub length: u32,
    pub token_type: u32,
    pub token_modifiers: u32,
}

/// Encode tokens into LSP 3.17 relative 5-u32 semantic token array.
pub fn encode_semantic_tokens_data(tokens: &[RawSemanticToken]) -> Vec<u32> {
    let mut data = Vec::with_capacity(tokens.len() * 5);
    let mut prev_line = 0u32;
    let mut prev_start = 0u32;
    for tok in tokens {
        let delta_line = tok.line.saturating_sub(prev_line);
        let delta_start = if delta_line == 0 {
            tok.start_char.saturating_sub(prev_start)
        } else {
            tok.start_char
        };
        data.extend_from_slice(&[
            delta_line,
            delta_start,
            tok.length,
            tok.token_type,
            tok.token_modifiers,
        ]);
        prev_line = tok.line;
        prev_start = tok.start_char;
    }
    data
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn bundled_catalog_contains_all_ten_confirmed_languages() {
        let servers = bundled_language_servers();
        assert_eq!(servers.len(), 10);
        assert!(servers.iter().any(|s| s.language_id == "rust" && s.server_name == "rust-analyzer"));
        assert!(servers.iter().any(|s| s.language_id == "cpp" && s.server_name == "clangd"));
    }

    #[test]
    fn extracts_urls_imports_and_encodes_semantic_tokens() {
        let src = "// See https://doc.rust-lang.org/std/\nimport { x } from \"./buffer\";\n#include \"core.h\"\n";
        let links = extract_document_links(src);
        assert_eq!(links.len(), 3);
        assert_eq!(links[0].kind, "url");
        assert_eq!(links[1].target, "./buffer");
        assert_eq!(links[2].kind, "include");

        let encoded = encode_semantic_tokens_data(&[
            RawSemanticToken { line: 0, start_char: 4, length: 6, token_type: 1, token_modifiers: 0 },
            RawSemanticToken { line: 0, start_char: 12, length: 3, token_type: 2, token_modifiers: 1 },
        ]);
        assert_eq!(encoded, vec![0, 4, 6, 1, 0, 0, 8, 3, 2, 1]);
    }
}
