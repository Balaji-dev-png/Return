//! Local-only VS Code workbench state engine:
//! multi-root workspaces, workspace trust (restricted mode), profiles,
//! recent workspaces, and multi-group editor layouts with pinned/preview tabs.

use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct WorkspaceFolder {
    pub id: String,
    pub name: String,
    pub path: PathBuf,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct MultiRootWorkspace {
    pub name: String,
    pub folders: Vec<WorkspaceFolder>,
    pub trusted: bool,
}

impl MultiRootWorkspace {
    pub fn new(name: impl Into<String>, root_path: PathBuf) -> Self {
        let folder_name = root_path
            .file_name()
            .and_then(|s| s.to_str())
            .unwrap_or("workspace")
            .to_string();
        Self {
            name: name.into(),
            folders: vec![WorkspaceFolder {
                id: "root-0".to_string(),
                name: folder_name,
                path: root_path,
            }],
            trusted: false,
        }
    }

    pub fn add_folder(&mut self, name: impl Into<String>, path: PathBuf) -> bool {
        if self.folders.iter().any(|f| f.path == path) {
            return false;
        }
        let id = format!("root-{}", self.folders.len());
        self.folders.push(WorkspaceFolder {
            id,
            name: name.into(),
            path,
        });
        true
    }

    pub fn remove_folder(&mut self, id: &str) -> bool {
        if self.folders.len() <= 1 {
            return false;
        }
        let before = self.folders.len();
        self.folders.retain(|f| f.id != id);
        self.folders.len() < before
    }
}

/// Capabilities gated by Workspace Trust (Restricted Mode).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RestrictedAction {
    RunTasks,
    LaunchDebugger,
    ExecuteWasmPlugin,
    SpawnLanguageServer,
    EditBuffers,
    ReadFiles,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct WorkspaceTrustStore {
    pub trusted_paths: HashSet<PathBuf>,
}

impl WorkspaceTrustStore {
    pub fn is_trusted(&self, path: &Path) -> bool {
        self.trusted_paths
            .iter()
            .any(|trusted| path == trusted || path.starts_with(trusted))
    }

    pub fn grant_trust(&mut self, path: PathBuf) {
        self.trusted_paths.insert(path);
    }

    pub fn revoke_trust(&mut self, path: &Path) {
        self.trusted_paths.remove(path);
    }

    pub fn allows(&self, workspace_path: &Path, action: RestrictedAction) -> bool {
        match action {
            RestrictedAction::EditBuffers | RestrictedAction::ReadFiles => true,
            RestrictedAction::RunTasks
            | RestrictedAction::LaunchDebugger
            | RestrictedAction::ExecuteWasmPlugin
            | RestrictedAction::SpawnLanguageServer => self.is_trusted(workspace_path),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct WorkbenchProfile {
    pub id: String,
    pub name: String,
    pub keymap_mode: String,
    pub font_size: u16,
    pub monolith_mode: bool,
    pub centered_layout: bool,
    pub enabled_plugins: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct EditorTabEntry {
    pub id: String,
    pub pinned: bool,
    pub preview: bool,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
pub enum EditorGridLayout {
    Single,
    SplitRight,
    SplitDown,
    Grid2x2,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct EditorGroupState {
    pub id: String,
    pub tabs: Vec<EditorTabEntry>,
    pub active_tab_id: Option<String>,
}

impl EditorGroupState {
    pub fn new(id: impl Into<String>) -> Self {
        Self {
            id: id.into(),
            tabs: Vec::new(),
            active_tab_id: None,
        }
    }

    /// Opens a tab using VS Code preview semantics:
    /// - Single-click (`preview = true`) replaces any existing unpinned preview tab.
    /// - Double-click / edit (`preview = false`) promotes an existing preview tab to permanent.
    pub fn open_tab(&mut self, tab_id: impl Into<String>, preview: bool) {
        let tab_id = tab_id.into();
        if let Some(existing) = self.tabs.iter_mut().find(|t| t.id == tab_id) {
            if !preview {
                existing.preview = false;
            }
            self.active_tab_id = Some(tab_id);
            return;
        }

        if preview {
            if let Some(idx) = self.tabs.iter().position(|t| t.preview && !t.pinned) {
                self.tabs[idx] = EditorTabEntry {
                    id: tab_id.clone(),
                    pinned: false,
                    preview: true,
                };
                self.active_tab_id = Some(tab_id);
                return;
            }
        }

        self.tabs.push(EditorTabEntry {
            id: tab_id.clone(),
            pinned: false,
            preview,
        });
        self.active_tab_id = Some(tab_id);
    }

    pub fn toggle_pin(&mut self, tab_id: &str) {
        if let Some(pos) = self.tabs.iter().position(|t| t.id == tab_id) {
            let mut entry = self.tabs.remove(pos);
            entry.pinned = !entry.pinned;
            if entry.pinned {
                entry.preview = false;
                let insert_at = self.tabs.iter().take_while(|t| t.pinned).count();
                self.tabs.insert(insert_at, entry);
            } else {
                let insert_at = self.tabs.iter().take_while(|t| t.pinned).count();
                self.tabs.insert(insert_at, entry);
            }
        }
    }

    pub fn close_tab(&mut self, tab_id: &str) -> bool {
        let Some(pos) = self.tabs.iter().position(|t| t.id == tab_id) else {
            return false;
        };
        if self.tabs[pos].pinned {
            return false;
        }
        self.tabs.remove(pos);
        if self.active_tab_id.as_deref() == Some(tab_id) {
            self.active_tab_id = if self.tabs.is_empty() {
                None
            } else {
                let next_idx = pos.min(self.tabs.len() - 1);
                Some(self.tabs[next_idx].id.clone())
            };
        }
        true
    }
}

pub fn move_tab_between_groups(
    source: &mut EditorGroupState,
    target: &mut EditorGroupState,
    tab_id: &str,
) -> bool {
    let Some(pos) = source.tabs.iter().position(|t| t.id == tab_id) else {
        return false;
    };
    let mut entry = source.tabs.remove(pos);
    entry.preview = false;
    if source.active_tab_id.as_deref() == Some(tab_id) {
        source.active_tab_id = source.tabs.last().map(|t| t.id.clone());
    }
    if !target.tabs.iter().any(|t| t.id == entry.id) {
        target.tabs.push(entry.clone());
    }
    target.active_tab_id = Some(entry.id);
    true
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn workspace_trust_restricts_execution_until_granted() {
        let mut store = WorkspaceTrustStore::default();
        let root = PathBuf::from("/local/project");
        let sub = PathBuf::from("/local/project/crates/app");

        assert!(store.allows(&root, RestrictedAction::EditBuffers));
        assert!(!store.allows(&root, RestrictedAction::RunTasks));
        assert!(!store.allows(&sub, RestrictedAction::LaunchDebugger));

        store.grant_trust(root.clone());
        assert!(store.allows(&root, RestrictedAction::RunTasks));
        assert!(store.allows(&sub, RestrictedAction::ExecuteWasmPlugin));

        store.revoke_trust(&root);
        assert!(!store.allows(&sub, RestrictedAction::SpawnLanguageServer));
    }

    #[test]
    fn preview_and_pinned_tabs_match_vscode_semantics() {
        let mut g1 = EditorGroupState::new("group-1");
        g1.open_tab("a.rs", true);
        g1.open_tab("b.rs", true);
        // Second preview replaces first preview
        assert_eq!(g1.tabs.len(), 1);
        assert_eq!(g1.tabs[0].id, "b.rs");
        assert!(g1.tabs[0].preview);

        // Promoting b.rs keeps it permanent
        g1.open_tab("b.rs", false);
        assert!(!g1.tabs[0].preview);

        g1.open_tab("c.rs", false);
        g1.toggle_pin("c.rs");
        // Pinned tab moves to front and refuses normal close
        assert_eq!(g1.tabs[0].id, "c.rs");
        assert!(g1.tabs[0].pinned);
        assert!(!g1.close_tab("c.rs"));

        let mut g2 = EditorGroupState::new("group-2");
        assert!(move_tab_between_groups(&mut g1, &mut g2, "b.rs"));
        assert_eq!(g2.active_tab_id.as_deref(), Some("b.rs"));
    }

    #[test]
    fn multi_root_workspace_prevents_duplicates_and_last_folder_removal() {
        let mut ws = MultiRootWorkspace::new("return", PathBuf::from("/work/return"));
        assert!(!ws.add_folder("dup", PathBuf::from("/work/return")));
        assert!(ws.add_folder("docs", PathBuf::from("/work/docs")));
        assert_eq!(ws.folders.len(), 2);
        assert!(ws.remove_folder("root-1"));
        assert!(!ws.remove_folder("root-0"));
    }
}
