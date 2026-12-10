//! VS Code `keybindings.json` engine with `"when"` clause boolean evaluation,
//! OS `Cmd`/`Ctrl` chord normalization, and Vim / Emacs / Sublime keymap presets.

use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum KeymapPreset {
    Standard,
    Vim,
    Emacs,
    Sublime,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct KeybindingRule {
    pub id: String,
    pub key: String,
    #[serde(default)]
    pub mac: Option<String>,
    pub command: String,
    #[serde(default)]
    pub when: Option<String>,
    #[serde(default)]
    pub source: String,
}

#[derive(Debug, Clone, Default)]
pub struct WhenContext {
    pub flags: BTreeMap<String, bool>,
    pub values: BTreeMap<String, String>,
}

impl WhenContext {
    pub fn set_flag(&mut self, key: impl Into<String>, value: bool) {
        self.flags.insert(key.into(), value);
    }

    pub fn set_value(&mut self, key: impl Into<String>, value: impl Into<String>) {
        self.values.insert(key.into(), value.into());
    }
}

/// Evaluates VS Code `"when"` expressions supporting `||`, `&&`, `!`, `==`, `!=`, and parentheses.
pub fn evaluate_when_clause(expr: &str, ctx: &WhenContext) -> bool {
    let trimmed = expr.trim();
    if trimmed.is_empty() {
        return true;
    }
    eval_or(trimmed, ctx)
}

fn strip_outer_parens(s: &str) -> &str {
    let mut cur = s.trim();
    while cur.starts_with('(') && cur.ends_with(')') {
        let mut depth = 0i32;
        let mut wraps_all = true;
        for (idx, ch) in cur.char_indices() {
            match ch {
                '(' => depth += 1,
                ')' => {
                    depth -= 1;
                    if depth == 0 && idx < cur.len() - 1 {
                        wraps_all = false;
                        break;
                    }
                }
                _ => {}
            }
        }
        if wraps_all {
            cur = cur[1..cur.len() - 1].trim();
        } else {
            break;
        }
    }
    cur
}

fn split_top_level<'a>(expr: &'a str, op: &str) -> Vec<&'a str> {
    let mut parts = Vec::new();
    let bytes = expr.as_bytes();
    let op_bytes = op.as_bytes();
    let mut depth = 0i32;
    let mut start = 0usize;
    let mut i = 0usize;

    while i < bytes.len() {
        match bytes[i] {
            b'(' => depth += 1,
            b')' => depth -= 1,
            _ if depth == 0
                && i + op_bytes.len() <= bytes.len()
                && &bytes[i..i + op_bytes.len()] == op_bytes =>
            {
                parts.push(expr[start..i].trim());
                i += op_bytes.len();
                start = i;
                continue;
            }
            _ => {}
        }
        i += 1;
    }
    parts.push(expr[start..].trim());
    parts
}

fn eval_or(expr: &str, ctx: &WhenContext) -> bool {
    let clean = strip_outer_parens(expr);
    let parts = split_top_level(clean, "||");
    if parts.len() > 1 {
        return parts.into_iter().any(|p| eval_and(p, ctx));
    }
    eval_and(clean, ctx)
}

fn eval_and(expr: &str, ctx: &WhenContext) -> bool {
    let clean = strip_outer_parens(expr);
    let parts = split_top_level(clean, "&&");
    if parts.len() > 1 {
        return parts.into_iter().all(|p| eval_atom(p, ctx));
    }
    eval_atom(clean, ctx)
}

fn eval_atom(expr: &str, ctx: &WhenContext) -> bool {
    let clean = strip_outer_parens(expr);
    if let Some(rest) = clean.strip_prefix('!') {
        return !eval_atom(rest, ctx);
    }
    if let Some((lhs, rhs)) = clean.split_once("!=") {
        let key = lhs.trim();
        let expected = rhs.trim().trim_matches(|c| c == '\'' || c == '"');
        return ctx.values.get(key).map(String::as_str).unwrap_or("") != expected;
    }
    if let Some((lhs, rhs)) = clean.split_once("==") {
        let key = lhs.trim();
        let expected = rhs.trim().trim_matches(|c| c == '\'' || c == '"');
        return ctx.values.get(key).map(String::as_str).unwrap_or("") == expected;
    }
    match clean {
        "true" => true,
        "false" => false,
        other => *ctx.flags.get(other).unwrap_or(&false),
    }
}

