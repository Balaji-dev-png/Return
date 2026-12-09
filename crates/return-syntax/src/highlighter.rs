use crate::registry::{LanguageDefinition, SyntaxError, SyntaxResult};
use crate::{MonochromeStyle, StyledSpan};
use libloading::{Library, Symbol};
use std::fs;
use std::path::Path;
use syntect::parsing::{ParseState, ScopeStack, SyntaxReference, SyntaxSet, SyntaxSetBuilder};
use tree_sitter::Language;
use tree_sitter_highlight::{HighlightConfiguration, HighlightEvent, Highlighter};

/// Standard tree-sitter highlight capture names mapped onto monochrome token roles.
pub const CAPTURE_NAMES: &[&str] = &[
    "keyword",
    "type",
    "type.builtin",
    "function",
    "function.method",
    "function.macro",
    "string",
    "number",
    "comment",
    "operator",
    "punctuation",
    "punctuation.bracket",
    "punctuation.delimiter",
];

pub fn capture_index_to_monochrome(idx: usize) -> MonochromeStyle {
    match CAPTURE_NAMES.get(idx).copied().unwrap_or("") {
        "keyword" => MonochromeStyle::Keyword,
        "type" | "type.builtin" => MonochromeStyle::Type,
        "function" | "function.method" => MonochromeStyle::Function,
        "function.macro" => MonochromeStyle::Macro,
        "string" => MonochromeStyle::String,
        "number" => MonochromeStyle::Number,
        "comment" => MonochromeStyle::Comment,
        "operator" => MonochromeStyle::Operator,
        "punctuation" | "punctuation.bracket" | "punctuation.delimiter" => {
            MonochromeStyle::Punctuation
        }
        _ => MonochromeStyle::Plain,
    }
}

/// Maps TextMate scopes (`keyword.control`, `comment.line`, `entity.name.type`, etc.)
/// strictly to monochrome token styles (weight, italics, underline, luminance).
pub fn textmate_scope_to_monochrome(scope: &str) -> MonochromeStyle {
    if scope.contains("comment") {
        MonochromeStyle::Comment
    } else if scope.contains("string") {
        MonochromeStyle::String
    } else if scope.contains("keyword") || scope.contains("storage") {
        MonochromeStyle::Keyword
    } else if scope.contains("entity.name.type")
        || scope.contains("support.type")
        || scope.contains("entity.name.struct")
    {
        MonochromeStyle::Type
    } else if scope.contains("entity.name.function") || scope.contains("support.function") {
        MonochromeStyle::Function
    } else if scope.contains("constant.numeric") {
        MonochromeStyle::Number
    } else if scope.contains("support.macro") || scope.contains("meta.macro") {
        MonochromeStyle::Macro
    } else if scope.contains("keyword.operator") {
        MonochromeStyle::Operator
    } else if scope.contains("punctuation") {
        MonochromeStyle::Punctuation
    } else {
        MonochromeStyle::Plain
    }
}

/// Loads a compiled tree-sitter language dynamically from a local `.so` / `.dll`
/// without recompiling `return`.
pub struct DynamicTreeSitterEngine {
    _library: Library,
    config: HighlightConfiguration,
}

impl DynamicTreeSitterEngine {
    pub fn load_from_definition(def: &LanguageDefinition) -> SyntaxResult<Self> {
        let lib_path = def.tree_sitter_library.as_ref().ok_or_else(|| {
            SyntaxError::DynamicGrammar(format!("No tree_sitter_library configured for {}", def.id))
        })?;
        let symbol_name = def
            .tree_sitter_symbol
            .clone()
            .unwrap_or_else(|| format!("tree_sitter_{}", def.id));
        let highlights_query = match &def.highlights_query {
            Some(p) => fs::read_to_string(p)?,
            None => String::new(),
        };

        // SAFETY: Loads user-installed local tree-sitter grammar binary exposing the standard C ABI.
        let library = unsafe {
            Library::new(lib_path).map_err(|e| SyntaxError::DynamicGrammar(e.to_string()))?
        };
        let language: Language = unsafe {
            let func: Symbol<unsafe extern "C" fn() -> Language> = library
                .get(symbol_name.as_bytes())
                .map_err(|e| SyntaxError::DynamicGrammar(e.to_string()))?;
            func()
        };

        let mut config = HighlightConfiguration::new(language, &def.id, &highlights_query, "", "")
            .map_err(|e| SyntaxError::TreeSitter(e.to_string()))?;
        config.configure(CAPTURE_NAMES);

        Ok(Self {
            _library: library,
            config,
        })
    }

