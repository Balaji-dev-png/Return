//! `return-syntax`: Tree-sitter dynamic grammar loader + TextMate fallback
//! mapped strictly onto monochrome typographic token styles.

pub mod emmet;
pub mod highlighter;
pub mod lang_config;
pub mod registry;
pub mod schema;

pub use emmet::{
    expand_emmet_abbreviation, extract_region_markers, organize_imports, RegionFold,
};
pub use highlighter::{
    capture_index_to_monochrome, textmate_scope_to_monochrome, DynamicTreeSitterEngine,
    TextMateFallbackEngine, CAPTURE_NAMES,
};
pub use lang_config::{
    default_language_configuration, AutoClosingPair, CommentRule, IndentationRules,
    LanguageConfiguration,
};
pub use registry::{parse_language_jsonc, LanguageDefinition, LanguageRegistry, SyntaxError, SyntaxResult};
pub use schema::{validate_json_schema, validate_yaml_schema, SchemaDiagnostic};

use serde::{Deserialize, Serialize};
use std::path::Path;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum MonochromeStyle {
    Keyword,
    Type,
    Function,
    String,
    Number,
    Comment,
    Macro,
    Operator,
    Punctuation,
    Plain,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct StyledSpan {
    pub start_byte: usize,
    pub end_byte: usize,
    pub style: MonochromeStyle,
}

pub trait SyntaxHighlighter: Send + Sync {
    fn language_id(&self) -> &str;
    fn highlight_line(&self, line_text: &str) -> Vec<StyledSpan>;
}

/// Convenience helper using default built-in language registry (filename, extension,
/// shebang, and content heuristics).
pub fn detect_language(path: Option<&Path>, content_sample: Option<&str>) -> String {
    LanguageRegistry::with_builtins().detect(path, content_sample)
}
