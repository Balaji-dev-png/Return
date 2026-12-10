use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use thiserror::Error;

#[derive(Debug, Error)]
pub enum SyntaxError {
    #[error("I/O error: {0}")]
    Io(#[from] std::io::Error),
    #[error("JSONC parse error: {0}")]
    Jsonc(String),
    #[error("Dynamic grammar load error: {0}")]
    DynamicGrammar(String),
    #[error("Tree-sitter highlight error: {0}")]
    TreeSitter(String),
}

pub type SyntaxResult<T> = Result<T, SyntaxError>;

/// External local language definition allowing users to add any language
/// without recompiling `return`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct LanguageDefinition {
    pub id: String,
    pub display_name: String,
    #[serde(default)]
    pub extensions: Vec<String>,
    #[serde(default)]
    pub filenames: Vec<String>,
    #[serde(default)]
    pub shebangs: Vec<String>,
    #[serde(default)]
    pub comment_prefix: Option<String>,
    /// Optional path to a compiled local tree-sitter shared library (`.so` / `.dll`).
    #[serde(default)]
    pub tree_sitter_library: Option<PathBuf>,
    /// Symbol name inside the shared library, e.g. `tree_sitter_rust`.
    #[serde(default)]
    pub tree_sitter_symbol: Option<String>,
    /// Optional local `highlights.scm` query path.
    #[serde(default)]
    pub highlights_query: Option<PathBuf>,
    /// Optional local TextMate `.tmLanguage` / `.sublime-syntax` fallback path.
    #[serde(default)]
    pub textmate_grammar: Option<PathBuf>,
    /// Optional local LSP server command and arguments.
    #[serde(default)]
    pub lsp_command: Option<String>,
    #[serde(default)]
    pub lsp_args: Vec<String>,
    /// Optional standalone external local formatter command (reads stdin, writes stdout).
    #[serde(default)]
    pub formatter_command: Option<String>,
    #[serde(default)]
    pub formatter_args: Vec<String>,
}

/// Holds built-in and dynamically loaded local language configurations.
#[derive(Debug, Clone)]
pub struct LanguageRegistry {
    languages: HashMap<String, LanguageDefinition>,
}

impl Default for LanguageRegistry {
    fn default() -> Self {
        Self::with_builtins()
    }
}

impl LanguageRegistry {
    pub fn with_builtins() -> Self {
        let mut reg = Self {
            languages: HashMap::new(),
        };
        for def in builtin_languages() {
            reg.register(def);
        }
        reg
    }

    pub fn register(&mut self, def: LanguageDefinition) {
        self.languages.insert(def.id.clone(), def);
    }

    pub fn get(&self, id: &str) -> Option<&LanguageDefinition> {
        self.languages.get(id)
    }

    pub fn all(&self) -> Vec<&LanguageDefinition> {
        let mut list: Vec<_> = self.languages.values().collect();
        list.sort_by(|a, b| a.id.cmp(&b.id));
        list
    }

    /// Loads additional language configs (`*.json` / `*.jsonc`) strictly from a local directory
    /// so new languages, tree-sitter grammars, TextMate files, and LSP servers can be added
    /// without recompiling.
    pub fn load_from_local_dir(&mut self, dir: &Path) -> SyntaxResult<usize> {
        if !dir.exists() {
            return Ok(0);
        }
        let mut loaded = 0usize;
        for entry in fs::read_dir(dir)?.flatten() {
            let path = entry.path();
            let ext = path.extension().and_then(|e| e.to_str()).unwrap_or("");
            if ext != "json" && ext != "jsonc" {
                continue;
            }
            let raw = fs::read_to_string(&path)?;
            let def = parse_language_jsonc(&raw)?;
            self.register(def);
            loaded += 1;
        }
        Ok(loaded)
    }

