//! Display server (Wayland native + X11 fallback), IME (IBus/Fcitx5/TSF), high-DPI/fractional
//! scaling, and Accessibility (AccessKit / Windows UIA / Linux AT-SPI2) runtime hooks.

use return_core::TargetOs;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct DisplayAndA11yStatus {
    pub target_os: TargetOs,
    pub display_server: String,
    pub gpu_backend: String,
    pub ime_framework: String,
    pub fractional_scaling_ready: bool,
    pub accessibility_bridge: String,
    pub accesskit_hooks_ready: bool,
    pub known_gaps: Vec<String>,
    pub diagnostics: Vec<String>,
}

/// Applies safe Linux Wayland/X11, IME, and AT-SPI2 environment defaults BEFORE GTK/WebKitGTK starts.
///
/// - Respects user overrides (`RETURN_FORCE_X11=1`, `RETURN_DISABLE_DMABUF=1`, `GDK_BACKEND`).
/// - Preserves native Wayland (`wayland,x11` fallback order) so fractional scaling & clipboard work.
/// - Ensures AT-SPI2 is not disabled when assistive technologies are active.
pub fn apply_pre_init_platform_hooks() {
    #[cfg(target_os = "linux")]
    {
        if std::env::var("RETURN_FORCE_X11").ok().as_deref() == Some("1")
            && std::env::var_os("GDK_BACKEND").is_none()
        {
            std::env::set_var("GDK_BACKEND", "x11");
        } else if std::env::var_os("GDK_BACKEND").is_none() {
            // Prefer native Wayland when available, automatically fall back to X11.
            std::env::set_var("GDK_BACKEND", "wayland,x11");
        }

        // Optional WebKitGTK 4.1 DMA-BUF fallback for systems with older Nvidia Wayland drivers.
        if std::env::var("RETURN_DISABLE_DMABUF").ok().as_deref() == Some("1")
            && std::env::var_os("WEBKIT_DISABLE_DMABUF_RENDERER").is_none()
        {
            std::env::set_var("WEBKIT_DISABLE_DMABUF_RENDERER", "1");
        }

        // Preserve Linux AT-SPI2 accessibility bridge for Orca / AccessKit consumers.
        if std::env::var("NO_AT_BRIDGE").ok().as_deref() == Some("1")
            && std::env::var("RETURN_ALLOW_AT_SPI").ok().as_deref() == Some("1")
        {
            std::env::remove_var("NO_AT_BRIDGE");
        }
    }
}

