//! Toolchain discovery, Windows App Execution Alias rejection, MSVC `vcvarsall`
//! detection, version-manager shims, and Linux `/etc/os-release` remediation hints.

use return_core::TargetOs;
use serde::{Deserialize, Serialize};
use std::env;
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum LinuxDistroFamily {
    UbuntuDebian,
    FedoraRhel,
    Arch,
    OpenSuse,
    Unknown,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct LinuxDistroInfo {
    pub id: String,
    pub pretty_name: String,
    pub version_id: Option<String>,
    pub family: LinuxDistroFamily,
}

/// Parses `/etc/os-release` content into a typed `LinuxDistroInfo`.
pub fn parse_os_release(raw: &str) -> LinuxDistroInfo {
    let mut id = String::new();
    let mut id_like = String::new();
    let mut pretty_name = String::new();
    let mut version_id = None;

    for line in raw.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() || trimmed.starts_with('#') {
            continue;
        }
        let Some((k, v)) = trimmed.split_once('=') else {
            continue;
        };
        let clean = v.trim().trim_matches('"').trim_matches('\'').to_string();
        match k.trim() {
            "ID" => id = clean.to_ascii_lowercase(),
            "ID_LIKE" => id_like = clean.to_ascii_lowercase(),
            "PRETTY_NAME" => pretty_name = clean,
            "VERSION_ID" => version_id = Some(clean),
            _ => {}
        }
    }

    let combined = format!("{id} {id_like}");
    let family = if combined.contains("ubuntu") || combined.contains("debian") {
        LinuxDistroFamily::UbuntuDebian
    } else if combined.contains("fedora") || combined.contains("rhel") || combined.contains("centos") {
        LinuxDistroFamily::FedoraRhel
    } else if combined.contains("arch") || combined.contains("manjaro") || combined.contains("endeavouros") {
        LinuxDistroFamily::Arch
    } else if combined.contains("suse") {
        LinuxDistroFamily::OpenSuse
    } else {
        LinuxDistroFamily::Unknown
    };

    if pretty_name.is_empty() {
        pretty_name = if id.is_empty() {
            "Linux".to_string()
        } else {
            id.clone()
        };
    }

    LinuxDistroInfo {
        id,
        pretty_name,
        version_id,
        family,
    }
}

/// Reads `/etc/os-release` on Linux; returns `None` on Windows or when unreadable.
pub fn detect_host_linux_distro() -> Option<LinuxDistroInfo> {
    #[cfg(target_os = "linux")]
    {
        std::fs::read_to_string("/etc/os-release")
            .ok()
            .map(|raw| parse_os_release(&raw))
    }
    #[cfg(not(target_os = "linux"))]
    {
        None
    }
}

/// Formats an exact copyable system-package install command for the user's Linux distro.
/// `return` NEVER triggers silent `sudo` or UAC prompts — it displays the exact command.
pub fn format_linux_system_install_command(
    family: LinuxDistroFamily,
    apt_pkg: &str,
    dnf_pkg: &str,
    pacman_pkg: &str,
) -> Option<String> {
    match family {
        LinuxDistroFamily::UbuntuDebian if !apt_pkg.is_empty() => {
            Some(format!("sudo apt update && sudo apt install -y {apt_pkg}"))
        }
        LinuxDistroFamily::FedoraRhel if !dnf_pkg.is_empty() => {
            Some(format!("sudo dnf install -y {dnf_pkg}"))
        }
        LinuxDistroFamily::Arch if !pacman_pkg.is_empty() => {
            Some(format!("sudo pacman -S --needed {pacman_pkg}"))
        }
        LinuxDistroFamily::OpenSuse if !dnf_pkg.is_empty() => {
            Some(format!("sudo zypper install -y {dnf_pkg}"))
        }
        _ => None,
    }
}