    pub fn highlight_source(&self, source: &str) -> SyntaxResult<Vec<StyledSpan>> {
        let mut highlighter = Highlighter::new();
        let events = highlighter
            .highlight(&self.config, source.as_bytes(), None, |_| None)
            .map_err(|e| SyntaxError::TreeSitter(e.to_string()))?;

        let mut style_stack: Vec<MonochromeStyle> = Vec::new();
        let mut spans: Vec<StyledSpan> = Vec::new();

        for event in events {
            match event.map_err(|e| SyntaxError::TreeSitter(e.to_string()))? {
                HighlightEvent::HighlightStart(h) => {
                    style_stack.push(capture_index_to_monochrome(h.0));
                }
                HighlightEvent::HighlightEnd => {
                    style_stack.pop();
                }
                HighlightEvent::Source { start, end } => {
                    let style = style_stack.last().copied().unwrap_or(MonochromeStyle::Plain);
                    spans.push(StyledSpan {
                        start_byte: start,
                        end_byte: end,
                        style,
                    });
                }
            }
        }
        Ok(spans)
    }
}

/// TextMate grammar fallback engine powered by `syntect`, supporting both built-in
/// TextMate grammars and user-supplied local `.sublime-syntax` directories.
pub struct TextMateFallbackEngine {
    syntax_set: SyntaxSet,
}

impl Default for TextMateFallbackEngine {
    fn default() -> Self {
        Self::new()
    }
}

impl TextMateFallbackEngine {
    pub fn new() -> Self {
        Self {
            syntax_set: SyntaxSet::load_defaults_newlines(),
        }
    }

    /// Loads extra local TextMate / Sublime syntax files from a local folder.
    pub fn with_local_grammar_dir(dir: &Path) -> SyntaxResult<Self> {
        let mut builder: SyntaxSetBuilder = SyntaxSet::load_defaults_newlines().into_builder();
        if dir.exists() {
            builder
                .add_from_folder(dir, true)
                .map_err(|e| SyntaxError::DynamicGrammar(e.to_string()))?;
        }
        Ok(Self {
            syntax_set: builder.build(),
        })
    }

    fn find_syntax(&self, language_id: &str, extension: Option<&str>) -> &SyntaxReference {
        if let Some(ext) = extension {
            if let Some(s) = self.syntax_set.find_syntax_by_extension(ext) {
                return s;
            }
        }
        self.syntax_set
            .find_syntax_by_token(language_id)
            .unwrap_or_else(|| self.syntax_set.find_syntax_plain_text())
    }

    pub fn highlight_lines(
        &self,
        language_id: &str,
        extension: Option<&str>,
        lines: &[String],
    ) -> Vec<Vec<StyledSpan>> {
        let syntax = self.find_syntax(language_id, extension);
        let mut state = ParseState::new(syntax);
        let mut stack = ScopeStack::new();
        let mut output = Vec::with_capacity(lines.len());

        for line in lines {
            let line_with_nl = format!("{line}\n");
            let ops = match state.parse_line(&line_with_nl, &self.syntax_set) {
                Ok(o) => o,
                Err(_) => {
                    output.push(vec![StyledSpan {
                        start_byte: 0,
                        end_byte: line.len(),
                        style: MonochromeStyle::Plain,
                    }]);
                    continue;
                }
            };

            let mut spans = Vec::new();
            let mut cursor = 0usize;
            for (byte_pos, op) in ops {
                let clamped = byte_pos.min(line.len());
                if clamped > cursor {
                    let scope_str = stack.to_string();
                    spans.push(StyledSpan {
                        start_byte: cursor,
                        end_byte: clamped,
                        style: textmate_scope_to_monochrome(&scope_str),
                    });
                    cursor = clamped;
                }
                let _ = stack.apply(&op);
            }
            if cursor < line.len() {
                let scope_str = stack.to_string();
                spans.push(StyledSpan {
                    start_byte: cursor,
                    end_byte: line.len(),
                    style: textmate_scope_to_monochrome(&scope_str),
                });
            }
            output.push(spans);
        }

        output
    }
}
