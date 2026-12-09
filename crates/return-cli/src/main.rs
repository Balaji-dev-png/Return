use clap::Parser;
use std::path::PathBuf;
use std::process::{Command, ExitCode};

/// CLI launcher for the `return` code editor.
///
/// Examples:
///   return .
///   return src/main.rs:42:10
#[derive(Debug, Parser)]
#[command(name = "return", version, about = "Minimal monochrome code editor in Rust")]
struct Cli {
    /// Local file or directory path (optionally suffixed with `:line` or `:line:col`)
    #[arg(default_value = ".")]
    target: String,

    /// Wait for the editor process to exit before returning to the shell
    #[arg(short, long)]
    wait: bool,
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

    let mut cmd = Command::new(&binary);
    cmd.arg(&cli.target);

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