/// Detects Microsoft Store "App Execution Aliases" on Windows — e.g.
/// `%LOCALAPPDATA%\Microsoft\WindowsApps\python.exe` — which are 0-byte reparse
/// stubs that launch the Microsoft Store instead of a real Python interpreter.
pub fn is_windows_app_execution_alias(path: &Path) -> bool {
    let lower = path.to_string_lossy().to_ascii_lowercase().replace('/', "\\");
    if !lower.contains("\\microsoft\\windowsapps\\") {
        return false;
    }
    let file_name = path
        .file_name()
        .and_then(|n| n.to_str())
        .map(|s| s.to_ascii_lowercase())
        .unwrap_or_default();

    let is_known_stub = matches!(
        file_name.as_str(),
        "python.exe" | "python3.exe" | "python3.11.exe" | "python3.12.exe" | "python3.13.exe"
    );
    if is_known_stub {
        return true;
    }

    // Fallback: any 0-byte executable inside WindowsApps is an App Execution Alias reparse point.
    std::fs::metadata(path).map(|m| m.len() == 0).unwrap_or(true)
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct DetectedToolchain {
    pub binary_name: String,
    pub resolved_path: Option<String>,
    pub source: String,
    pub available: bool,
    pub rejected_windows_store_alias: bool,
    pub msvc_vcvarsall: Option<String>,
}

/// Returns candidate version-manager bin directories for the target OS
/// (`rustup`, `pyenv-win`, `nvm-windows`, `fnm`, `sdkman`, `asdf`, `mise`).
pub fn version_manager_search_dirs(target_os: TargetOs) -> Vec<(String, PathBuf)> {
    let mut dirs = Vec::new();
    let Some(home) = dirs::home_dir() else {
        return dirs;
    };

    match target_os {
        TargetOs::Windows => {
            dirs.push(("rustup".into(), home.join(".cargo").join("bin")));
            dirs.push(("mise".into(), home.join("AppData").join("Local").join("mise").join("shims")));
            dirs.push(("pyenv-win".into(), home.join(".pyenv").join("pyenv-win").join("shims")));
            dirs.push(("fnm".into(), home.join("AppData").join("Roaming").join("fnm")));
            if let Ok(nvm_sym) = env::var("NVM_SYMLINK") {
                dirs.push(("nvm-windows".into(), PathBuf::from(nvm_sym)));
            }
            dirs.push(("llvm-win".into(), PathBuf::from(r"C:\Program Files\LLVM\bin")));
            dirs.push(("git-bash".into(), PathBuf::from(r"C:\Program Files\Git\bin")));
            dirs.push(("pwsh7".into(), PathBuf::from(r"C:\Program Files\PowerShell\7")));
        }
        TargetOs::Linux => {
            dirs.push(("rustup".into(), home.join(".cargo").join("bin")));
            dirs.push(("mise".into(), home.join(".local").join("share").join("mise").join("shims")));
            dirs.push(("asdf".into(), home.join(".asdf").join("shims")));
            dirs.push(("sdkman".into(), home.join(".sdkman").join("candidates").join("java").join("current").join("bin")));
            dirs.push(("fnm".into(), home.join(".local").join("share").join("fnm")));
            dirs.push(("pyenv".into(), home.join(".pyenv").join("shims")));
            dirs.push(("go-bin".into(), PathBuf::from("/usr/local/go/bin")));
        }
    }
    dirs
}

/// Discovers Visual Studio Build Tools `vcvarsall.bat` on Windows x64 so MSVC `cl.exe`
/// can be initialized cleanly without requiring a Developer Command Prompt.
pub fn discover_msvc_vcvarsall() -> Option<PathBuf> {
    let editions = ["BuildTools", "Community", "Professional", "Enterprise"];
    let years = ["2022", "2019"];
    let roots = [
        PathBuf::from(r"C:\Program Files\Microsoft Visual Studio"),
        PathBuf::from(r"C:\Program Files (x86)\Microsoft Visual Studio"),
    ];

    for root in &roots {
        for year in &years {
            for edition in &editions {
                let candidate = root
                    .join(year)
                    .join(edition)
                    .join("VC")
                    .join("Auxiliary")
                    .join("Build")
                    .join("vcvarsall.bat");
                if candidate.is_file() {
                    return Some(candidate);
                }
            }
        }
    }
    None
}

/// Searches `PATH` and known version-manager directories for `binary`,
/// filtering out Windows App Execution Aliases.
pub fn resolve_toolchain_binary(binary: &str, target_os: TargetOs) -> DetectedToolchain {
    let mut rejected_alias = false;
    let exts: &[&str] = match target_os {
        TargetOs::Windows => {
            if binary.contains('.') {
                &[""]
            } else {
                &[".exe", ".cmd", ".bat", ""]
            }
        }
        TargetOs::Linux => &[""],
    };

    // 1. Check PATH entries in order
    if let Some(path_os) = env::var_os("PATH") {
        for dir in env::split_paths(&path_os) {
            for ext in exts {
                let candidate = dir.join(format!("{binary}{ext}"));
                if candidate.is_file() {
                    if target_os == TargetOs::Windows && is_windows_app_execution_alias(&candidate) {
                        rejected_alias = true;
                        continue;
                    }
                    return DetectedToolchain {
                        binary_name: binary.to_string(),
                        resolved_path: Some(candidate.to_string_lossy().to_string()),
                        source: "PATH".to_string(),
                        available: true,
                        rejected_windows_store_alias: rejected_alias,
                        msvc_vcvarsall: None,
                    };
                }
            }
        }
    }

    // 2. Check JAVA_HOME for javac/java
    if matches!(binary, "javac" | "java") {
        if let Ok(java_home) = env::var("JAVA_HOME") {
            for ext in exts {
                let candidate = PathBuf::from(&java_home).join("bin").join(format!("{binary}{ext}"));
                if candidate.is_file() {
                    return DetectedToolchain {
                        binary_name: binary.to_string(),
                        resolved_path: Some(candidate.to_string_lossy().to_string()),
                        source: "JAVA_HOME".to_string(),
                        available: true,
                        rejected_windows_store_alias: rejected_alias,
                        msvc_vcvarsall: None,
                    };
                }
            }
        }
    }

    // 3. Check version-manager shims & standard install directories
    for (source, dir) in version_manager_search_dirs(target_os) {
        for ext in exts {
            let candidate = dir.join(format!("{binary}{ext}"));
            if candidate.is_file() {
                if target_os == TargetOs::Windows && is_windows_app_execution_alias(&candidate) {
                    rejected_alias = true;
                    continue;
                }
                return DetectedToolchain {
                    binary_name: binary.to_string(),
                    resolved_path: Some(candidate.to_string_lossy().to_string()),
                    source,
                    available: true,
                    rejected_windows_store_alias: rejected_alias,
                    msvc_vcvarsall: None,
                };
            }
        }
    }

    // 4. Windows MSVC `cl` fallback via Visual Studio Build Tools `vcvarsall.bat`
    if target_os == TargetOs::Windows && (binary == "cl" || binary == "cl.exe") {
        if let Some(vcvars) = discover_msvc_vcvarsall() {
            return DetectedToolchain {
                binary_name: binary.to_string(),
                resolved_path: Some("cl.exe (via vcvarsall.bat x64)".to_string()),
                source: "Visual Studio Build Tools".to_string(),
                available: true,
                rejected_windows_store_alias: false,
                msvc_vcvarsall: Some(vcvars.to_string_lossy().to_string()),
            };
        }
    }

    DetectedToolchain {
        binary_name: binary.to_string(),
        resolved_path: None,
        source: "missing".to_string(),
        available: false,
        rejected_windows_store_alias: rejected_alias,
        msvc_vcvarsall: None,
    }
}

/// Parses a POSIX `#!` shebang line into an argv prefix (e.g., `#!/usr/bin/env python3` → `["python3"]`).
pub fn parse_shebang_command(content: &str) -> Option<Vec<String>> {
    let first_line = content.lines().next()?.trim_end_matches('\r');
    let rest = first_line.strip_prefix("#!")?.trim();
    if rest.is_empty() {
        return None;
    }
    let parts: Vec<String> = rest.split_whitespace().map(|s| s.to_string()).collect();
    if parts.is_empty() {
        return None;
    }
    if parts[0].ends_with("/env") || parts[0] == "env" {
        let mut iter = parts.into_iter().skip(1).peekable();
        // Skip optional `-S` flag in `#!/usr/bin/env -S ...`
        if iter.peek().map(|s| s.as_str()) == Some("-S") {
            iter.next();
        }
        let argv: Vec<String> = iter.collect();
        if argv.is_empty() {
            None
        } else {
            Some(argv)
        }
    } else {
        Some(parts)
    }
}