/// Normalizes a shortcut chord to macOS (`Cmd`) or Linux/Windows (`Ctrl`).
pub fn format_chord_for_os(rule: &KeybindingRule, is_macos: bool) -> String {
    if is_macos {
        if let Some(mac) = &rule.mac {
            return mac.clone();
        }
        return rule.key.replace("Ctrl+", "Cmd+");
    }
    rule.key.clone()
}

/// Returns preset-specific default bindings (Standard, Vim, Emacs, or Sublime).
pub fn preset_keybindings(preset: KeymapPreset) -> Vec<KeybindingRule> {
    let mut base = vec![
        KeybindingRule {
            id: "workbench.action.showCommands".into(),
            key: "Ctrl+Shift+P".into(),
            mac: Some("Cmd+Shift+P".into()),
            command: "workbench.action.showCommands".into(),
            when: None,
            source: "default".into(),
        },
        KeybindingRule {
            id: "workbench.action.quickOpen".into(),
            key: "Ctrl+P".into(),
            mac: Some("Cmd+P".into()),
            command: "workbench.action.quickOpen".into(),
            when: None,
            source: "default".into(),
        },
        KeybindingRule {
            id: "editor.action.addSelectionToNextFindMatch".into(),
            key: "Ctrl+D".into(),
            mac: Some("Cmd+D".into()),
            command: "editor.action.addSelectionToNextFindMatch".into(),
            when: Some("editorTextFocus".into()),
            source: "default".into(),
        },
        KeybindingRule {
            id: "workbench.action.tasks.build".into(),
            key: "Ctrl+Shift+B".into(),
            mac: Some("Cmd+Shift+B".into()),
            command: "workbench.action.tasks.build".into(),
            when: None,
            source: "default".into(),
        },
    ];

    match preset {
        KeymapPreset::Standard => {}
        KeymapPreset::Vim => {
            base.push(KeybindingRule {
                id: "vim.deleteLine".into(),
                key: "d d".into(),
                mac: None,
                command: "editor.action.deleteLines".into(),
                when: Some("editorTextFocus && vim.mode == 'NORMAL'".into()),
                source: "vim".into(),
            });
        }
        KeymapPreset::Emacs => {
            base.push(KeybindingRule {
                id: "emacs.killLine".into(),
                key: "Ctrl+K".into(),
                mac: None,
                command: "editor.action.deleteLines".into(),
                when: Some("editorTextFocus && !editorReadonly".into()),
                source: "emacs".into(),
            });
        }
        KeymapPreset::Sublime => {
            base.push(KeybindingRule {
                id: "sublime.gotoAnything".into(),
                key: "Ctrl+P".into(),
                mac: Some("Cmd+P".into()),
                command: "workbench.action.quickOpen".into(),
                when: None,
                source: "sublime".into(),
            });
            base.push(KeybindingRule {
                id: "sublime.joinLines".into(),
                key: "Ctrl+J".into(),
                mac: Some("Cmd+J".into()),
                command: "editor.action.joinLines".into(),
                when: Some("editorTextFocus && !editorReadonly".into()),
                source: "sublime".into(),
            });
            base.push(KeybindingRule {
                id: "sublime.duplicateLine".into(),
                key: "Ctrl+Shift+D".into(),
                mac: Some("Cmd+Shift+D".into()),
                command: "editor.action.copyLinesDownAction".into(),
                when: Some("editorTextFocus && !editorReadonly".into()),
                source: "sublime".into(),
            });
        }
    }
    base
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn evaluates_complex_when_clauses() {
        let mut ctx = WhenContext::default();
        ctx.set_flag("editorTextFocus", true);
        ctx.set_flag("editorReadonly", false);
        ctx.set_value("editorLangId", "rust");

        assert!(evaluate_when_clause(
            "editorTextFocus && !editorReadonly && editorLangId == 'rust'",
            &ctx
        ));
        assert!(!evaluate_when_clause(
            "editorTextFocus && editorLangId == 'python'",
            &ctx
        ));
        assert!(evaluate_when_clause(
            "(editorReadonly || editorLangId == 'rust') && editorLangId != 'go'",
            &ctx
        ));
    }

    #[test]
    fn sublime_preset_registers_join_and_duplicate_chords() {
        let rules = preset_keybindings(KeymapPreset::Sublime);
        assert!(rules.iter().any(|r| r.id == "sublime.joinLines"));
        assert!(rules.iter().any(|r| r.id == "sublime.duplicateLine"));
    }
}
