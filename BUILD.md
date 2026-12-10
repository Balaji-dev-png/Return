# Build, Test & Packaging Guide — Windows x64 & Linux x64 (Phases 1–5 Complete)

> **Target Scope**: Strictly **Windows 10 1903+ / 11 (x64)** and **Linux — Ubuntu 22.04+, Fedora 40+, Arch Linux (x64)**. Zero macOS/Apple code paths, zero ARM64, zero telemetry.

---

## 1. Prerequisites

### Windows 10 1903+ (Build 18362+) / Windows 11 (x64)
- **Rust**: `1.80+` via [rustup](https://rustup.rs) (`x86_64-pc-windows-msvc` target)
- **MSVC Build Tools**: Visual Studio 2022 Build Tools with *Desktop development with C++* workload
- **Node.js**: `20+` (`winget install OpenJS.NodeJS.LTS`)
- **WebView2 Runtime**: Pre-installed on Windows 11; automatically bootstrapped by the NSIS/MSI installers on Windows 10 1903+
- **Git for Windows**: `winget install Git.Git`
- **Optional Toolchains (user-space only — never silent UAC)**:
  - Python 3 (`winget install Python.Python.3.12`), Go (`winget install GoLang.Go`), LLVM/Clang (`winget install LLVM.LLVM`), PowerShell 7 (`winget install Microsoft.PowerShell`), `mise` (`winget install jdx.mise`)

### Linux x64 (Ubuntu 22.04+, Fedora 40+, Arch)
- **Rust**: `1.80+` via `rustup` (`x86_64-unknown-linux-gnu`)
- **Node.js**: `20+`
- **System Libraries** (WebKitGTK 4.1, Wayland, X11, Vulkan, Fontconfig, `libxkbcommon`, optional `bubblewrap` sandbox):
  - **Ubuntu 22.04+ / Debian**:
    ```bash
    sudo apt update && sudo apt install -y \
      libwebkit2gtk-4.1-dev libgtk-3-dev libayatana-appindicator3-dev \
      librsvg2-dev libssl-dev libxdo-dev libxkbcommon-dev \
      libwayland-dev wayland-protocols libvulkan-dev libfontconfig1-dev \
      build-essential patchelf file git bubblewrap
    ```
  - **Fedora 40+**:
    ```bash
    sudo dnf install -y \
      webkit2gtk4.1-devel gtk3-devel libappindicator-gtk3-devel \
      librsvg2-devel openssl-devel libxkbcommon-devel wayland-devel \
      vulkan-loader-devel fontconfig-devel gcc gcc-c++ make git bubblewrap
    ```
  - **Arch Linux**:
    ```bash
    sudo pacman -S --needed \
      webkit2gtk-4.1 gtk3 libayatana-appindicator librsvg openssl \
      libxkbcommon wayland vulkan-icd-loader fontconfig base-devel git bubblewrap
    ```

---

## 2. Build & Run Tests

```bash
# 1. Frontend lint & production bundle
npm ci
npm run lint
npm run build

# 2. Full Rust workspace test suite (all 13 crates)
cargo test --workspace

# 3. Strict Rust formatting & Clippy gate
cargo fmt --all -- --check
cargo clippy --workspace --all-targets -- -D warnings

# 4. Run the Language Support Matrix + Path/EOL edge-case fixture harness
node scripts/generate-language-matrix.mjs --out reports/matrix.json --md reports/matrix.md
```

---

## 3. Build Release Packages (NSIS, MSI, AppImage, `.deb`)

Install the Tauri v2 CLI once:
```bash
cargo install tauri-cli --version "^2" --locked
```

### Windows x64 — NSIS `.exe` & MSI
```powershell
npm run build
cargo tauri build --config crates/return-ui/tauri.conf.json --bundles nsis,msi
node scripts/sign-and-checksum.mjs --dir target/release/bundle
./scripts/test-install-windows.ps1 -BundleDir target/release/bundle
```

### Linux x64 — AppImage & `.deb`
```bash
npm run build
cargo tauri build --config crates/return-ui/tauri.conf.json --bundles appimage,deb
node scripts/sign-and-checksum.mjs --dir target/release/bundle
./scripts/test-install-linux.sh target/release/bundle
```

---

## 4. Display Server, IME, Accessibility & Signing Hooks

- **Wayland native + X11 fallback**: `return` defaults to `GDK_BACKEND=wayland,x11` on Linux.
  - Force X11 fallback if needed (e.g., older CJK IME without `zwp_text_input_v3`): `RETURN_FORCE_X11=1 return`
  - Disable WebKitGTK DMA-BUF on problematic Nvidia Wayland setups: `RETURN_DISABLE_DMABUF=1 return`
- **Accessibility**: Windows UI Automation (UIA) via WebView2 + AccessKit metadata hooks; Linux AT-SPI2 via GTK3/WebKitGTK (`RETURN_ALLOW_AT_SPI=1`).
- **Future Code Signing**: Signing is skipped cleanly when certificates are absent, and `SHA256SUMS.txt` is always generated and verified. To enable signing later in CI, configure `WINDOWS_CERT_THUMBPRINT` (Authenticode), `LINUX_GPG_KEY_ID` (GPG), and/or `TAURI_SIGNING_PRIVATE_KEY` (Tauri updater Ed25519).
