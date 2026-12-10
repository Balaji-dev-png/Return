//! VS Code `keybindings.json` engine for Windows & Linux (`Ctrl`-based defaults only —
//! zero macOS/`Cmd` paths), `"when"` clause evaluation, Vim/Emacs/Sublime presets,
//! and Linux Desktop Environment shortcut conflict detection.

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
    pub command: String,
    #[serde(default)]
    pub when: Option<String>,
    #[serde(default)]
    pub source: String,
}

/// Flags keybindings commonly intercepted by GNOME, KDE Plasma, XFCE, or Wayland compositors.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct LinuxDeConflict {
    pub rule_id: String,
    pub key: String,
    pub command: String,
    pub desktop_environment: String,
    pub reason: String,
    pub suggested_rebind: String,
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

/// Normalizes a shortcut chord strictly for Windows/Linux (`Ctrl`-based).
pub fn normalize_ctrl_chord(chord: &str) -> String {
    chord
        .replace("Cmd+", "Ctrl+")
        .replace("Meta+", "Ctrl+")
        .trim()
        .to_string()
}

/// Detects shortcuts known to conflict with GNOME, KDE Plasma, XFCE, and Wayland compositors.
pub fn detect_linux_de_conflicts(rules: &[KeybindingRule]) -> Vec<LinuxDeConflict> {
    let mut conflicts = Vec::new();
    for rule in rules {
        let lower = rule.key.to_ascii_lowercase().replace(' ', "");
        if lower == "ctrl+alt+up" || lower == "ctrl+alt+down" || lower == "ctrl+alt+left" || lower == "ctrl+alt+right" {
            let dir = lower.rsplit('+').next().unwrap_or("down");
            conflicts.push(LinuxDeConflict {
                rule_id: rule.id.clone(),
                key: rule.key.clone(),
                command: rule.command.clone(),
                desktop_environment: "GNOME / XFCE / Cinnamon".into(),
                reason: "Workspace switching intercepts Ctrl+Alt+Arrow globally on Linux.".into(),
                suggested_rebind: format!("Shift+Alt+{}", dir.to_ascii_uppercase()),
            });
        } else if lower == "ctrl+alt+l" {
            conflicts.push(LinuxDeConflict {
                rule_id: rule.id.clone(),
                key: rule.key.clone(),
                command: rule.command.clone(),
                desktop_environment: "GNOME / KDE / Ubuntu".into(),
                reason: "Screen Lock intercepts Ctrl+Alt+L on most Linux desktops.".into(),
                suggested_rebind: "Ctrl+Shift+Alt+L".into(),
            });
        } else if lower == "alt+drag" || lower == "alt+click" {
            conflicts.push(LinuxDeConflict {
                rule_id: rule.id.clone(),
                key: rule.key.clone(),
                command: rule.command.clone(),
                desktop_environment: "KDE / XFCE / Window Managers".into(),
                reason: "Alt+Drag moves windows on many X11/Wayland compositors.".into(),
                suggested_rebind: "Shift+Alt+Drag".into(),
            });
        } else if lower == "ctrl+shift+u" {
            conflicts.push(LinuxDeConflict {
                rule_id: rule.id.clone(),
                key: rule.key.clone(),
                command: rule.command.clone(),
                desktop_environment: "IBus / GTK (Ubuntu & Fedora)".into(),
                reason: "IBus Unicode codepoint input grabs Ctrl+Shift+U before the editor.".into(),
                suggested_rebind: "Ctrl+Alt+U".into(),
            });
        }
    }
    conflicts
}

/// Returns preset-specific Windows/Linux `Ctrl`-based default bindings.
pub fn preset_keybindings(preset: KeymapPreset) -> Vec<KeybindingRule> {
    let mut base = vec![
        KeybindingRule {
            id: "workbench.action.showCommands".into(),
            key: "Ctrl+Shift+P".into(),
            command: "workbench.action.showCommands".into(),
            when: None,
            source: "default".into(),
        },
        KeybindingRule {
            id: "workbench.action.quickOpen".into(),
            key: "Ctrl+P".into(),
            command: "workbench.action.quickOpen".into(),
            when: None,
            source: "default".into(),
        },
        KeybindingRule {
            id: "editor.action.addSelectionToNextFindMatch".into(),
            key: "Ctrl+D".into(),
            command: "editor.action.addSelectionToNextFindMatch".into(),
            when: Some("editorTextFocus".into()),
            source: "default".into(),
        },
        KeybindingRule {
            id: "return.runActiveFile".into(),
            key: "F5".into(),
            command: "return.runActiveFile".into(),
            when: Some("workspaceTrusted".into()),
            source: "default".into(),
        },
        KeybindingRule {
            id: "workbench.action.tasks.build".into(),
            key: "Ctrl+Shift+B".into(),
            command: "workbench.action.tasks.build".into(),
            when: Some("workspaceTrusted".into()),
            source: "default".into(),
        },
        KeybindingRule {
            id: "editor.action.insertCursorBelow".into(),
            key: "Ctrl+Alt+Down".into(),
            command: "editor.action.insertCursorBelow".into(),
            when: Some("editorTextFocus".into()),
            source: "default".into(),
        },
    ];

    match preset {
        KeymapPreset::Standard => {}
        KeymapPreset::Vim => {
            base.push(KeybindingRule {
                id: "vim.deleteLine".into(),
                key: "d d".into(),
                command: "editor.action.deleteLines".into(),
                when: Some("editorTextFocus && vim.mode == 'NORMAL'".into()),
                source: "vim".into(),
            });
        }
        KeymapPreset::Emacs => {
            base.push(KeybindingRule {
                id: "emacs.killLine".into(),
                key: "Ctrl+K".into(),
                command: "editor.action.deleteLines".into(),
                when: Some("editorTextFocus && !editorReadonly".into()),
                source: "emacs".into(),
            });
        }
        KeymapPreset::Sublime => {
            base.push(KeybindingRule {
                id: "sublime.gotoAnything".into(),
                key: "Ctrl+P".into(),
                command: "workbench.action.quickOpen".into(),
                when: None,
                source: "sublime".into(),
            });
            base.push(KeybindingRule {
                id: "sublime.joinLines".into(),
                key: "Ctrl+J".into(),
                command: "editor.action.joinLines".into(),
                when: Some("editorTextFocus && !editorReadonly".into()),
                source: "sublime".into(),
            });
            base.push(KeybindingRule {
                id: "sublime.duplicateLine".into(),
                key: "Ctrl+Shift+D".into(),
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
    fn detects_linux_desktop_environment_conflicts() {
        let rules = preset_keybindings(KeymapPreset::Standard);
        let conflicts = detect_linux_de_conflicts(&rules);
        assert!(conflicts.iter().any(|c| c.key == "Ctrl+Alt+Down"));
    }

    #[test]
    fn sublime_preset_registers_join_and_duplicate_chords() {
        let rules = preset_keybindings(KeymapPreset::Sublime);
        assert!(rules.iter().any(|r| r.id == "sublime.joinLines"));
        assert!(rules.iter().any(|r| r.id == "sublime.duplicateLine"));
    }
}
