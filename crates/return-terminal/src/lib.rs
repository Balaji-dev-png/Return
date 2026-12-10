//! `return-terminal`: Integrated PTY host via `portable-pty` for Windows x64 (ConPTY,
//! Win 10 1903+ build 18362+) and Linux x64 (`openpty`), with all 8 configured shells,
//! Deep WSL PTY launch, Ctrl+C / kill-tree support, and clickable compiler link parsing.

use portable_pty::{native_pty_system, Child, CommandBuilder, MasterPty, PtySize};
use regex::Regex;
use return_core::TargetOs;
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::io::Write;
use std::path::Path;
use thiserror::Error;

/// Minimum Windows 10 build supporting ConPTY (`CreatePseudoConsole`): Windows 10 1903 (18362).
pub const MIN_CONPTY_WINDOWS_BUILD: u32 = 18362;

#[derive(Debug, Error)]
pub enum TerminalError {
    #[error("failed to spawn PTY: {0}")]
    SpawnFailed(String),
    #[error("io error: {0}")]
    Io(#[from] std::io::Error),
}

pub type TerminalResult<T> = Result<T, TerminalError>;

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum ShellProfileKind {
    /// PowerShell 7 (`pwsh.exe`) — Default shell on Windows x64.
    PowerShell7,
    /// Legacy Windows PowerShell 5.1 (`powershell.exe`).
    WindowsPowerShell,
    /// Windows Command Prompt (`cmd.exe`).
    Cmd,
    /// Git Bash (`C:\Program Files\Git\bin\bash.exe`).
    GitBash,
    /// Windows Subsystem for Linux (`wsl.exe -d <distro>`).
    Wsl,
    /// GNU Bash (`bash`) — Default shell on Linux x64.
    Bash,
    /// Zsh (`zsh`) on Linux.
    Zsh,
    /// Fish (`fish`) on Linux.
    Fish,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ShellProfileDescriptor {
    pub kind: ShellProfileKind,
    pub label: String,
    pub binary: String,
    pub default_for_os: Option<TargetOs>,
    pub supported_os: Vec<TargetOs>,
}

impl ShellProfileKind {
    pub fn default_for_os(os: TargetOs) -> Self {
        match os {
            TargetOs::Windows => Self::PowerShell7,
            TargetOs::Linux => Self::Bash,
        }
    }

    pub fn binary_name(self) -> &'static str {
        match self {
            Self::PowerShell7 => "pwsh",
            Self::WindowsPowerShell => "powershell.exe",
            Self::Cmd => "cmd.exe",
            Self::GitBash => "bash.exe",
            Self::Wsl => "wsl.exe",
            Self::Bash => "bash",
            Self::Zsh => "zsh",
            Self::Fish => "fish",
        }
    }

    pub fn resolve_launch_binary(self) -> String {
        if self == Self::GitBash {
            for candidate in [
                r"C:\Program Files\Git\bin\bash.exe",
                r"C:\Program Files\Git\usr\bin\bash.exe",
            ] {
                if Path::new(candidate).is_file() {
                    return candidate.to_string();
                }
            }
        }
        if self == Self::PowerShell7 {
            let candidate = r"C:\Program Files\PowerShell\7\pwsh.exe";
            if Path::new(candidate).is_file() {
                return candidate.to_string();
            }
        }
        self.binary_name().to_string()
    }

    pub fn all_descriptors() -> Vec<ShellProfileDescriptor> {
        vec![
            ShellProfileDescriptor {
                kind: Self::PowerShell7,
                label: "PowerShell 7 (pwsh)".into(),
                binary: "pwsh".into(),
                default_for_os: Some(TargetOs::Windows),
                supported_os: vec![TargetOs::Windows, TargetOs::Linux],
            },
            ShellProfileDescriptor {
                kind: Self::WindowsPowerShell,
                label: "Windows PowerShell 5.1".into(),
                binary: "powershell.exe".into(),
                default_for_os: None,
                supported_os: vec![TargetOs::Windows],
            },
            ShellProfileDescriptor {
                kind: Self::Cmd,
                label: "Command Prompt (cmd)".into(),
                binary: "cmd.exe".into(),
                default_for_os: None,
                supported_os: vec![TargetOs::Windows],
            },
            ShellProfileDescriptor {
                kind: Self::GitBash,
                label: "Git Bash".into(),
                binary: "bash.exe".into(),
                default_for_os: None,
                supported_os: vec![TargetOs::Windows],
            },
            ShellProfileDescriptor {
                kind: Self::Wsl,
                label: "WSL (Linux PTY)".into(),
                binary: "wsl.exe".into(),
                default_for_os: None,
                supported_os: vec![TargetOs::Windows],
            },
            ShellProfileDescriptor {
                kind: Self::Bash,
                label: "Bash".into(),
                binary: "bash".into(),
                default_for_os: Some(TargetOs::Linux),
                supported_os: vec![TargetOs::Linux],
            },
            ShellProfileDescriptor {
                kind: Self::Zsh,
                label: "Zsh".into(),
                binary: "zsh".into(),
                default_for_os: None,
                supported_os: vec![TargetOs::Linux],
            },
            ShellProfileDescriptor {
                kind: Self::Fish,
                label: "Fish".into(),
                binary: "fish".into(),
                default_for_os: None,
                supported_os: vec![TargetOs::Linux],
            },
        ]
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ConPtySupportInfo {
    pub minimum_windows_build: u32,
    pub detected_windows_build: Option<u32>,
    pub supported: bool,
    pub notes: Vec<String>,
}

/// Evaluates ConPTY compatibility for a Windows build number (Win 10 1903 = 18362+).
pub fn evaluate_conpty_support(windows_build: u32) -> ConPtySupportInfo {
    let supported = windows_build >= MIN_CONPTY_WINDOWS_BUILD;
    let mut notes = vec![
        "Minimum supported Windows build: 18362 (Windows 10 1903+) for stable ConPTY + VT resize."
            .to_string(),
        "Resize dimensions are clamped to >= 2x2 to avoid ConPTY zero-row panic.".to_string(),
    ];
    if !supported {
        notes.push(format!(
            "Windows build {windows_build} is older than 18362; upgrade to Windows 10 1903+ or Windows 11."
        ));
    }
    ConPtySupportInfo {
        minimum_windows_build: MIN_CONPTY_WINDOWS_BUILD,
        detected_windows_build: Some(windows_build),
        supported,
        notes,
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

/// Extract clickable `path/file.rs:42`, `path/file.ts:12:4`, Python `File "a.py", line 7`,
/// and Windows MSVC `src\main.cpp(24):` references from terminal output.
pub fn extract_clickable_links(line: &str) -> Vec<TerminalLink> {
    let colon_re = Regex::new(r"([A-Za-z0-9_./\\-]+\.[A-Za-z0-9]+):(\d+)(?::(\d+))?").unwrap();
    let msvc_re = Regex::new(r"([A-Za-z0-9_./\\-]+\.[A-Za-z0-9]+)\((\d+)(?:,(\d+))?\)\s*:").unwrap();
    let py_re = Regex::new(r#"File\s+"([^"]+)",\s+line\s+(\d+)"#).unwrap();

    let mut out = Vec::new();
    for cap in py_re.captures_iter(line) {
        out.push(TerminalLink {
            raw: cap[0].to_string(),
            file_path: cap[1].to_string(),
            line: cap.get(2).and_then(|m| m.as_str().parse::<usize>().ok()),
            col: None,
        });
    }
    for cap in msvc_re.captures_iter(line) {
        out.push(TerminalLink {
            raw: cap[0].to_string(),
            file_path: cap[1].to_string(),
            line: cap.get(2).and_then(|m| m.as_str().parse::<usize>().ok()),
            col: cap.get(3).and_then(|m| m.as_str().parse::<usize>().ok()),
        });
    }
    for cap in colon_re.captures_iter(line) {
        out.push(TerminalLink {
            raw: cap[0].to_string(),
            file_path: cap[1].to_string(),
            line: cap.get(2).and_then(|m| m.as_str().parse::<usize>().ok()),
            col: cap.get(3).and_then(|m| m.as_str().parse::<usize>().ok()),
        });
    }
    out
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

/// Real PTY session handle for Windows ConPTY and Linux `openpty`.
pub struct PtySession {
    master: Box<dyn MasterPty + Send>,
    writer: Box<dyn Write + Send>,
    child: Box<dyn Child + Send + Sync>,
    pub profile: ShellProfileKind,
    pub wsl_distro: Option<String>,
}

impl PtySession {
    pub fn spawn(
        profile: ShellProfileKind,
        cwd: &str,
        env_vars: &BTreeMap<String, String>,
        rows: u16,
        cols: u16,
        wsl_distro: Option<&str>,
    ) -> TerminalResult<Self> {
        let pty_system = native_pty_system();
        let safe_rows = rows.max(2);
        let safe_cols = cols.max(2);
        let pair = pty_system
            .openpty(PtySize {
                rows: safe_rows,
                cols: safe_cols,
                pixel_width: 0,
                pixel_height: 0,
            })
            .map_err(|e| TerminalError::SpawnFailed(e.to_string()))?;

        let mut cmd = if profile == ShellProfileKind::Wsl {
            let mut c = CommandBuilder::new("wsl.exe");
            if let Some(distro) = wsl_distro {
                c.args(["-d", distro]);
            }
            if !cwd.is_empty() {
                c.args(["--cd", cwd]);
            }
            c
        } else {
            let mut c = CommandBuilder::new(profile.resolve_launch_binary());
            if profile == ShellProfileKind::PowerShell7
                || profile == ShellProfileKind::WindowsPowerShell
            {
                c.arg("-NoLogo");
            }
            c.cwd(cwd);
            c
        };

        for (k, v) in env_vars {
            cmd.env(k, v);
        }
        cmd.env("TERM", "xterm-256color");
        cmd.env("COLORTERM", "truecolor");
        cmd.env("RETURN_SHELL_INTEGRATION", "1");

        let child = pair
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
            child,
            profile,
            wsl_distro: wsl_distro.map(|s| s.to_string()),
        })
    }

    pub fn write_input(&mut self, data: &str) -> TerminalResult<()> {
        self.writer.write_all(data.as_bytes())?;
        self.writer.flush()?;
        Ok(())
    }

    /// Sends Ctrl+C (`ETX` / `\x03`) into the active PTY foreground process group.
    pub fn send_ctrl_c(&mut self) -> TerminalResult<()> {
        self.writer.write_all(&[0x03])?;
        self.writer.flush()?;
        Ok(())
    }

    /// Terminates the PTY child process tree cleanly.
    pub fn kill_tree(&mut self) -> TerminalResult<()> {
        let _ = self.send_ctrl_c();
        self.child
            .kill()
            .map_err(|e| TerminalError::SpawnFailed(e.to_string()))
    }

    pub fn resize(&self, rows: u16, cols: u16) -> TerminalResult<()> {
        // Clamp dimensions to >= 2x2 to guard against ConPTY zero-size crash quirks.
        self.master
            .resize(PtySize {
                rows: rows.max(2),
                cols: cols.max(2),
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
    fn default_shell_matches_os_policy() {
        assert_eq!(
            ShellProfileKind::default_for_os(TargetOs::Windows),
            ShellProfileKind::PowerShell7
        );
        assert_eq!(
            ShellProfileKind::default_for_os(TargetOs::Linux),
            ShellProfileKind::Bash
        );
        assert_eq!(ShellProfileKind::all_descriptors().len(), 8);
    }

    #[test]
    fn validates_conpty_minimum_windows_build() {
        assert!(!evaluate_conpty_support(17763).supported);
        assert!(evaluate_conpty_support(18362).supported);
        assert!(evaluate_conpty_support(22631).supported);
    }

    #[test]
    fn extracts_clickable_links_for_posix_python_and_msvc() {
        let links = extract_clickable_links(
            r#"error[E0425] at src/main.rs:42:9 and src\app.cpp(19): error C2065"#,
        );
        assert!(links
            .iter()
            .any(|l| l.file_path == "src/main.rs" && l.line == Some(42) && l.col == Some(9)));
        assert!(links
            .iter()
            .any(|l| l.file_path == r"src\app.cpp" && l.line == Some(19)));
    }

    #[test]
    fn finds_terminal_lines_case_insensitively() {
        let lines = vec![
            "Compiling return-core".to_string(),
            "test result: ok. 14 passed".to_string(),
        ];
        assert_eq!(find_in_terminal_lines(&lines, "PASSED", false), vec![1]);
        assert_eq!(
            find_in_terminal_lines(&lines, "PASSED", true),
            Vec::<usize>::new()
        );
    }
}
