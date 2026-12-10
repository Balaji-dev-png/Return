//! Windows 10 1903+ (x64) & Linux (x64) platform hygiene for `return-core`.
//!
//! Handles:
//! - Path normalization via `camino` + `std::path`: drive letters, UNC paths,
//!   Windows `\\?\` extended-length (>260 char) paths, reserved device names
//!   (`CON`, `NUL`, `PRN`, `AUX`, `COM1`-`COM9`, `LPT1`-`LPT9`), case sensitivity,
//!   and symlink / NTFS junction loop detection.
//! - File-locking retry semantics (`ERROR_SHARING_VIOLATION` on Windows) for atomic writes.
//! - Configurable OS default EOL (`CRLF` on Windows, `LF` on Linux) + UTF-8 BOM detection.
//! - Config / data / cache directories via `dirs` (`%APPDATA%` on Windows, XDG on Linux).
//! - OS secrets via `keyring` (Windows Credential Manager / Linux Secret Service) with
//!   graceful headless-Linux fallback when no Secret Service daemon is running.

use camino::Utf8PathBuf;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use std::thread;
use std::time::Duration;

use crate::{atomic_write, CoreError, CoreResult, LineEnding};

/// Supported desktop targets — Windows x64 and Linux x64 only (no macOS/Apple paths).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum TargetOs {
    Windows,
    Linux,
}

impl TargetOs {
    pub fn current() -> Self {
        #[cfg(target_os = "windows")]
        {
            Self::Windows
        }
        #[cfg(not(target_os = "windows"))]
        {
            Self::Linux
        }
    }

    pub fn is_case_sensitive(self) -> bool {
        matches!(self, Self::Linux)
    }

    pub fn default_eol(self) -> LineEnding {
        match self {
            Self::Windows => LineEnding::CrLf,
            Self::Linux => LineEnding::Lf,
        }
    }
}

/// Configurable EOL preference allowing OS-auto or explicit override.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum DefaultEolPolicy {
    Auto,
    CrLf,
    Lf,
}

impl Default for DefaultEolPolicy {
    fn default() -> Self {
        Self::Auto
    }
}

impl DefaultEolPolicy {
    pub fn resolve(self, os: TargetOs) -> LineEnding {
        match self {
            Self::Auto => os.default_eol(),
            Self::CrLf => LineEnding::CrLf,
            Self::Lf => LineEnding::Lf,
        }
    }
}

/// Windows reserved DOS device names (case-insensitive, invalid even with extensions like `NUL.txt`).
const WINDOWS_RESERVED_NAMES: &[&str] = &[
    "CON", "PRN", "AUX", "NUL", "COM1", "COM2", "COM3", "COM4", "COM5", "COM6", "COM7", "COM8",
    "COM9", "LPT1", "LPT2", "LPT3", "LPT4", "LPT5", "LPT6", "LPT7", "LPT8", "LPT9",
];

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct PlatformPathInfo {
    pub original: String,
    pub normalized: String,
    pub target_os: TargetOs,
    pub is_unc: bool,
    pub is_long_path: bool,
    pub has_drive_letter: bool,
    pub case_sensitive: bool,
    pub reserved_name_violation: Option<String>,
    pub warnings: Vec<String>,
}

/// Checks whether a path segment violates Windows reserved device names (`CON`, `NUL.rs`, etc.).
pub fn find_windows_reserved_name(path_str: &str) -> Option<String> {
    for seg in path_str.split(['/', '\\']) {
        let trimmed = seg.trim();
        if trimmed.is_empty() {
            continue;
        }
        let stem = trimmed.split('.').next().unwrap_or(trimmed).trim_end();
        let upper = stem.to_ascii_uppercase();
        if WINDOWS_RESERVED_NAMES.contains(&upper.as_str()) {
            return Some(trimmed.to_string());
        }
    }
    None
}

/// Ensures Windows paths exceeding 248 chars use extended-length `\\?\` or `\\?\UNC\` syntax.
pub fn ensure_windows_long_path(path_str: &str) -> String {
    let backslash = path_str.replace('/', "\\");
    if backslash.starts_with(r"\\?\") {
        return backslash;
    }
    if backslash.len() < 248 {
        return backslash;
    }
    if let Some(unc_tail) = backslash.strip_prefix(r"\\") {
        format!(r"\\?\UNC\{unc_tail}")
    } else if backslash.as_bytes().len() >= 2 && backslash.as_bytes()[1] == b':' {
        format!(r"\\?\{backslash}")
    } else {
        backslash
    }
}

