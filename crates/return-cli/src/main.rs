use clap::Parser;
use std::path::PathBuf;
use std::process::{Command, ExitCode};

/// VS Code-compatible CLI launcher for the `return` code editor.
///
/// Examples:
///   return .
///   return src/main.rs:42:10
///   return --goto src/lib.rs:120:4
///   return --diff a.rs b.rs
///   return --wait --profile minimal Cargo.toml
#[derive(Debug, Clone, PartialEq, Eq, Parser)]
#[command(name = "return", version, about = "Minimal monochrome code editor in Rust")]
pub struct Cli {
    /// Local file or directory paths (optionally suffixed with `:line` or `:line:col`)
    pub targets: Vec<String>,

    /// Open a file at the path on the specified line and column (`file:line[:col]`)
    #[arg(short = 'g', long = "goto")]
    pub goto: Option<String>,

    /// Compare two local files side-by-side in Proposal A monochrome diff view
    #[arg(short = 'd', long = "diff", num_args = 2, value_names = ["LEFT", "RIGHT"])]
    pub diff: Option<Vec<String>>,

    /// Wait for the editor process to close before returning to the shell
    #[arg(short = 'w', long = "wait")]
    pub wait: bool,

    /// Force opening a new window
    #[arg(short = 'n', long = "new-window")]
    pub new_window: bool,

    /// Reuse an existing window (via single-instance IPC)
    #[arg(short = 'r', long = "reuse-window")]
    pub reuse_window: bool,

    /// Open using a named local workspace profile
    #[arg(long = "profile")]
    pub profile: Option<String>,

    /// Install a local `.wasm` / `.vsix` extension or Open VSX ID (opt-in)
    #[arg(long = "install-extension")]
    pub install_extension: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ParsedGotoTarget {
    pub path: String,
    pub line: Option<usize>,
    pub col: Option<usize>,
}

/// Parses `path/to/file.rs:42:10` into path, 1-based line, and optional 1-based column.
pub fn parse_goto_target(raw: &str) -> ParsedGotoTarget {
    let mut parts: Vec<&str> = raw.rsplitn(3, ':').collect();
    parts.reverse();
    match parts.as_slice() {
        [path, line_str, col_str]
            if line_str.chars().all(|c| c.is_ascii_digit())
                && col_str.chars().all(|c| c.is_ascii_digit()) =>
        {
            ParsedGotoTarget {
                path: (*path).to_string(),
                line: line_str.parse().ok(),
                col: col_str.parse().ok(),
            }
        }
        [path, line_str] if line_str.chars().all(|c| c.is_ascii_digit()) => ParsedGotoTarget {
            path: (*path).to_string(),
            line: line_str.parse().ok(),
            col: None,
        },
        _ => ParsedGotoTarget {
            path: raw.to_string(),
            line: None,
            col: None,
        },
    }
}

/// Converts parsed CLI flags into normalized arguments forwarded to `return-ui`.
pub fn build_forward_args(cli: &Cli) -> Vec<String> {
    let mut args = Vec::new();
    if let Some(profile) = &cli.profile {
        args.push("--profile".to_string());
        args.push(profile.clone());
    }
    if cli.new_window {
        args.push("--new-window".to_string());
    }
    if cli.reuse_window {
        args.push("--reuse-window".to_string());
    }
    if let Some(ext) = &cli.install_extension {
        args.push("--install-extension".to_string());
        args.push(ext.clone());
    }
    if let Some(pair) = &cli.diff {
        if pair.len() == 2 {
            args.push("--diff".to_string());
            args.push(pair[0].clone());
            args.push(pair[1].clone());
        }
    }
    if let Some(goto) = &cli.goto {
        let parsed = parse_goto_target(goto);
        args.push("--goto".to_string());
        match (parsed.line, parsed.col) {
            (Some(l), Some(c)) => args.push(format!("{}:{}:{}", parsed.path, l, c)),
            (Some(l), None) => args.push(format!("{}:{}", parsed.path, l)),
            _ => args.push(parsed.path),
        }
    }
    if cli.targets.is_empty() && cli.diff.is_none() && cli.goto.is_none() && cli.install_extension.is_none() {
        args.push(".".to_string());
    } else {
        for t in &cli.targets {
            args.push(t.clone());
        }
    }
    args
}

fn resolve_desktop_binary() -> PathBuf {
    let exe_name = if cfg!(windows) {
        "return-ui.exe"
    } else {
        "return-ui"
    };
    if let Ok(current) = std::env::current_exe() {
        if let Some(dir) = current.parent() {
            let sibling = dir.join(exe_name);
            if sibling.exists() {
                return sibling;
            }
        }
    }
    PathBuf::from(exe_name)
}

fn main() -> ExitCode {
    let cli = Cli::parse();
    let binary = resolve_desktop_binary();
    let forward = build_forward_args(&cli);

    let mut cmd = Command::new(&binary);
    cmd.args(&forward);

    if cli.wait {
        match cmd.status() {
            Ok(status) if status.success() => ExitCode::SUCCESS,
            Ok(_) => ExitCode::FAILURE,
            Err(err) => {
                eprintln!(
                    "return-cli: failed to launch `{}`: {err}",
                    binary.display()
                );
                ExitCode::FAILURE
            }
        }
    } else {
        match cmd.spawn() {
            Ok(_) => ExitCode::SUCCESS,
            Err(err) => {
                eprintln!(
                    "return-cli: failed to spawn `{}`: {err}",
                    binary.display()
                );
                ExitCode::FAILURE
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_file_line_and_column_targets() {
        assert_eq!(
            parse_goto_target("src/main.rs:42:10"),
            ParsedGotoTarget {
                path: "src/main.rs".into(),
                line: Some(42),
                col: Some(10),
            }
        );
        assert_eq!(
            parse_goto_target("README.md:9"),
            ParsedGotoTarget {
                path: "README.md".into(),
                line: Some(9),
                col: None,
            }
        );
    }

    #[test]
    fn parses_diff_goto_wait_and_profile_flags() {
        let cli = Cli::try_parse_from([
            "return",
            "--diff",
            "old.rs",
            "new.rs",
            "--wait",
            "--profile",
            "monolith",
        ])
        .unwrap();
        assert!(cli.wait);
        let args = build_forward_args(&cli);
        assert_eq!(
            args,
            vec!["--profile", "monolith", "--diff", "old.rs", "new.rs"]
        );
    }
}
