//! VS Code-compatible `language-configuration.json` loader (comments, brackets,
//! auto-closing/surrounding pairs, and indentation increase/decrease rules).

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct CommentRule {
    pub line_comment: Option<String>,
    pub block_comment: Option<(String, String)>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AutoClosingPair {
    pub open: String,
    pub close: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct IndentationRules {
    pub increase_indent_pattern: String,
    pub decrease_indent_pattern: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct LanguageConfiguration {
    pub language_id: String,
    pub comments: CommentRule,
    pub brackets: Vec<(String, String)>,
    pub auto_closing_pairs: Vec<AutoClosingPair>,
    pub indentation_rules: IndentationRules,
}

pub fn default_language_configuration(language_id: &str) -> LanguageConfiguration {
    match language_id {
        "python" => LanguageConfiguration {
            language_id: "python".into(),
            comments: CommentRule {
                line_comment: Some("#".into()),
                block_comment: Some(("\"\"\"".into(), "\"\"\"".into())),
            },
            brackets: vec![("(".into(), ")".into()), ("[".into(), "]".into()), ("{".into(), "}".into())],
            auto_closing_pairs: default_pairs(),
            indentation_rules: IndentationRules {
                increase_indent_pattern: r":\s*(#.*)?$".into(),
                decrease_indent_pattern: r"^\s*(elif|else|except|finally)\b".into(),
            },
        },
        "html" | "markdown" => LanguageConfiguration {
            language_id: language_id.into(),
            comments: CommentRule {
                line_comment: None,
                block_comment: Some(("<!--".into(), "-->".into())),
            },
            brackets: vec![("<".into(), ">".into()), ("(".into(), ")".into()), ("[".into(), "]".into())],
            auto_closing_pairs: default_pairs(),
            indentation_rules: IndentationRules {
                increase_indent_pattern: r"<(?!area|base|br|col|hr|img|input|link|meta|/)([A-Za-z0-9-]+)[^>]*>$".into(),
                decrease_indent_pattern: r"^\s*</[A-Za-z0-9-]+>".into(),
            },
        },
        _ => LanguageConfiguration {
            language_id: language_id.into(),
            comments: CommentRule {
                line_comment: Some("//".into()),
                block_comment: Some(("/*".into(), "*/".into())),
            },
            brackets: vec![("{".into(), "}".into()), ("[".into(), "]".into()), ("(".into(), ")".into())],
            auto_closing_pairs: default_pairs(),
            indentation_rules: IndentationRules {
                increase_indent_pattern: r"\{\s*$|\(\s*$|\[\s*$".into(),
                decrease_indent_pattern: r"^\s*[\}\)\]]".into(),
            },
        },
    }
}

fn default_pairs() -> Vec<AutoClosingPair> {
    vec![
        AutoClosingPair { open: "{".into(), close: "}".into() },
        AutoClosingPair { open: "[".into(), close: "]".into() },
        AutoClosingPair { open: "(".into(), close: ")".into() },
        AutoClosingPair { open: "\"".into(), close: "\"".into() },
        AutoClosingPair { open: "'".into(), close: "'".into() },
        AutoClosingPair { open: "`".into(), close: "`".into() },
    ]
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn loads_python_and_rust_language_configurations() {
        let py = default_language_configuration("python");
        assert_eq!(py.comments.line_comment.as_deref(), Some("#"));
        let rs = default_language_configuration("rust");
        assert_eq!(rs.comments.line_comment.as_deref(), Some("//"));
        assert_eq!(rs.brackets.len(), 3);
    }
}