/// Inspects and normalizes a path for Windows or Linux using `camino::Utf8PathBuf`.
pub fn inspect_platform_path(raw: &str, os: TargetOs) -> PlatformPathInfo {
    let mut warnings = Vec::new();
    let trimmed = raw.trim();
    let utf8 = Utf8PathBuf::from(trimmed);
    let raw_str = utf8.as_str();

    let is_unc = raw_str.starts_with(r"\\") && !raw_str.starts_with(r"\\?\")
        || raw_str.starts_with(r"\\?\UNC\");
    let stripped_for_drive = raw_str.strip_prefix(r"\\?\").unwrap_or(raw_str);
    let has_drive_letter = stripped_for_drive.as_bytes().len() >= 2
        && stripped_for_drive.as_bytes()[0].is_ascii_alphabetic()
        && stripped_for_drive.as_bytes()[1] == b':';

    let reserved_name_violation = if os == TargetOs::Windows {
        find_windows_reserved_name(raw_str)
    } else {
        None
    };

    if let Some(ref bad) = reserved_name_violation {
        warnings.push(format!(
            "Windows reserved device name `{bad}` cannot be created or opened safely on NTFS/FAT32."
        ));
    }

    let normalized = match os {
        TargetOs::Windows => {
            let win = ensure_windows_long_path(raw_str);
            if win.starts_with(r"\\?\") && !raw_str.starts_with(r"\\?\") {
                warnings.push(
                    "Path exceeds 248 chars: promoted to Windows extended-length `\\\\?\\` prefix."
                        .into(),
                );
            }
            if raw_str.ends_with(' ') || raw_str.ends_with('.') {
                warnings.push(
                    "Windows strips trailing dots/spaces in filenames; rename to avoid Win32 lookup issues."
                        .into(),
                );
            }
            win
        }
        TargetOs::Linux => raw_str.replace('\\', "/"),
    };

    let is_long_path = normalized.len() >= 260 || normalized.starts_with(r"\\?\");

    PlatformPathInfo {
        original: raw.to_string(),
        normalized,
        target_os: os,
        is_unc,
        is_long_path,
        has_drive_letter,
        case_sensitive: os.is_case_sensitive(),
        reserved_name_violation,
        warnings,
    }
}

/// Detects symlink / NTFS junction cycles up to `max_depth` hops.
pub fn resolve_symlink_safely(path: &Path, max_depth: usize) -> CoreResult<PathBuf> {
    let mut current = path.to_path_buf();
    for _ in 0..max_depth {
        match fs::symlink_metadata(&current) {
            Ok(meta) if meta.file_type().is_symlink() => {
                let target = fs::read_link(&current)?;
                current = if target.is_absolute() {
                    target
                } else {
                    current
                        .parent()
                        .unwrap_or_else(|| Path::new("."))
                        .join(target)
                };
            }
            Ok(_) => return Ok(current),
            Err(err) => return Err(CoreError::Io(err)),
        }
    }
    Err(CoreError::InvalidConfig(format!(
        "Symlink or junction loop exceeded {max_depth} hops: {}",
        path.display()
    )))
}

/// Atomic file write with retry backoff for Windows file-in-use (`ERROR_SHARING_VIOLATION` / os error 32).
pub fn atomic_write_with_lock_retry(
    target: &Path,
    bytes: &[u8],
    max_retries: usize,
) -> CoreResult<()> {
    let mut attempt = 0usize;
    loop {
        match atomic_write(target, bytes) {
            Ok(()) => return Ok(()),
            Err(CoreError::Io(err)) => {
                let is_sharing_violation = matches!(err.raw_os_error(), Some(32) | Some(33) | Some(5));
                if is_sharing_violation && attempt < max_retries {
                    attempt += 1;
                    thread::sleep(Duration::from_millis(30 * attempt as u64));
                    continue;
                }
                if is_sharing_violation {
                    return Err(CoreError::InvalidConfig(format!(
                        "File is locked by another process (`{}`). Close any process holding a handle and retry.",
                        target.display()
                    )));
                }
                return Err(CoreError::Io(err));
            }
            Err(other) => return Err(other),
        }
    }
}

/// Resolved OS-native config, data, cache, and run-cache directories using `dirs`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct PlatformDirs {
    pub os: TargetOs,
    pub config_dir: String,
    pub data_dir: String,
    pub cache_dir: String,
    pub run_cache_dir: String,
}

impl PlatformDirs {
    pub fn resolve() -> Self {
        let os = TargetOs::current();
        let config_base = dirs::config_dir().unwrap_or_else(|| PathBuf::from(".return/config"));
        let data_base = dirs::data_local_dir()
            .or_else(dirs::data_dir)
            .unwrap_or_else(|| PathBuf::from(".return/data"));
        let cache_base = dirs::cache_dir().unwrap_or_else(|| PathBuf::from(".return/cache"));

        let config_dir = config_base.join("return");
        let data_dir = data_base.join("return");
        let cache_dir = cache_base.join("return");
        let run_cache_dir = cache_dir.join("run-cache");

        Self {
            os,
            config_dir: config_dir.to_string_lossy().to_string(),
            data_dir: data_dir.to_string_lossy().to_string(),
            cache_dir: cache_dir.to_string_lossy().to_string(),
            run_cache_dir: run_cache_dir.to_string_lossy().to_string(),
        }
    }
}

/// Status of OS keyring backend (Windows Credential Manager / Linux Secret Service / Headless fallback).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct KeyringBackendStatus {
    pub backend_name: String,
    pub available: bool,
    pub using_fallback_vault: bool,
    pub guidance: String,
}

/// Probes native `keyring` availability without crashing on headless Linux WMs lacking a Secret Service daemon.
pub fn probe_os_keyring_status(service: &str) -> KeyringBackendStatus {
    let os = TargetOs::current();
    match keyring::Entry::new(service, "__return_probe__") {
        Ok(entry) => match entry.get_password() {
            Ok(_) | Err(keyring::Error::NoEntry) => KeyringBackendStatus {
                backend_name: match os {
                    TargetOs::Windows => "Windows Credential Manager".into(),
                    TargetOs::Linux => "Linux Secret Service (D-Bus)".into(),
                },
                available: true,
                using_fallback_vault: false,
                guidance: "Native OS credential store is active.".into(),
            },
            Err(err) => KeyringBackendStatus {
                backend_name: "Local Encrypted Fallback Vault".into(),
                available: false,
                using_fallback_vault: true,
                guidance: match os {
                    TargetOs::Linux => format!(
                        "No Secret Service daemon detected ({err}). Using local AES-256-GCM fallback vault in XDG data dir. Install gnome-keyring or kwallet for OS integration."
                    ),
                    TargetOs::Windows => format!(
                        "Windows Credential Manager unavailable ({err}). Using local encrypted fallback vault."
                    ),
                },
            },
        },
        Err(err) => KeyringBackendStatus {
            backend_name: "Local Encrypted Fallback Vault".into(),
            available: false,
            using_fallback_vault: true,
            guidance: format!("OS keyring unavailable ({err}); using local encrypted vault."),
        },
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn windows_path_hygiene_handles_long_paths_unc_unicode_and_reserved_names() {
        // Long path (> 260 chars) automatically gains \\?\ prefix
        let long_path = format!(r"C:\Users\dev\{}\main.rs", "segment_with_unicode_日本語_".repeat(12));
        let info = inspect_platform_path(&long_path, TargetOs::Windows);
        assert!(info.is_long_path);
        assert!(info.has_drive_letter);
        assert!(!info.case_sensitive);
        assert!(info.normalized.starts_with(r"\\?\C:\"));

        // UNC path with spaces
        let unc = inspect_platform_path(r"\\build-server\my share\src\app.rs", TargetOs::Windows);
        assert!(unc.is_unc);
        assert!(unc.reserved_name_violation.is_none());

        // Reserved device names flagged (even with extension)
        let reserved = inspect_platform_path(r"C:\repo\src\nul.rs", TargetOs::Windows);
        assert_eq!(reserved.reserved_name_violation.as_deref(), Some("nul.rs"));
        assert!(!reserved.warnings.is_empty());

        // Linux allows `nul.rs` and preserves case sensitivity
        let linux_ok = inspect_platform_path("/home/dev/проект/nul.rs", TargetOs::Linux);
        assert!(linux_ok.case_sensitive);
        assert!(linux_ok.reserved_name_violation.is_none());
    }

    #[test]
    fn default_eol_policy_matches_target_os() {
        assert_eq!(DefaultEolPolicy::Auto.resolve(TargetOs::Windows), LineEnding::CrLf);
        assert_eq!(DefaultEolPolicy::Auto.resolve(TargetOs::Linux), LineEnding::Lf);
        assert_eq!(DefaultEolPolicy::Lf.resolve(TargetOs::Windows), LineEnding::Lf);
    }

    #[test]
    fn platform_dirs_resolves_non_empty_paths() {
        let dirs = PlatformDirs::resolve();
        assert!(dirs.config_dir.ends_with("return"));
        assert!(dirs.run_cache_dir.contains("run-cache"));
    }
}
