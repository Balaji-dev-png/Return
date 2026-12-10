//! `return-terminal`: Real PTY host via `portable-pty` with multi-profile support,
//! environment variable injection, shell integration command decorations, and clickable path links.

use portable_pty::{native_pty_system, CommandBuilder, MasterPty, PtySize};
use regex::Regex;
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::io::Write;
use thiserror::Error;

#[derive(Debug, Error)]
pub enum TerminalError {
    #[error("failed to spawn PTY: {0}")]
    SpawnFailed(String),
    #[error("io error: {0}")]
    Io(#[from] std::io::Error),
}

pub type TerminalResult<T> = Result<T, TerminalError>;

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
pub enum ShellProfileKind {
    Bash,
    Zsh,
    Fish,
    PowerShell,
    Cmd,
}

impl ShellProfileKind {
    pub fn binary_name(self) -> &'static str {
        match self {
            Self::Bash => "bash",
            Self::Zsh => "zsh",
            Self::Fish => "fish",
            Self::PowerShell => "pwsh",
            Self::Cmd => "cmd.exe",
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct CommandDecoration {
    pub command: String,
    pub exit_code: i32,
    pub duration_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct TerminalLink {
    pub raw: String,
    pub file_path: String,
    pub line: Option<usize>,
    pub col: Option<usize>,
}

/// Extract clickable `path/file.rs:42` or `path/file.ts:12:4` references from terminal output.
pub fn extract_clickable_links(line: &str) -> Vec<TerminalLink> {
    let re = Regex::new(r"([A-Za-z0-9_./\\-]+\.[A-Za-z0-9]+):(\d+)(?::(\d+))?").unwrap();
    re.captures_iter(line)
        .map(|cap| TerminalLink {
            raw: cap[0].to_string(),
            file_path: cap[1].to_string(),
            line: cap.get(2).and_then(|m| m.as_str().parse::<usize>().ok()),
            col: cap.get(3).and_then(|m| m.as_str().parse::<usize>().ok()),
        })
        .collect()
}

/// Find matching line indices inside terminal scrollback buffer.
pub fn find_in_terminal_lines(lines: &[String], query: &str, case_sensitive: bool) -> Vec<usize> {
    if query.is_empty() {
        return Vec::new();
    }
    let needle = if case_sensitive {
        query.to_string()
    } else {
        query.to_lowercase()
    };
    lines
        .iter()
        .enumerate()
        .filter_map(|(idx, line)| {
            let hay = if case_sensitive {
                line.clone()
            } else {
                line.to_lowercase()
            };
            hay.contains(&needle).then_some(idx)
        })
        .collect()
}

/// Real PTY session handle for the Tauri desktop host.
pub struct PtySession {
    master: Box<dyn MasterPty + Send>,
    writer: Box<dyn Write + Send>,
    pub profile: ShellProfileKind,
}

impl PtySession {
    pub fn spawn(
        profile: ShellProfileKind,
        cwd: &str,
        env_vars: &BTreeMap<String, String>,
        rows: u16,
        cols: u16,
    ) -> TerminalResult<Self> {
        let pty_system = native_pty_system();
        let pair = pty_system
            .openpty(PtySize {
                rows,
                cols,
                pixel_width: 0,
                pixel_height: 0,
            })
            .map_err(|e| TerminalError::SpawnFailed(e.to_string()))?;

        let mut cmd = CommandBuilder::new(profile.binary_name());
        cmd.cwd(cwd);
        for (k, v) in env_vars {
            cmd.env(k, v);
        }
        cmd.env("TERM", "xterm-256color");
        cmd.env("RETURN_SHELL_INTEGRATION", "1");

        let _child = pair
            .slave
            .spawn_command(cmd)
            .map_err(|e| TerminalError::SpawnFailed(e.to_string()))?;

        let writer = pair
            .master
            .take_writer()
            .map_err(|e| TerminalError::SpawnFailed(e.to_string()))?;

        Ok(Self {
            master: pair.master,
            writer,
            profile,
        })
    }

    pub fn write_input(&mut self, data: &str) -> TerminalResult<()> {
        self.writer.write_all(data.as_bytes())?;
        self.writer.flush()?;
        Ok(())
    }

    pub fn resize(&self, rows: u16, cols: u16) -> TerminalResult<()> {
        self.master
            .resize(PtySize {
                rows,
                cols,
                pixel_width: 0,
                pixel_height: 0,
            })
            .map_err(|e| TerminalError::SpawnFailed(e.to_string()))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn extracts_clickable_file_line_col_links() {
        let links = extract_clickable_links("error[E0425] at src/main.rs:42:9 and lib/util.ts:10");
        assert_eq!(links.len(), 2);
        assert_eq!(links[0].file_path, "src/main.rs");
        assert_eq!(links[0].line, Some(42));
        assert_eq!(links[0].col, Some(9));
        assert_eq!(links[1].file_path, "lib/util.ts");
        assert_eq!(links[1].line, Some(10));
    }

    #[test]
    fn finds_terminal_lines_case_insensitively() {
        let lines = vec![
            "Compiling return-core".to_string(),
            "test result: ok. 14 passed".to_string(),
        ];
        assert_eq!(find_in_terminal_lines(&lines, "PASSED", false), vec![1]);
        assert_eq!(find_in_terminal_lines(&lines, "PASSED", true), Vec::<usize>::new());
    }
}
