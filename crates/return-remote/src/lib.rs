//! `return-remote`: Remote SSH workspaces and Windows WSL integration for `return`.
//!
//! Provides `~/.ssh/config` host parsing, `ssh://` URI construction, Windows `wsl.exe`
//! distribution discovery parsing, and bidirectional Windows <-> WSL path translation.

use serde::{Deserialize, Serialize};
use thiserror::Error;

#[derive(Debug, Error)]
pub enum RemoteError {
    #[error("Invalid remote URI: {0}")]
    InvalidUri(String),
    #[error("Invalid SSH config: {0}")]
    InvalidSshConfig(String),
    #[error("WSL path conversion failed: {0}")]
    WslPath(String),
}

pub type RemoteResult<T> = Result<T, RemoteError>;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SshHostEntry {
    pub alias: String,
    pub hostname: String,
    pub user: Option<String>,
    pub port: u16,
    pub identity_file: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct WslDistroInfo {
    pub name: String,
    pub state: String,
    pub version: u8,
    pub is_default: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "kebab-case")]
pub enum RemoteTarget {
    Local,
    Ssh {
        alias: String,
        host: String,
        user: String,
        port: u16,
        remote_path: String,
    },
    Wsl {
        distro: String,
        linux_path: String,
    },
}

/// Parses OpenSSH `~/.ssh/config` host blocks into typed `SshHostEntry` records.
pub fn parse_ssh_config(raw: &str) -> Vec<SshHostEntry> {
    let mut entries = Vec::new();
    let mut current: Option<SshHostEntry> = None;

    for raw_line in raw.lines() {
        let line = raw_line.split('#').next().unwrap_or("").trim();
        if line.is_empty() {
            continue;
        }
        let mut parts = line.split_whitespace();
        let Some(key) = parts.next() else { continue };
        let val = parts.collect::<Vec<_>>().join(" ");
        if val.is_empty() {
            continue;
        }

        match key.to_ascii_lowercase().as_str() {
            "host" => {
                if let Some(prev) = current.take() {
                    entries.push(prev);
                }
                if !val.contains('*') {
                    current = Some(SshHostEntry {
                        alias: val.clone(),
                        hostname: val,
                        user: None,
                        port: 22,
                        identity_file: None,
                    });
                }
            }
            "hostname" => {
                if let Some(cur) = current.as_mut() {
                    cur.hostname = val;
                }
            }
            "user" => {
                if let Some(cur) = current.as_mut() {
                    cur.user = Some(val);
                }
            }
            "port" => {
                if let (Some(cur), Ok(port)) = (current.as_mut(), val.parse::<u16>()) {
                    cur.port = port;
                }
            }
            "identityfile" => {
                if let Some(cur) = current.as_mut() {
                    cur.identity_file = Some(val);
                }
            }
            _ => {}
        }
    }
    if let Some(last) = current {
        entries.push(last);
    }
    entries
}

/// Parses `wsl.exe --list --verbose` stdout lines into structured WSL distributions.
pub fn parse_wsl_list_verbose(raw: &str) -> Vec<WslDistroInfo> {
    let mut out = Vec::new();
    for line in raw.lines() {
        let trimmed = line.replace('\0', "").trim().to_string();
        if trimmed.is_empty() || trimmed.to_ascii_uppercase().starts_with("NAME") {
            continue;
        }
        let is_default = trimmed.starts_with('*');
        let cleaned = trimmed.trim_start_matches('*').trim();
        let cols: Vec<&str> = cleaned.split_whitespace().collect();
        if cols.len() >= 3 {
            let version = cols[2].parse::<u8>().unwrap_or(2);
            out.push(WslDistroInfo {
                name: cols[0].to_string(),
                state: cols[1].to_string(),
                version,
                is_default,
            });
        }
    }
    out
}

/// Translates a Windows drive path (`C:\Users\dev\repo`) into a WSL mount path (`/mnt/c/Users/dev/repo`).
pub fn windows_path_to_wsl(win_path: &str) -> RemoteResult<String> {
    let bytes = win_path.as_bytes();
    if bytes.len() >= 2 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':' {
        let drive = (bytes[0] as char).to_ascii_lowercase();
        let rest = win_path[2..].replace('\\', "/");
        let suffix = rest.trim_start_matches('/');
        return Ok(if suffix.is_empty() {
            format!("/mnt/{drive}")
        } else {
            format!("/mnt/{drive}/{suffix}")
        });
    }
    Err(RemoteError::WslPath(format!(
        "Expected Windows drive path, got `{win_path}`"
    )))
}

/// Translates a WSL `/mnt/<drive>/...` path back into a Windows path.
pub fn wsl_path_to_windows(wsl_path: &str) -> RemoteResult<String> {
    let Some(rest) = wsl_path.strip_prefix("/mnt/") else {
        return Err(RemoteError::WslPath(format!(
            "Path does not start with /mnt/: `{wsl_path}`"
        )));
    };
    let mut chars = rest.chars();
    let Some(drive) = chars.next() else {
        return Err(RemoteError::WslPath("Missing drive letter".into()));
    };
    let tail = chars.as_str().trim_start_matches('/').replace('/', "\\");
    Ok(if tail.is_empty() {
        format!("{}:\\", drive.to_ascii_uppercase())
    } else {
        format!("{}:\\{}", drive.to_ascii_uppercase(), tail)
    })
}

