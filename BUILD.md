# Build & Run Instructions (Phases 1–3 Complete)

## Prerequisites

- **Rust**: stable toolchain (`>= 1.80`) via `rustup`
- **Node.js**: `>= 20` and `npm`
- **Local Git CLI** (Phase 3): standard `git` binary in `PATH` for hybrid write operations (staging, commits, GPG signing, `git blame`); read inspection uses embedded pure-Rust `gitoxide` (`gix`).
- **Optional Local LSP Servers, Formatters & DAP Adapters**:
  - LSP/Formatters: `rust-analyzer`, `rustfmt`, `typescript-language-server`, `prettier`, `pyright-langserver`, `ruff`, `gopls`, `zls`
  - DAP Debuggers: `codelldb`, `lldb-vscode`, `debugpy`, `delve`
- **Linux system packages (Tauri v2 WebKitGTK)**:
  ```bash
  sudo apt update && sudo apt install -y \
    libwebkit2gtk-4.1-dev build-essential curl wget file \
    libxdo-dev libssl-dev libayatana-appindicator3-dev librsvg2-dev
  ```
- **Windows**: Visual Studio C++ Build Tools + WebView2 Runtime (pre-installed on Windows 11). Integrated terminal uses native Windows ConPTY via `portable-pty`.

## 1. Run Full Rust Workspace Tests & Benchmarks

```bash
# Run all unit and integration tests across all 6 crates (Phases 1–3)
cargo test --workspace

# Strict lint pass
cargo clippy --workspace --all-targets -- -D warnings

# Run Criterion latency benchmarks (< 16 ms edit & large-file slice budgets)
cargo bench -p return-core
```

## 2. Local Configuration Directories (100% Local Only)

All settings, sessions, file history snapshots, grammars, and WASM plugins live strictly on local OS disk with zero cloud sync or telemetry:

- **Linux**:
  - Config & JSONC settings: `~/.config/return/settings.jsonc`
  - Custom languages (no recompile): `~/.config/return/languages/<lang>.jsonc`
  - Sandboxed Extism WASM plugins: `~/.local/share/return/plugins/<plugin-id>/manifest.json`
  - File history snapshots & WAL: `~/.local/share/return/history/`
- **Windows**:
  - Config & JSONC settings: `%APPDATA%\return\settings.jsonc`
  - Custom languages: `%APPDATA%\return\languages\<lang>.jsonc`
  - Sandboxed Extism WASM plugins: `%LOCALAPPDATA%\return\plugins\<plugin-id>\manifest.json`
  - File history snapshots & WAL: `%LOCALAPPDATA%\return\history\`

> **WASM Plugin Security**: Plugins run via Extism over Wasmtime with `allow_network: false` enforced by default—outbound sockets/HTTP are denied to preserve `return`'s 100% local execution guarantee.

## 3. Run the Live Browser Preview (100% Local IndexedDB / localStorage)

```bash
npm install
npm run dev
```

Open `http://localhost:3000`. All workspace files, local Git commits, monochrome theme tokens, plugin toggles, settings (JSONC), and history snapshots persist strictly locally in your browser's `IndexedDB` and `localStorage`.

## 4. Run or Bundle the Native Tauri v2 Desktop App (Linux / Windows)

```bash
# Install Tauri CLI once
cargo install tauri-cli --version "^2"

# Launch native desktop dev build with hot web frontend
cd crates/return-ui
cargo tauri dev

# Build release installers (.deb / .AppImage on Linux; .msi / .exe on Windows)
cargo tauri build
```

## 5. Build the CLI Launcher

```bash
cargo build --release -p return-cli
# Usage:
./target/release/return .
./target/release/return crates/return-core/src/buffer.rs:12:4
```
