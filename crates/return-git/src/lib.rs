//! `return-git`: Local-first Git integration using the local `git` binary + `similar`
//! for Proposal A monochrome gutter diff decorations and `.gitignore` awareness.

use serde::{Deserialize, Serialize};
use similar::{ChangeTag, TextDiff};
use std::path::{Path, PathBuf};
use std::process::Command;
use thiserror::Error;

#[derive(Debug, Error)]
pub enum GitError {
    #[error("git command failed: {0}")]
    CommandFailed(String),
    #[error("io error: {0}")]
    Io(#[from] std::io::Error),
}

pub type GitResult<T> = Result<T, GitError>;

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
pub enum GutterDiffKind {
    Added,
    Modified,
    Deleted,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct GutterDiffDecoration {
    pub line_index: usize,
    pub kind: GutterDiffKind,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct GitBlameInfo {
    pub sha: String,
    pub author: String,
    pub summary: String,
}

/// Compute line-level inline gutter diff decorations comparing `head_text` to `working_text`.
pub fn compute_gutter_diff(head_text: &str, working_text: &str) -> Vec<GutterDiffDecoration> {
    if head_text == working_text {
        return Vec::new();
    }
    let diff = TextDiff::from_lines(head_text, working_text);
    let mut decorations = Vec::new();
    let mut working_line: usize = 0;

    for group in diff.grouped_ops(0) {
        for op in group {
            let mut has_delete = false;
            let mut inserts = Vec::new();
            for change in diff.iter_changes(&op) {
                match change.tag() {
                    ChangeTag::Delete => has_delete = true,
                    ChangeTag::Insert => {
                        inserts.push(change.new_index().unwrap_or(working_line));
                        working_line += 1;
                    }
                    ChangeTag::Equal => {
                        working_line = change.new_index().unwrap_or(working_line) + 1;
                    }
                }
            }
            if !inserts.is_empty() {
                let kind = if has_delete {
                    GutterDiffKind::Modified
                } else {
                    GutterDiffKind::Added
                };
                for line_idx in inserts {
                    decorations.push(GutterDiffDecoration {
                        line_index: line_idx,
                        kind,
                    });
                }
            } else if has_delete {
                decorations.push(GutterDiffDecoration {
                    line_index: working_line.saturating_sub(1),
                    kind: GutterDiffKind::Deleted,
                });
            }
        }
    }
    decorations
}

/// Lightweight `.gitignore` glob matcher for workspace path filtering.
#[derive(Debug, Clone, Default)]
pub struct GitignoreFilter {
    patterns: Vec<String>,
}

impl GitignoreFilter {
    pub fn from_content(content: &str) -> Self {
        let patterns = content
            .lines()
            .map(str::trim)
            .filter(|l| !l.is_empty() && !l.starts_with('#'))
            .map(ToOwned::to_owned)
            .collect();
        Self { patterns }
    }

    pub fn is_ignored(&self, rel_path: &str) -> bool {
        let normalized = rel_path.trim_start_matches("./");
        let mut ignored = false;
        for raw in &self.patterns {
            let (negated, pat) = if let Some(rest) = raw.strip_prefix('!') {
                (true, rest)
            } else {
                (false, raw.as_str())
            };
            let clean = pat.trim_end_matches('/');
            let matched = if let Some(ext) = clean.strip_prefix("*.") {
                normalized.ends_with(&format!(".{ext}"))
            } else if pat.ends_with('/') {
                normalized == clean || normalized.starts_with(&format!("{clean}/"))
            } else {
                normalized == clean
                    || normalized.ends_with(&format!("/{clean}"))
                    || normalized.starts_with(&format!("{clean}/"))
            };
            if matched {
                ignored = !negated;
            }
        }
        ignored
    }
}

/// Local CLI wrapper around the system `git` binary (never sends credentials to third-party APIs).
#[derive(Debug, Clone)]
pub struct LocalGitRepo {
    root: PathBuf,
}

impl LocalGitRepo {
    pub fn new(root: impl AsRef<Path>) -> Self {
        Self {
            root: root.as_ref().to_path_buf(),
        }
    }

    /// Resolves the local `git` executable (checks Git for Windows default path if not in PATH).
    pub fn resolve_git_binary() -> String {
        #[cfg(windows)]
        {
            for candidate in [
                r"C:\Program Files\Git\cmd\git.exe",
                r"C:\Program Files\Git\bin\git.exe",
            ] {
                if Path::new(candidate).is_file() {
                    return candidate.to_string();
                }
            }
        }
        "git".to_string()
    }

    fn run(&self, args: &[&str]) -> GitResult<String> {
        let mut cmd = Command::new(Self::resolve_git_binary());
        // Enable Windows long-path support per invocation so paths >260 chars never fail git status/diff.
        #[cfg(windows)]
        cmd.args(["-c", "core.longpaths=true"]);

        let out = cmd.args(args).current_dir(&self.root).output()?;
        if out.status.success() {
            Ok(String::from_utf8_lossy(&out.stdout).to_string())
        } else {
            Err(GitError::CommandFailed(
                String::from_utf8_lossy(&out.stderr).trim().to_string(),
            ))
        }
    }

    pub fn init(&self) -> GitResult<String> {
        self.run(&["init"])
    }

    pub fn status_porcelain(&self) -> GitResult<String> {
        self.run(&["status", "--porcelain=v1", "-uall"])
    }

    pub fn branches(&self) -> GitResult<Vec<String>> {
        let raw = self.run(&["branch", "--format=%(refname:short)"])?;
        Ok(raw
            .lines()
            .map(str::trim)
            .filter(|l| !l.is_empty())
            .map(ToOwned::to_owned)
            .collect())
    }

    pub fn clone_local(source: &str, dest: &Path) -> GitResult<String> {
        let out = Command::new("git")
            .args(["clone", source, &dest.to_string_lossy()])
            .output()?;
        if out.status.success() {
            Ok(String::from_utf8_lossy(&out.stdout).to_string())
        } else {
            Err(GitError::CommandFailed(
                String::from_utf8_lossy(&out.stderr).trim().to_string(),
            ))
        }
    }

    pub fn stage(&self, path: &str) -> GitResult<String> {
        self.run(&["add", "--", path])
    }

    pub fn unstage(&self, path: &str) -> GitResult<String> {
        self.run(&["reset", "HEAD", "--", path])
    }

    pub fn discard(&self, path: &str) -> GitResult<String> {
        self.run(&["checkout", "--", path])
    }

    pub fn commit(&self, message: &str, amend: bool) -> GitResult<String> {
        if amend {
            self.run(&["commit", "--amend", "-m", message])
        } else {
            self.run(&["commit", "-m", message])
        }
    }

    pub fn create_branch(&self, name: &str) -> GitResult<String> {
        self.run(&["checkout", "-b", name])
    }

    pub fn checkout_branch(&self, name: &str) -> GitResult<String> {
        self.run(&["checkout", name])
    }

    pub fn create_tag(&self, name: &str, message: Option<&str>) -> GitResult<String> {
        if let Some(msg) = message {
            self.run(&["tag", "-a", name, "-m", msg])
        } else {
            self.run(&["tag", name])
        }
    }

    pub fn stash_push(&self, message: &str) -> GitResult<String> {
        self.run(&["stash", "push", "-m", message])
    }

    pub fn stash_pop(&self) -> GitResult<String> {
        self.run(&["stash", "pop"])
    }

    pub fn merge(&self, branch: &str) -> GitResult<String> {
        self.run(&["merge", branch])
    }

    pub fn rebase(&self, onto: &str) -> GitResult<String> {
        self.run(&["rebase", onto])
    }

    pub fn cherry_pick(&self, sha: &str) -> GitResult<String> {
        self.run(&["cherry-pick", sha])
    }

    pub fn fetch(&self) -> GitResult<String> {
        self.run(&["fetch", "--all"])
    }

    pub fn pull(&self) -> GitResult<String> {
        self.run(&["pull"])
    }

    pub fn push(&self) -> GitResult<String> {
        self.run(&["push"])
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn gutter_diff_marks_added_and_modified_lines() {
        let head = "line1\nline2\nline3\n";
        let working = "line1\nline2_changed\nline3\nline4_added\n";
        let decos = compute_gutter_diff(head, working);
        assert!(decos.iter().any(|d| d.line_index == 1 && d.kind == GutterDiffKind::Modified));
        assert!(decos.iter().any(|d| d.line_index == 3 && d.kind == GutterDiffKind::Added));
    }

    #[test]
    fn gitignore_filter_respects_globs_dirs_and_negation() {
        let filter = GitignoreFilter::from_content("target/\n*.log\n!important.log\nnode_modules/\n");
        assert!(filter.is_ignored("target/debug/return"));
        assert!(filter.is_ignored("logs/error.log"));
        assert!(!filter.is_ignored("important.log"));
        assert!(!filter.is_ignored("src/main.rs"));
    }
}