    /// Detects language by filename, extension, shebang, or content heuristics.
    pub fn detect(&self, path: Option<&Path>, content_sample: Option<&str>) -> String {
        // 1. Exact filename match
        if let Some(p) = path {
            if let Some(name) = p.file_name().and_then(|n| n.to_str()) {
                for def in self.languages.values() {
                    if def.filenames.iter().any(|f| f.eq_ignore_ascii_case(name)) {
                        return def.id.clone();
                    }
                }
            }
            // 2. Extension match
            if let Some(ext) = p.extension().and_then(|e| e.to_str()) {
                let lower = ext.to_ascii_lowercase();
                for def in self.languages.values() {
                    if def.extensions.iter().any(|e| e.eq_ignore_ascii_case(&lower)) {
                        return def.id.clone();
                    }
                }
            }
        }

        // 3. Shebang & content heuristics
        if let Some(sample) = content_sample {
            let first_line = sample.lines().next().unwrap_or("").trim();
            if first_line.starts_with("#!") {
                for def in self.languages.values() {
                    if def.shebangs.iter().any(|s| first_line.contains(s.as_str())) {
                        return def.id.clone();
                    }
                }
            }
            if let Some(inferred) = detect_by_content_heuristics(sample) {
                return inferred.to_string();
            }
        }

        "plaintext".to_string()
    }
}

pub fn parse_language_jsonc(raw: &str) -> SyntaxResult<LanguageDefinition> {
    let opts = jsonc_parser::ParseOptions {
        allow_comments: true,
        allow_trailing_commas: true,
        allow_loose_object_property_names: false,
    };
    let val = jsonc_parser::parse_to_serde_value(raw, &opts)
        .map_err(|e| SyntaxError::Jsonc(e.to_string()))?
        .ok_or_else(|| SyntaxError::Jsonc("Empty language definition".into()))?;
    serde_json::from_value(val).map_err(|e| SyntaxError::Jsonc(e.to_string()))
}

fn detect_by_content_heuristics(sample: &str) -> Option<&'static str> {
    let trimmed = sample.trim_start();
    if trimmed.starts_with('{') && trimmed.contains("\":") {
        return Some("jsonc");
    }
    if trimmed.starts_with("<!DOCTYPE html") || trimmed.starts_with("<html") {
        return Some("html");
    }
    if trimmed.contains("fn main()") || trimmed.contains("pub struct ") || trimmed.contains("impl ") {
        return Some("rust");
    }
    if trimmed.contains("def ") && trimmed.contains(":\n") {
        return Some("python");
    }
    if trimmed.contains("export interface ") || trimmed.contains("export function ") {
        return Some("typescript");
    }
    None
}

