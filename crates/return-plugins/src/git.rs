use crate::{PluginError, PluginResult};
use serde::{Deserialize, Serialize};
use similar::{ChangeTag, TextDiff};
use std::path::Path;
use std::process::Command;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct GitFileStatus {
    pub path: String,
    pub index_status: String,
    pub worktree_status: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct GitStatusSummary {
    pub branch: String,
    pub head_short_sha: Option<String>,
    pub files: Vec<GitFileStatus>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum DiffLineKind {
    Equal,
    Added,
    Removed,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct DiffLine {
    pub kind: DiffLineKind,
    pub old_line: Option<usize>,
    pub new_line: Option<usize>,
    pub text: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct BlameLine {
    pub line: usize,
    pub sha: String,
    pub author: String,
    pub summary: String,
}

/// Pure-Rust `gitoxide` (`gix`) read inspection for HEAD branch and repository discovery,
/// paired with local `git` CLI for write operations (staging, commits, GPG signing, hooks).
pub fn inspect_repo_status(repo_root: &Path) -> PluginResult<GitStatusSummary> {
    let repo = gix::discover(repo_root).map_err(|e| PluginError::Git(e.to_string()))?;
    let branch = repo
        .head_name()
        .ok()
        .flatten()
        .map(|n| n.shorten().to_string())
        .unwrap_or_else(|| "HEAD".to_string());
    let head_short_sha = repo
        .head_id()
        .ok()
        .map(|id| id.to_hex_with_len(7).to_string());

    // Fast porcelain status query via local git binary for full worktree parity
    let output = Command::new("git")
        .args(["status", "--porcelain=v1"])
        .current_dir(repo_root)
        .output()?;

    let mut files = Vec::new();
    if output.status.success() {
        let stdout = String::from_utf8_lossy(&output.stdout);
        for line in stdout.lines() {
            if line.len() < 4 {
                continue;
            }
            let index_status = line[0..1].trim().to_string();
            let worktree_status = line[1..2].trim().to_string();
            let path = line[3..].trim().to_string();
            files.push(GitFileStatus {
                path,
                index_status,
                worktree_status,
            });
        }
    }

    Ok(GitStatusSummary {
        branch,
        head_short_sha,
        files,
    })
}

/// Computes structured monochrome line diffs purely in Rust via `similar`.
pub fn compute_text_diff(old_text: &str, new_text: &str) -> Vec<DiffLine> {
    let diff = TextDiff::from_lines(old_text, new_text);
    let mut lines = Vec::new();
    let mut old_num = 1usize;
    let mut new_num = 1usize;

    for change in diff.iter_all_changes() {
        let text = change.value().trim_end_matches(&['\r', '\n'][..]).to_string();
        match change.tag() {
            ChangeTag::Equal => {
                lines.push(DiffLine {
                    kind: DiffLineKind::Equal,
                    old_line: Some(old_num),
                    new_line: Some(new_num),
                    text,
                });
                old_num += 1;
                new_num += 1;
            }
            ChangeTag::Delete => {
                lines.push(DiffLine {
                    kind: DiffLineKind::Removed,
                    old_line: Some(old_num),
                    new_line: None,
                    text,
                });
                old_num += 1;
            }
            ChangeTag::Insert => {
                lines.push(DiffLine {
                    kind: DiffLineKind::Added,
                    old_line: None,
                    new_line: Some(new_num),
                    text,
                });
                new_num += 1;
            }
        }
    }

    lines
}

/// Local `git blame --line-porcelain` reader for inline monochrome blame annotations.
pub fn git_blame_file(repo_root: &Path, relative_path: &str) -> PluginResult<Vec<BlameLine>> {
    let output = Command::new("git")
        .args(["blame", "--line-porcelain", "--", relative_path])
        .current_dir(repo_root)
        .output()?;

    if !output.status.success() {
        return Err(PluginError::Git(
            String::from_utf8_lossy(&output.stderr).trim().to_string(),
        ));
    }

    let stdout = String::from_utf8_lossy(&output.stdout);
    let mut result = Vec::new();
    let mut cur_sha = String::new();
    let mut cur_author = String::new();
    let mut cur_summary = String::new();
    let mut line_idx = 0usize;

    for line in stdout.lines() {
        if line.len() >= 40 && line.chars().take(40).all(|c| c.is_ascii_hexdigit()) {
            cur_sha = line[..7].to_string();
        } else if let Some(rest) = line.strip_prefix("author ") {
            cur_author = rest.to_string();
        } else if let Some(rest) = line.strip_prefix("summary ") {
            cur_summary = rest.to_string();
        } else if line.starts_with('\t') {
            result.push(BlameLine {
                line: line_idx,
                sha: cur_sha.clone(),
                author: cur_author.clone(),
                summary: cur_summary.clone(),
            });
            line_idx += 1;
        }
    }

    Ok(result)
}

/// Hybrid write path: delegates staging and commits to local `git` CLI so user
/// SSH keys, GPG signing, hooks, and credential helpers work out of the box.
pub fn git_stage_and_commit(
    repo_root: &Path,
    paths: &[String],
    message: &str,
) -> PluginResult<String> {
    if !paths.is_empty() {
        let mut add = Command::new("git");
        add.arg("add").arg("--").args(paths).current_dir(repo_root);
        let status = add.output()?;
        if !status.success() {
            return Err(PluginError::Git(
                String::from_utf8_lossy(&status.stderr).trim().to_string(),
            ));
        }
    }

    let commit = Command::new("git")
        .args(["commit", "-m", message])
        .current_dir(repo_root)
        .output()?;

    if !commit.status.success() {
        return Err(PluginError::Git(
            String::from_utf8_lossy(&commit.stderr).trim().to_string(),
        ));
    }
    Ok(String::from_utf8_lossy(&commit.stdout).trim().to_string())
}
