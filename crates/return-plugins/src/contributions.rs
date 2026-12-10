//! VS Code Contribution Points, Activation Events, Opt-in Open VSX Registry Policy,
//! and local `.wasm` / `.vsix` sideload validation for `return-plugins`.

use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

use crate::{PluginCapabilities, PluginError, PluginResult};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ContributedCommand {
    pub command: String,
    pub title: String,
    #[serde(default)]
    pub category: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ContributedMenuItem {
    pub command: String,
    #[serde(default)]
    pub when: Option<String>,
    #[serde(default)]
    pub group: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ContributedKeybinding {
    pub command: String,
    pub key: String,
    #[serde(default)]
    pub mac: Option<String>,
    #[serde(default)]
    pub when: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ContributedTheme {
    pub id: String,
    pub label: String,
    pub ui_theme: String,
    pub path: String,
    #[serde(default = "default_true")]
    pub monochrome: bool,
}

fn default_true() -> bool {
    true
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ContributedLanguage {
    pub id: String,
    #[serde(default)]
    pub extensions: Vec<String>,
    #[serde(default)]
    pub aliases: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ContributedSnippet {
    pub language: String,
    pub path: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ContributedView {
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub when: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ContributedSettingProperty {
    pub key: String,
    pub description: String,
    pub default_value: String,
}

/// Complete VS Code-compatible extension contribution points.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExtensionContributions {
    #[serde(default)]
    pub commands: Vec<ContributedCommand>,
    #[serde(default)]
    pub menus: BTreeMap<String, Vec<ContributedMenuItem>>,
    #[serde(default)]
    pub keybindings: Vec<ContributedKeybinding>,
    #[serde(default)]
    pub themes: Vec<ContributedTheme>,
    #[serde(default)]
    pub languages: Vec<ContributedLanguage>,
    #[serde(default)]
    pub snippets: Vec<ContributedSnippet>,
    #[serde(default)]
    pub views: BTreeMap<String, Vec<ContributedView>>,
    #[serde(default)]
    pub settings: Vec<ContributedSettingProperty>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum ExtensionRuntimeKind {
    WasmSandbox,
    NodeBridge,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExtensionPackageManifest {
    pub id: String,
    pub name: String,
    pub publisher: String,
    pub version: String,
    pub description: String,
    pub runtime: ExtensionRuntimeKind,
    #[serde(default)]
    pub activation_events: Vec<String>,
    #[serde(default)]
    pub contributes: ExtensionContributions,
    #[serde(default)]
    pub capabilities: PluginCapabilities,
}

/// Evaluates whether an extension should activate given an event trigger.
pub fn should_activate(
    activation_events: &[String],
    trigger_language: Option<&str>,
    trigger_command: Option<&str>,
    workspace_files: &[String],
    startup_finished: bool,
) -> bool {
    for ev in activation_events {
        if ev == "*" {
            return true;
        }
        if startup_finished && ev == "onStartupFinished" {
            return true;
        }
        if let (Some(lang), Some(expected)) = (trigger_language, ev.strip_prefix("onLanguage:")) {
            if lang.eq_ignore_ascii_case(expected) {
                return true;
            }
        }
        if let (Some(cmd), Some(expected)) = (trigger_command, ev.strip_prefix("onCommand:")) {
            if cmd == expected {
                return true;
            }
        }
        if let Some(marker) = ev.strip_prefix("workspaceContains:") {
            let clean = marker.trim_start_matches("**/");
            if workspace_files
                .iter()
                .any(|f| f == clean || f.ends_with(&format!("/{clean}")))
            {
                return true;
            }
        }
    }
    false
}

/// Policy guard enforcing Eclipse Open VSX (never Microsoft Marketplace) & explicit opt-in.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct OpenVsxPolicy {
    pub opted_in: bool,
    pub registry_base_url: String,
}

impl Default for OpenVsxPolicy {
    fn default() -> Self {
        Self {
            opted_in: false,
            registry_base_url: "https://open-vsx.org/api".to_string(),
        }
    }
}

impl OpenVsxPolicy {
    pub fn build_search_url(&self, query: &str) -> PluginResult<String> {
        if !self.opted_in {
            return Err(PluginError::CapabilityDenied(
                "Open VSX registry access is opt-in and currently disabled (100% local mode)"
                    .to_string(),
            ));
        }
        let lower = self.registry_base_url.to_lowercase();
        if lower.contains("visualstudio.com") || lower.contains("microsoft.com") {
            return Err(PluginError::CapabilityDenied(
                "Microsoft Marketplace endpoints are excluded by licensing policy; use Open VSX"
                    .to_string(),
            ));
        }
        let encoded: String = query
            .chars()
            .map(|c| if c.is_ascii_alphanumeric() || c == '-' || c == '_' { c } else { '+' })
            .collect();
        Ok(format!(
            "{}/-/search?query={}&size=20",
            self.registry_base_url.trim_end_matches('/'),
            encoded
        ))
    }
}

/// Validates a sideloaded local manifest (`.wasm` or `.vsix` package.json) against local security rules.
pub fn validate_sideload_manifest(manifest: &ExtensionPackageManifest) -> PluginResult<()> {
    if manifest.id.trim().is_empty() || manifest.name.trim().is_empty() {
        return Err(PluginError::Wasm("Extension manifest requires non-empty id and name".into()));
    }
    if manifest.capabilities.allow_network {
        return Err(PluginError::CapabilityDenied(format!(
            "Extension `{}` requested `allow_network`, which is denied by local sandbox policy",
            manifest.id
        )));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn activation_events_match_language_command_and_workspace_files() {
        let events = vec![
            "onLanguage:rust".to_string(),
            "onCommand:return.format".to_string(),
            "workspaceContains:Cargo.toml".to_string(),
        ];
        assert!(should_activate(&events, Some("rust"), None, &[], false));
        assert!(should_activate(&events, None, Some("return.format"), &[], false));
        assert!(should_activate(
            &events,
            None,
            None,
            &["Cargo.toml".to_string()],
            false
        ));
        assert!(!should_activate(&events, Some("python"), None, &[], false));
    }

    #[test]
    fn open_vsx_requires_opt_in_and_blocks_microsoft_marketplace() {
        let mut policy = OpenVsxPolicy::default();
        assert!(policy.build_search_url("rust").is_err());

        policy.opted_in = true;
        let url = policy.build_search_url("rust analyzer").unwrap();
        assert!(url.starts_with("https://open-vsx.org/api/-/search?query=rust+analyzer"));

        policy.registry_base_url = "https://marketplace.visualstudio.com/api".to_string();
        assert!(policy.build_search_url("rust").is_err());
    }

    #[test]
    fn sideload_rejects_network_capability() {
        let manifest = ExtensionPackageManifest {
            id: "local.test".into(),
            name: "Local Test".into(),
            publisher: "local".into(),
            version: "0.1.0".into(),
            description: "Test".into(),
            runtime: ExtensionRuntimeKind::WasmSandbox,
            activation_events: vec!["onStartupFinished".into()],
            contributes: ExtensionContributions::default(),
            capabilities: PluginCapabilities {
                allow_network: true,
                ..Default::default()
            },
        };
        assert!(validate_sideload_manifest(&manifest).is_err());
    }
}