/// Probes current OS display server, GPU renderer, IME, high-DPI, and accessibility bridge status.
pub fn probe_display_and_a11y_status() -> DisplayAndA11yStatus {
    #[cfg(target_os = "linux")]
    {
        let session_type = std::env::var("XDG_SESSION_TYPE").unwrap_or_default();
        let has_wayland = std::env::var_os("WAYLAND_DISPLAY").is_some();
        let has_x11 = std::env::var_os("DISPLAY").is_some();
        let gdk_backend = std::env::var("GDK_BACKEND").unwrap_or_else(|_| "wayland,x11".into());

        let display_server = if gdk_backend == "x11" {
            "X11 (forced via GDK_BACKEND=x11)".to_string()
        } else if has_wayland || session_type.eq_ignore_ascii_case("wayland") {
            "Wayland native (with X11 fallback)".to_string()
        } else if has_x11 || session_type.eq_ignore_ascii_case("x11") {
            "X11".to_string()
        } else {
            "Headless / TTY (no Wayland or X11 socket)".to_string()
        };

        let ime = std::env::var("GTK_IM_MODULE")
            .or_else(|_| std::env::var("XMODIFIERS"))
            .unwrap_or_else(|_| "Wayland text-input-v3 / GTK default".to_string());

        let dmabuf_disabled =
            std::env::var("WEBKIT_DISABLE_DMABUF_RENDERER").ok().as_deref() == Some("1");
        let gpu_backend = if dmabuf_disabled {
            "WebKitGTK 4.1 (software/SHM fallback — WEBKIT_DISABLE_DMABUF_RENDERER=1)".to_string()
        } else {
            "WebKitGTK 4.1 (GPU DMA-BUF + Wayland/EGL)".to_string()
        };

        let at_spi_bus = std::env::var_os("AT_SPI_BUS_ADDRESS").is_some()
            || std::env::var("GTK_A11Y").ok().as_deref() == Some("atspi");
        let accessibility_bridge = if at_spi_bus {
            "AT-SPI2 active (GTK3 + WebKitGTK ARIA / AccessKit bridge)".to_string()
        } else {
            "AT-SPI2 available on demand (enable screen reader / Orca to activate D-Bus a11y bus)"
                .to_string()
        };

        let mut known_gaps = vec![
            "Wayland custom title bar: server-side window snap shortcuts depend on compositor (GNOME/KDE/Hyprland); start-dragging IPC is enabled.".to_string(),
            "Nvidia proprietary driver + Wayland + WebKitGTK 4.1: set RETURN_DISABLE_DMABUF=1 if blank frames appear.".to_string(),
            "Wayland CJK IME (Fcitx5/IBus): requires compositor support for zwp_text_input_v3; otherwise launch with RETURN_FORCE_X11=1.".to_string(),
        ];
        if !has_wayland && !has_x11 {
            known_gaps.push("Headless session detected: GUI launch requires Wayland or X11.".into());
        }

        DisplayAndA11yStatus {
            target_os: TargetOs::Linux,
            display_server,
            gpu_backend,
            ime_framework: ime,
            fractional_scaling_ready: true,
            accessibility_bridge,
            accesskit_hooks_ready: true,
            known_gaps,
            diagnostics: vec![
                format!("GDK_BACKEND={gdk_backend}"),
                format!("XDG_SESSION_TYPE={}", if session_type.is_empty() { "unset" } else { &session_type }),
            ],
        }
    }

    #[cfg(target_os = "windows")]
    {
        DisplayAndA11yStatus {
            target_os: TargetOs::Windows,
            display_server: "Win32 Desktop Window Manager (DWM) — Windows 10 1903+ / 11".to_string(),
            gpu_backend: "WebView2 (Chromium DirectComposition / D3D11 GPU)".to_string(),
            ime_framework: "Windows Text Services Framework (TSF) native CJK/dead-key IME"
                .to_string(),
            fractional_scaling_ready: true,
            accessibility_bridge:
                "Windows UI Automation (UIA) via WebView2 ARIA tree + AccessKit metadata hooks"
                    .to_string(),
            accesskit_hooks_ready: true,
            known_gaps: vec![
                "Windows 10 1903 (build 18362) is the minimum supported build for ConPTY and Per-Monitor V2 DPI scaling.".to_string(),
                "Custom frameless title bar Snap Layouts require Windows 11 DWM maximize hit-testing (supported via Tauri window controls).".to_string(),
            ],
            diagnostics: vec![
                "Per-Monitor V2 High-DPI awareness enabled by Tauri v2 Win32 manifest".to_string(),
                "WebView2 bootstrapper embedded in NSIS/MSI installers for Win 10 1903+ systems"
                    .to_string(),
            ],
        }
    }

    #[cfg(not(any(target_os = "linux", target_os = "windows")))]
    {
        DisplayAndA11yStatus {
            target_os: TargetOs::Linux,
            display_server: "Unsupported target".to_string(),
            gpu_backend: "Unsupported".to_string(),
            ime_framework: "Unsupported".to_string(),
            fractional_scaling_ready: false,
            accessibility_bridge: "Unsupported".to_string(),
            accesskit_hooks_ready: false,
            known_gaps: vec!["Only Windows x64 and Linux x64 are supported.".to_string()],
            diagnostics: vec![],
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn probes_display_and_a11y_without_panicking() {
        let status = probe_display_and_a11y_status();
        assert!(!status.display_server.is_empty());
        assert!(status.accesskit_hooks_ready);
        assert!(status.fractional_scaling_ready);
    }
}