fn builtin_languages() -> Vec<LanguageDefinition> {
    vec![
        LanguageDefinition {
            id: "rust".into(),
            display_name: "Rust".into(),
            extensions: vec!["rs".into()],
            filenames: vec![],
            shebangs: vec!["rust-script".into()],
            comment_prefix: Some("//".into()),
            tree_sitter_library: None,
            tree_sitter_symbol: Some("tree_sitter_rust".into()),
            highlights_query: None,
            textmate_grammar: None,
            lsp_command: Some("rust-analyzer".into()),
            lsp_args: vec![],
            formatter_command: Some("rustfmt".into()),
            formatter_args: vec!["--edition".into(), "2021".into()],
        },
        LanguageDefinition {
            id: "typescript".into(),
            display_name: "TypeScript".into(),
            extensions: vec!["ts".into(), "tsx".into()],
            filenames: vec![],
            shebangs: vec!["ts-node".into(), "deno".into(), "bun".into()],
            comment_prefix: Some("//".into()),
            tree_sitter_library: None,
            tree_sitter_symbol: Some("tree_sitter_typescript".into()),
            highlights_query: None,
            textmate_grammar: None,
            lsp_command: Some("typescript-language-server".into()),
            lsp_args: vec!["--stdio".into()],
            formatter_command: Some("prettier".into()),
            formatter_args: vec!["--parser".into(), "typescript".into()],
        },
        LanguageDefinition {
            id: "javascript".into(),
            display_name: "JavaScript".into(),
            extensions: vec!["js".into(), "jsx".into(), "mjs".into(), "cjs".into()],
            filenames: vec![],
            shebangs: vec!["node".into()],
            comment_prefix: Some("//".into()),
            tree_sitter_library: None,
            tree_sitter_symbol: Some("tree_sitter_javascript".into()),
            highlights_query: None,
            textmate_grammar: None,
            lsp_command: Some("typescript-language-server".into()),
            lsp_args: vec!["--stdio".into()],
            formatter_command: Some("prettier".into()),
            formatter_args: vec!["--parser".into(), "babel".into()],
        },
        LanguageDefinition {
            id: "python".into(),
            display_name: "Python".into(),
            extensions: vec!["py".into(), "pyi".into()],
            filenames: vec![],
            shebangs: vec!["python".into(), "python3".into()],
            comment_prefix: Some("#".into()),
            tree_sitter_library: None,
            tree_sitter_symbol: Some("tree_sitter_python".into()),
            highlights_query: None,
            textmate_grammar: None,
            lsp_command: Some("pyright-langserver".into()),
            lsp_args: vec!["--stdio".into()],
            formatter_command: Some("ruff".into()),
            formatter_args: vec!["format".into(), "-".into()],
        },
        LanguageDefinition {
            id: "jsonc".into(),
            display_name: "JSON / JSONC".into(),
            extensions: vec!["json".into(), "jsonc".into()],
            filenames: vec![],
            shebangs: vec![],
            comment_prefix: Some("//".into()),
            tree_sitter_library: None,
            tree_sitter_symbol: Some("tree_sitter_json".into()),
            highlights_query: None,
            textmate_grammar: None,
            lsp_command: None,
            lsp_args: vec![],
            formatter_command: Some("prettier".into()),
            formatter_args: vec!["--parser".into(), "json".into()],
        },
        LanguageDefinition {
            id: "toml".into(),
            display_name: "TOML".into(),
            extensions: vec!["toml".into()],
            filenames: vec!["Cargo.toml".into(), "pyproject.toml".into()],
            shebangs: vec![],
            comment_prefix: Some("#".into()),
            tree_sitter_library: None,
            tree_sitter_symbol: Some("tree_sitter_toml".into()),
            highlights_query: None,
            textmate_grammar: None,
            lsp_command: Some("taplo".into()),
            lsp_args: vec!["lsp".into(), "stdio".into()],
            formatter_command: Some("taplo".into()),
            formatter_args: vec!["fmt".into(), "-".into()],
        },
        LanguageDefinition {
            id: "go".into(),
            display_name: "Go".into(),
            extensions: vec!["go".into()],
            filenames: vec![],
            shebangs: vec![],
            comment_prefix: Some("//".into()),
            tree_sitter_library: None,
            tree_sitter_symbol: Some("tree_sitter_go".into()),
            highlights_query: None,
            textmate_grammar: None,
            lsp_command: Some("gopls".into()),
            lsp_args: vec![],
            formatter_command: Some("gofmt".into()),
            formatter_args: vec![],
        },
        LanguageDefinition {
            id: "markdown".into(),
            display_name: "Markdown".into(),
            extensions: vec!["md".into(), "markdown".into()],
            filenames: vec![],
            shebangs: vec![],
            comment_prefix: Some(">".into()),
            tree_sitter_library: None,
            tree_sitter_symbol: None,
            highlights_query: None,
            textmate_grammar: None,
            lsp_command: None,
            lsp_args: vec![],
            formatter_command: None,
            formatter_args: vec![],
        },
        LanguageDefinition {
            id: "shell".into(),
            display_name: "Shell".into(),
            extensions: vec!["sh".into(), "bash".into(), "zsh".into(), "fish".into()],
            filenames: vec![],
            shebangs: vec!["bash".into(), "sh".into(), "zsh".into(), "fish".into()],
            comment_prefix: Some("#".into()),
            tree_sitter_library: None,
            tree_sitter_symbol: Some("tree_sitter_bash".into()),
            highlights_query: None,
            textmate_grammar: None,
            lsp_command: Some("bash-language-server".into()),
            lsp_args: vec!["start".into()],
            formatter_command: None,
            formatter_args: vec![],
        },
        LanguageDefinition {
            id: "c".into(),
            display_name: "C".into(),
            extensions: vec!["c".into(), "h".into()],
            filenames: vec![],
            shebangs: vec![],
            comment_prefix: Some("//".into()),
            tree_sitter_library: None,
            tree_sitter_symbol: Some("tree_sitter_c".into()),
            highlights_query: None,
            textmate_grammar: None,
            lsp_command: Some("clangd".into()),
            lsp_args: vec!["--background-index".into()],
            formatter_command: Some("clang-format".into()),
            formatter_args: vec![],
        },
        LanguageDefinition {
            id: "cpp".into(),
            display_name: "C++".into(),
            extensions: vec!["cpp".into(), "cc".into(), "cxx".into(), "hpp".into()],
            filenames: vec![],
            shebangs: vec![],
            comment_prefix: Some("//".into()),
            tree_sitter_library: None,
            tree_sitter_symbol: Some("tree_sitter_cpp".into()),
            highlights_query: None,
            textmate_grammar: None,
            lsp_command: Some("clangd".into()),
            lsp_args: vec!["--background-index".into()],
            formatter_command: Some("clang-format".into()),
            formatter_args: vec![],
        },
        LanguageDefinition {
            id: "java".into(),
            display_name: "Java".into(),
            extensions: vec!["java".into()],
            filenames: vec![],
            shebangs: vec![],
            comment_prefix: Some("//".into()),
            tree_sitter_library: None,
            tree_sitter_symbol: Some("tree_sitter_java".into()),
            highlights_query: None,
            textmate_grammar: None,
            lsp_command: Some("jdtls".into()),
            lsp_args: vec![],
            formatter_command: None,
            formatter_args: vec![],
        },
        LanguageDefinition {
            id: "powershell".into(),
            display_name: "PowerShell".into(),
            extensions: vec!["ps1".into(), "psm1".into()],
            filenames: vec![],
            shebangs: vec!["pwsh".into()],
            comment_prefix: Some("#".into()),
            tree_sitter_library: None,
            tree_sitter_symbol: Some("tree_sitter_powershell".into()),
            highlights_query: None,
            textmate_grammar: None,
            lsp_command: None,
            lsp_args: vec![],
            formatter_command: None,
            formatter_args: vec![],
        },
        LanguageDefinition {
            id: "batch".into(),
            display_name: "Windows Batch".into(),
            extensions: vec!["bat".into(), "cmd".into()],
            filenames: vec![],
            shebangs: vec![],
            comment_prefix: Some("REM".into()),
            tree_sitter_library: None,
            tree_sitter_symbol: None,
            highlights_query: None,
            textmate_grammar: None,
            lsp_command: None,
            lsp_args: vec![],
            formatter_command: None,
            formatter_args: vec![],
        },
        // Tier 2 languages
        LanguageDefinition {
            id: "ruby".into(),
            display_name: "Ruby".into(),
            extensions: vec!["rb".into()],
            filenames: vec!["Gemfile".into(), "Rakefile".into()],
            shebangs: vec!["ruby".into()],
            comment_prefix: Some("#".into()),
            tree_sitter_library: None,
            tree_sitter_symbol: Some("tree_sitter_ruby".into()),
            highlights_query: None,
            textmate_grammar: None,
            lsp_command: Some("solargraph".into()),
            lsp_args: vec!["stdio".into()],
            formatter_command: None,
            formatter_args: vec![],
        },
        LanguageDefinition {
            id: "php".into(),
            display_name: "PHP".into(),
            extensions: vec!["php".into()],
            filenames: vec![],
            shebangs: vec!["php".into()],
            comment_prefix: Some("//".into()),
            tree_sitter_library: None,
            tree_sitter_symbol: Some("tree_sitter_php".into()),
            highlights_query: None,
            textmate_grammar: None,
            lsp_command: Some("intelephense".into()),
            lsp_args: vec!["--stdio".into()],
            formatter_command: None,
            formatter_args: vec![],
        },
        LanguageDefinition {
            id: "csharp".into(),
            display_name: "C#".into(),
            extensions: vec!["cs".into(), "csx".into()],
            filenames: vec![],
            shebangs: vec!["dotnet-script".into()],
            comment_prefix: Some("//".into()),
            tree_sitter_library: None,
            tree_sitter_symbol: Some("tree_sitter_c_sharp".into()),
            highlights_query: None,
            textmate_grammar: None,
            lsp_command: Some("csharp-ls".into()),
            lsp_args: vec![],
            formatter_command: None,
            formatter_args: vec![],
        },
        LanguageDefinition {
            id: "lua".into(),
            display_name: "Lua".into(),
            extensions: vec!["lua".into()],
            filenames: vec![],
            shebangs: vec!["lua".into()],
            comment_prefix: Some("--".into()),
            tree_sitter_library: None,
            tree_sitter_symbol: Some("tree_sitter_lua".into()),
            highlights_query: None,
            textmate_grammar: None,
            lsp_command: Some("lua-language-server".into()),
            lsp_args: vec![],
            formatter_command: Some("stylua".into()),
            formatter_args: vec!["-".into()],
        },
        LanguageDefinition {
            id: "perl".into(),
            display_name: "Perl".into(),
            extensions: vec!["pl".into(), "pm".into()],
            filenames: vec![],
            shebangs: vec!["perl".into()],
            comment_prefix: Some("#".into()),
            tree_sitter_library: None,
            tree_sitter_symbol: Some("tree_sitter_perl".into()),
            highlights_query: None,
            textmate_grammar: None,
            lsp_command: None,
            lsp_args: vec![],
            formatter_command: None,
            formatter_args: vec![],
        },
        LanguageDefinition {
            id: "zig".into(),
            display_name: "Zig".into(),
            extensions: vec!["zig".into()],
            filenames: vec![],
            shebangs: vec![],
            comment_prefix: Some("//".into()),
            tree_sitter_library: None,
            tree_sitter_symbol: Some("tree_sitter_zig".into()),
            highlights_query: None,
            textmate_grammar: None,
            lsp_command: Some("zls".into()),
            lsp_args: vec![],
            formatter_command: Some("zig".into()),
            formatter_args: vec!["fmt".into(), "--stdin".into()],
        },
        LanguageDefinition {
            id: "kotlin".into(),
            display_name: "Kotlin".into(),
            extensions: vec!["kt".into(), "kts".into()],
            filenames: vec![],
            shebangs: vec!["kotlin".into()],
            comment_prefix: Some("//".into()),
            tree_sitter_library: None,
            tree_sitter_symbol: Some("tree_sitter_kotlin".into()),
            highlights_query: None,
            textmate_grammar: None,
            lsp_command: Some("kotlin-language-server".into()),
            lsp_args: vec![],
            formatter_command: None,
            formatter_args: vec![],
        },
        // Tier 3 languages
        LanguageDefinition {
            id: "dart".into(),
            display_name: "Dart".into(),
            extensions: vec!["dart".into()],
            filenames: vec![],
            shebangs: vec!["dart".into()],
            comment_prefix: Some("//".into()),
            tree_sitter_library: None,
            tree_sitter_symbol: Some("tree_sitter_dart".into()),
            highlights_query: None,
            textmate_grammar: None,
            lsp_command: Some("dart".into()),
            lsp_args: vec!["language-server".into(), "--protocol=lsp".into()],
            formatter_command: Some("dart".into()),
            formatter_args: vec!["format".into()],
        },
        LanguageDefinition {
            id: "elixir".into(),
            display_name: "Elixir".into(),
            extensions: vec!["ex".into(), "exs".into()],
            filenames: vec![],
            shebangs: vec!["elixir".into()],
            comment_prefix: Some("#".into()),
            tree_sitter_library: None,
            tree_sitter_symbol: Some("tree_sitter_elixir".into()),
            highlights_query: None,
            textmate_grammar: None,
            lsp_command: Some("elixir-ls".into()),
            lsp_args: vec![],
            formatter_command: None,
            formatter_args: vec![],
        },
        LanguageDefinition {
            id: "r".into(),
            display_name: "R".into(),
            extensions: vec!["r".into(), "R".into()],
            filenames: vec![],
            shebangs: vec!["Rscript".into()],
            comment_prefix: Some("#".into()),
            tree_sitter_library: None,
            tree_sitter_symbol: Some("tree_sitter_r".into()),
            highlights_query: None,
            textmate_grammar: None,
            lsp_command: None,
            lsp_args: vec![],
            formatter_command: None,
            formatter_args: vec![],
        },
        LanguageDefinition {
            id: "sql".into(),
            display_name: "SQL".into(),
            extensions: vec!["sql".into()],
            filenames: vec![],
            shebangs: vec![],
            comment_prefix: Some("--".into()),
            tree_sitter_library: None,
            tree_sitter_symbol: Some("tree_sitter_sql".into()),
            highlights_query: None,
            textmate_grammar: None,
            lsp_command: Some("sqls".into()),
            lsp_args: vec![],
            formatter_command: None,
            formatter_args: vec![],
        },
        LanguageDefinition {
            id: "haskell".into(),
            display_name: "Haskell".into(),
            extensions: vec!["hs".into()],
            filenames: vec![],
            shebangs: vec!["runghc".into()],
            comment_prefix: Some("--".into()),
            tree_sitter_library: None,
            tree_sitter_symbol: Some("tree_sitter_haskell".into()),
            highlights_query: None,
            textmate_grammar: None,
            lsp_command: Some("haskell-language-server-wrapper".into()),
            lsp_args: vec!["--lsp".into()],
            formatter_command: None,
            formatter_args: vec![],
        },
    ]
}
