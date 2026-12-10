use crate::error::{CoreError, CoreResult};
use crate::platform::DefaultEolPolicy;
use ec4rs::property::{IndentSize, IndentStyle, TrimTrailingWs};
use jsonc_parser::ParseOptions;
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::path::Path;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ThemeMode {
    Dark,
    Light,
    System,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct EditorSettings {
    pub theme: ThemeMode,
    pub high_contrast: bool,
    pub font_size: u16,
    pub line_height: u16,
    pub tab_size: usize,
    pub insert_spaces: bool,
    pub word_wrap: bool,
    pub minimap: bool,
    pub sticky_scroll: bool,
    pub auto_close_brackets: bool,
    pub auto_indent: bool,
    pub auto_save_ms: u64,
    pub format_on_save: bool,
    pub default_eol: DefaultEolPolicy,
    pub locale: String,
    /// Strictly false — return collects zero telemetry and stores all data locally.
    pub telemetry: bool,
    pub keybindings: BTreeMap<String, String>,
}

impl Default for EditorSettings {
    fn default() -> Self {
        let mut keybindings = BTreeMap::new();
        keybindings.insert("command_palette".into(), "Ctrl+Shift+P".into());
        keybindings.insert("quick_open".into(), "Ctrl+P".into());
        keybindings.insert("toggle_explorer".into(), "Ctrl+B".into());
        keybindings.insert("find".into(), "Ctrl+F".into());
        keybindings.insert("search_workspace".into(), "Ctrl+Shift+F".into());
        keybindings.insert("save".into(), "Ctrl+S".into());
        keybindings.insert("undo".into(), "Ctrl+Z".into());
        keybindings.insert("redo".into(), "Ctrl+Shift+Z".into());
        keybindings.insert("toggle_comment".into(), "Ctrl+/".into());
        keybindings.insert("open_settings".into(), "Ctrl+,".into());
        keybindings.insert("local_history".into(), "Ctrl+H".into());

        Self {
            theme: ThemeMode::Dark,
            high_contrast: false,
            font_size: 14,
            line_height: 22,
            tab_size: 4,
            insert_spaces: true,
            word_wrap: false,
            minimap: true,
            sticky_scroll: true,
            auto_close_brackets: true,
            auto_indent: true,
            auto_save_ms: 1500,
            format_on_save: false,
            default_eol: DefaultEolPolicy::Auto,
            locale: "en".to_string(),
            telemetry: false,
            keybindings,
        }
    }
}

/// Parses JSON / JSONC (comments + trailing commas) strictly locally.
pub fn parse_settings_jsonc(raw: &str) -> CoreResult<EditorSettings> {
    let opts = ParseOptions {
        allow_comments: true,
        allow_trailing_commas: true,
        allow_loose_object_property_names: false,
    };
    let value = jsonc_parser::parse_to_serde_value(raw, &opts)
        .map_err(|e| CoreError::Jsonc(e.to_string()))?
        .unwrap_or_else(|| serde_json::json!({}));

    let mut settings: EditorSettings = serde_json::from_value(value)?;
    // Enforce zero-telemetry invariant.
    settings.telemetry = false;
    Ok(settings)
}

/// Resolves per-file `.editorconfig` overrides from local parent directories.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ResolvedFileConfig {
    pub tab_size: usize,
    pub insert_spaces: bool,
    pub trim_trailing_whitespace: bool,
}

pub fn resolve_editorconfig(file_path: &Path, base: &EditorSettings) -> ResolvedFileConfig {
    let mut resolved = ResolvedFileConfig {
        tab_size: base.tab_size,
        insert_spaces: base.insert_spaces,
        trim_trailing_whitespace: true,
    };

    if let Ok(props) = ec4rs::properties_of(file_path) {
        if let Ok(IndentStyle::Tabs) = props.get::<IndentStyle>() {
            resolved.insert_spaces = false;
        } else if let Ok(IndentStyle::Spaces) = props.get::<IndentStyle>() {
            resolved.insert_spaces = true;
        }
        if let Ok(IndentSize::Value(n)) = props.get::<IndentSize>() {
            resolved.tab_size = n;
        }
        if let Ok(TrimTrailingWs(flag)) = props.get::<TrimTrailingWs>() {
            resolved.trim_trailing_whitespace = flag;
        }
    }

    resolved
}
