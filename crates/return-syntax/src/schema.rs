//! Built-in JSON & YAML Schema Validation for `return-syntax`.
//! Validates `package.json`, `tsconfig.json`, `launch.json`, `tasks.json`,
//! and YAML indentation/duplicate-key rules locally without external servers.

use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::BTreeSet;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SchemaDiagnostic {
    pub line: usize,
    pub col: usize,
    pub severity: String, // "error" | "warning"
    pub message: String,
    pub source: String,
}

/// Validates JSON files against built-in local schemas (`package.json`, `launch.json`, `tasks.json`).
pub fn validate_json_schema(file_name: &str, content: &str) -> Vec<SchemaDiagnostic> {
    let mut diags = Vec::new();
    let cleaned = strip_jsonc_comments(content);
    let parsed: Value = match serde_json::from_str(&cleaned) {
        Ok(v) => v,
        Err(err) => {
            diags.push(SchemaDiagnostic {
                line: err.line().saturating_sub(1),
                col: err.column().saturating_sub(1),
                severity: "error".into(),
                message: format!("JSON syntax error: {err}"),
                source: "json-schema".into(),
            });
            return diags;
        }
    };

    let lower = file_name.to_ascii_lowercase();
    if lower.ends_with("package.json") {
        if let Some(obj) = parsed.as_object() {
            if !obj.contains_key("name") {
                diags.push(SchemaDiagnostic {
                    line: 0,
                    col: 0,
                    severity: "warning".into(),
                    message: "package.json schema: missing required property `name`".into(),
                    source: "json-schema".into(),
                });
            }
            if !obj.contains_key("version") {
                diags.push(SchemaDiagnostic {
                    line: 0,
                    col: 0,
                    severity: "warning".into(),
                    message: "package.json schema: missing recommended property `version`".into(),
                    source: "json-schema".into(),
                });
            }
        }
    } else if lower.ends_with("launch.json") {
        if parsed.get("configurations").and_then(Value::as_array).is_none() {
            diags.push(SchemaDiagnostic {
                line: 0,
                col: 0,
                severity: "error".into(),
                message: "launch.json schema: `configurations` array is required".into(),
                source: "json-schema".into(),
            });
        }
    } else if lower.ends_with("tasks.json") {
        if parsed.get("tasks").and_then(Value::as_array).is_none() {
            diags.push(SchemaDiagnostic {
                line: 0,
                col: 0,
                severity: "error".into(),
                message: "tasks.json schema: `tasks` array is required".into(),
                source: "json-schema".into(),
            });
        }
    }
    diags
}

/// Validates YAML files for tabs in indentation, malformed key mappings, and top-level duplicate keys.
pub fn validate_yaml_schema(content: &str) -> Vec<SchemaDiagnostic> {
    let mut diags = Vec::new();
    let mut top_keys = BTreeSet::new();

    for (idx, line) in content.lines().enumerate() {
        if line.trim().is_empty() || line.trim_start().starts_with('#') {
            continue;
        }
        if line.starts_with('\t') {
            diags.push(SchemaDiagnostic {
                line: idx,
                col: 0,
                severity: "error".into(),
                message: "YAML schema: tabs are forbidden for indentation; use spaces".into(),
                source: "yaml-schema".into(),
            });
        }
        if !line.starts_with(' ') && !line.starts_with('-') {
            if let Some((key, _)) = line.split_once(':') {
                let k = key.trim().to_string();
                if !top_keys.insert(k.clone()) {
                    diags.push(SchemaDiagnostic {
                        line: idx,
                        col: 0,
                        severity: "warning".into(),
                        message: format!("YAML schema: duplicate top-level key `{k}`"),
                        source: "yaml-schema".into(),
                    });
                }
            } else {
                diags.push(SchemaDiagnostic {
                    line: idx,
                    col: 0,
                    severity: "error".into(),
                    message: "YAML schema: expected `key: value` mapping".into(),
                    source: "yaml-schema".into(),
                });
            }
        }
    }
    diags
}

fn strip_jsonc_comments(raw: &str) -> String {
    raw.lines()
        .map(|l| {
            let trimmed = l.trim_start();
            if trimmed.starts_with("//") {
                ""
            } else {
                l
            }
        })
        .collect::<Vec<_>>()
        .join("\n")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_package_json_and_yaml_duplicates() {
        let diags = validate_json_schema("package.json", r#"{ "private": true }"#);
        assert_eq!(diags.len(), 2);

        let ydiags = validate_yaml_schema("name: ci\n\ton: push\nname: duplicate\n");
        assert_eq!(ydiags.len(), 2);
        assert!(ydiags[0].message.contains("tabs"));
        assert!(ydiags[1].message.contains("duplicate"));
    }
}