/// Deep WSL UNC path (`\\wsl.localhost\<distro>\home\...` or `\\wsl$\<distro>\home\...`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct WslUncPath {
    pub distro: String,
    pub linux_path: String,
}

/// Parses a Windows WSL UNC path (`\\wsl.localhost\Ubuntu-24.04\home\dev\app` or
/// `\\wsl$\Ubuntu-24.04\home\dev\app`) into `(distro, linux_path)`.
pub fn parse_wsl_unc_path(raw: &str) -> RemoteResult<WslUncPath> {
    let trimmed = raw.trim().replace('/', "\\");
    let rest = trimmed
        .strip_prefix(r"\\wsl.localhost\")
        .or_else(|| trimmed.strip_prefix(r"\\wsl$\"))
        .ok_or_else(|| {
            RemoteError::WslPath(format!("Not a WSL UNC path (`\\\\wsl.localhost\\...`): {raw}"))
        })?;
    let mut parts = rest.splitn(2, '\\');
    let distro = parts
        .next()
        .filter(|s| !s.is_empty())
        .ok_or_else(|| RemoteError::WslPath("Missing WSL distro name in UNC path".into()))?
        .to_string();
    let tail = parts.next().unwrap_or("").replace('\\', "/");
    let linux_path = if tail.is_empty() {
        "/".to_string()
    } else {
        format!("/{}", tail.trim_start_matches('/'))
    };
    Ok(WslUncPath { distro, linux_path })
}

/// Formats `(distro, linux_path)` as a canonical Windows 11/10 WSL UNC path.
pub fn format_wsl_unc_path(distro: &str, linux_path: &str) -> String {
    let clean = linux_path.trim_start_matches('/').replace('/', "\\");
    if clean.is_empty() {
        format!(r"\\wsl.localhost\{distro}")
    } else {
        format!(r"\\wsl.localhost\{distro}\{clean}")
    }
}

/// Builds `wsl.exe` arguments to execute a command inside a specific WSL distribution & directory.
pub fn build_wsl_exec_args(distro: &str, linux_cwd: &str, argv: &[String]) -> Vec<String> {
    let mut out = vec![
        "-d".to_string(),
        distro.to_string(),
        "--cd".to_string(),
        linux_cwd.to_string(),
        "--".to_string(),
    ];
    out.extend(argv.iter().cloned());
    out
}

/// Formats a normalized workspace URI for a RemoteTarget.
pub fn format_remote_uri(target: &RemoteTarget) -> String {
    match target {
        RemoteTarget::Local => "file:///workspace".to_string(),
        RemoteTarget::Ssh {
            user,
            host,
            port,
            remote_path,
            ..
        } => {
            let p = if *port == 22 {
                String::new()
            } else {
                format!(":{port}")
            };
            format!("ssh://{user}@{host}{p}{remote_path}")
        }
        RemoteTarget::Wsl { distro, linux_path } => {
            format!("wsl://{distro}{linux_path}")
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_openssh_config_blocks() {
        let cfg = r#"
Host prod-box
  HostName 10.0.1.42
  User deploy
  Port 2222
  IdentityFile ~/.ssh/id_ed25519

Host *
  ServerAliveInterval 60
"#;
        let hosts = parse_ssh_config(cfg);
        assert_eq!(hosts.len(), 1);
        assert_eq!(hosts[0].alias, "prod-box");
        assert_eq!(hosts[0].hostname, "10.0.1.42");
        assert_eq!(hosts[0].user.as_deref(), Some("deploy"));
        assert_eq!(hosts[0].port, 2222);
    }

    #[test]
    fn parses_wsl_list_and_converts_paths() {
        let out = "  NAME            STATE           VERSION\n* Ubuntu-24.04    Running         2\n  Debian          Stopped         2\n";
        let distros = parse_wsl_list_verbose(out);
        assert_eq!(distros.len(), 2);
        assert!(distros[0].is_default);
        assert_eq!(distros[0].name, "Ubuntu-24.04");

        let wsl = windows_path_to_wsl(r"C:\Users\dev\return").unwrap();
        assert_eq!(wsl, "/mnt/c/Users/dev/return");
        let win = wsl_path_to_windows(&wsl).unwrap();
        assert_eq!(win, r"C:\Users\dev\return");

        let unc = parse_wsl_unc_path(r"\\wsl.localhost\Ubuntu-24.04\home\dev\proj").unwrap();
        assert_eq!(unc.distro, "Ubuntu-24.04");
        assert_eq!(unc.linux_path, "/home/dev/proj");
        assert_eq!(
            format_wsl_unc_path(&unc.distro, &unc.linux_path),
            r"\\wsl.localhost\Ubuntu-24.04\home\dev\proj"
        );
        let exec = build_wsl_exec_args("Ubuntu-24.04", "/home/dev/proj", &["python3".into(), "main.py".into()]);
        assert_eq!(exec, vec!["-d", "Ubuntu-24.04", "--cd", "/home/dev/proj", "--", "python3", "main.py"]);
    }
}
