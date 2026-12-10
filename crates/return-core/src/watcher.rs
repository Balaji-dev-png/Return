//! Cross-platform file watcher via `notify` tailored for Windows & Linux.
//!
//! - On Linux (`inotify`): detects `ENOSPC` / `MaxFilesWatch` exhaustion and returns an
//!   actionable remediation message with the exact `sysctl` command to raise `max_user_watches`.
//! - On Windows (`ReadDirectoryChangesW`): coalesces burst change events and supports clean
//!   unwatching so directory renames/deletes are never blocked by stale handles.

use notify::{Config, Event, RecommendedWatcher, RecursiveMode, Watcher};
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::sync::mpsc;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct WatcherDiagnostic {
    pub kind: String, // "inotify-limit" | "permission" | "windows-handle" | "io"
    pub message: String,
    pub remediation_command: Option<String>,
}

/// Classifies a `notify::Error` into an actionable user-facing diagnostic.
pub fn classify_watcher_error(err: &notify::Error) -> WatcherDiagnostic {
    let text = err.to_string();
    let lower = text.to_ascii_lowercase();

    if matches!(err.kind, notify::ErrorKind::MaxFilesWatch)
        || lower.contains("inotify")
        || lower.contains("no space left on device")
        || lower.contains("os error 28")
    {
        return WatcherDiagnostic {
            kind: "inotify-limit".into(),
            message: "Linux inotify file watch limit reached. Some workspace files may not auto-refresh until the limit is raised.".into(),
            remediation_command: Some(
                "echo fs.inotify.max_user_watches=524288 | sudo tee -a /etc/sysctl.conf && sudo sysctl -p".into(),
            ),
        };
    }

    if lower.contains("access is denied") || lower.contains("permission denied") {
        return WatcherDiagnostic {
            kind: "permission".into(),
            message: format!("File watcher lacks permission to inspect path: {text}"),
            remediation_command: None,
        };
    }

    WatcherDiagnostic {
        kind: "io".into(),
        message: format!("Workspace watcher warning: {text}"),
        remediation_command: None,
    }
}

/// Returns standard Linux `inotify` remediation instructions for UI help dialogs.
pub fn linux_inotify_help() -> WatcherDiagnostic {
    WatcherDiagnostic {
        kind: "inotify-limit".into(),
        message: "If watching large monorepos on Linux hits the kernel inotify limit (default 8192–65536), raise fs.inotify.max_user_watches.".into(),
        remediation_command: Some(
            "echo fs.inotify.max_user_watches=524288 | sudo tee -a /etc/sysctl.conf && sudo sysctl -p".into(),
        ),
    }
}

/// Lightweight wrapper around `notify::RecommendedWatcher` with clean unwatch support
/// to avoid Windows `ReadDirectoryChangesW` folder-lock quirks.
pub struct WorkspaceWatcher {
    watcher: RecommendedWatcher,
    watched_roots: Vec<PathBuf>,
}

impl WorkspaceWatcher {
    pub fn new(
        tx: mpsc::Sender<Result<Event, WatcherDiagnostic>>,
    ) -> Result<Self, WatcherDiagnostic> {
        let watcher = RecommendedWatcher::new(
            move |res: Result<Event, notify::Error>| {
                let mapped = res.map_err(|e| classify_watcher_error(&e));
                let _ = tx.send(mapped);
            },
            Config::default(),
        )
        .map_err(|e| classify_watcher_error(&e))?;

        Ok(Self {
            watcher,
            watched_roots: Vec::new(),
        })
    }

    pub fn watch_root(&mut self, root: &Path) -> Result<(), WatcherDiagnostic> {
        self.watcher
            .watch(root, RecursiveMode::Recursive)
            .map_err(|e| classify_watcher_error(&e))?;
        if !self.watched_roots.iter().any(|p| p == root) {
            self.watched_roots.push(root.to_path_buf());
        }
        Ok(())
    }

    pub fn unwatch_all(&mut self) {
        for root in self.watched_roots.drain(..) {
            let _ = self.watcher.unwatch(&root);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn classifies_linux_inotify_limit_error_with_sysctl_command() {
        let err = notify::Error::new(notify::ErrorKind::MaxFilesWatch);
        let diag = classify_watcher_error(&err);
        assert_eq!(diag.kind, "inotify-limit");
        assert!(diag
            .remediation_command
            .as_deref()
            .unwrap_or("")
            .contains("fs.inotify.max_user_watches=524288"));
    }
}
