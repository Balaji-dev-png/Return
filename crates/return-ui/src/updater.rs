//! Per-format opt-in auto-update detection & verification metadata for Windows x64 and Linux x64.
//!
//! Supported formats:
//! - Windows: NSIS (`.exe`, per-user silent `/S` updater) and MSI (`.msi`, `msiexec /i ... /qn`)
//! - Linux: AppImage (`AppImageUpdate` / `.zsync` delta) and `.deb` (SHA-256 verified release download / `apt`)
//!
//! Auto-update is strictly OPT-IN (`auto_update_opt_in = false` by default). Zero network calls occur
//! unless the user explicitly enables updates.

use return_core::TargetOs;
use serde::{Deserialize, Serialize};
use std::path::Path;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum PackageFormat {
    WindowsNsis,
    WindowsMsi,
    LinuxAppImage,
    LinuxDeb,
    DevBinary,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct UpdaterFormatPlan {
    pub target_os: TargetOs,
    pub detected_format: PackageFormat,
    pub auto_update_opt_in: bool,
    pub mechanism: String,
    pub signature_policy: String,
    pub release_manifest_hint: String,
    pub checksum_file: String,
    pub requires_elevation: bool,
}

/// Detects the active packaging format at runtime without invoking elevated privileges.
pub fn detect_runtime_package_format() -> PackageFormat {
    #[cfg(target_os = "linux")]
    {
        if std::env::var_os("APPIMAGE").is_some() {
            return PackageFormat::LinuxAppImage;
        }
        if let Ok(exe) = std::env::current_exe() {
            let s = exe.to_string_lossy();
            if s.starts_with("/usr/bin/") || Path::new("/var/lib/dpkg/info/return.list").is_file() {
                return PackageFormat::LinuxDeb;
            }
        }
        PackageFormat::DevBinary
    }

    #[cfg(target_os = "windows")]
    {
        if let Ok(exe) = std::env::current_exe() {
            let lower = exe.to_string_lossy().to_ascii_lowercase();
            if lower.contains("\\program files\\") {
                return PackageFormat::WindowsMsi;
            }
            if lower.contains("\\appdata\\local\\") {
                return PackageFormat::WindowsNsis;
            }
        }
        PackageFormat::DevBinary
    }

    #[cfg(not(any(target_os = "linux", target_os = "windows")))]
    {
        PackageFormat::DevBinary
    }
}

/// Builds a format-specific updater plan respecting the user's opt-in setting.
pub fn build_updater_plan(auto_update_opt_in: bool) -> UpdaterFormatPlan {
    let target_os = TargetOs::current();
    let detected_format = detect_runtime_package_format();

    let (mechanism, requires_elevation, release_manifest_hint) = match detected_format {
        PackageFormat::WindowsNsis => (
            "Tauri NSIS per-user updater (downloads verified .exe and applies /S in %LOCALAPPDATA% without UAC)"
                .to_string(),
            false,
            "latest-windows-x64.json (nsis artifact + SHA256SUMS.txt)".to_string(),
        ),
        PackageFormat::WindowsMsi => (
            "Windows Installer MSI upgrade (verifies SHA-256 + optional Authenticode signature before invoking msiexec /i)"
                .to_string(),
            true,
            "latest-windows-x64.json (msi artifact + SHA256SUMS.txt)".to_string(),
        ),
        PackageFormat::LinuxAppImage => (
            "AppImageUpdate / Tauri AppImage delta updater (verifies SHA-256 + optional Ed25519 signature, swaps AppImage in user space)"
                .to_string(),
            false,
            "latest-linux-x64.json (AppImage artifact + SHA256SUMS.txt)".to_string(),
        ),
        PackageFormat::LinuxDeb => (
            "Debian/Ubuntu .deb update notice (verifies SHA-256 + optional GPG signature, shows copyable sudo apt install ./return_*.deb command)"
                .to_string(),
            true,
            "latest-linux-x64.json (deb artifact + SHA256SUMS.txt)".to_string(),
        ),
        PackageFormat::DevBinary => (
            "Development build — install NSIS/MSI on Windows or AppImage/.deb on Linux to enable format-native updates."
                .to_string(),
            false,
            "SHA256SUMS.txt".to_string(),
        ),
    };

    UpdaterFormatPlan {
        target_os,
        detected_format,
        auto_update_opt_in,
        mechanism,
        signature_policy:
            "SHA-256 checksum verification always active; Authenticode/GPG/Ed25519 CI hooks wired for future signing certificates."
                .to_string(),
        release_manifest_hint,
        checksum_file: "SHA256SUMS.txt".to_string(),
        requires_elevation,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn updater_plan_respects_opt_in_and_reports_checksum_file() {
        let off = build_updater_plan(false);
        assert!(!off.auto_update_opt_in);
        assert_eq!(off.checksum_file, "SHA256SUMS.txt");

        let on = build_updater_plan(true);
        assert!(on.auto_update_opt_in);
        assert!(!on.mechanism.is_empty());
    }
}
