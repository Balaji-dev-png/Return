# return

**return** is a cross-platform (Linux & Windows) minimalist monochrome code editor built in stable Rust with a modular Cargo workspace, a Tauri v2 desktop shell, and **100% local data storage**.

## Design Philosophy

- **Monolith Layout (Concept A)**: Distraction-free document canvas framed by a single 38 px hairline custom title bar, ephemeral slide-over drawers (`Files`, `Search`, `Git`, `Plugins`, `History`, `Problems`, `Languages`, `Theme`, `Settings`), and an ephemeral bottom drawer (`Terminal`, `Tasks`, `Debugger`).
- **Strict Monochrome Palette**: Pure black, white, and neutral greys with Dark, Light, System, and High Contrast modes — customizable via the built-in Monochrome Theme Editor — plus muted crimson and amber strictly for errors and warnings paired with explicit text labels.
- **Typography**: `Poppins` (300/400/500/600) for UI chrome paired with `JetBrains Mono` (`tabular-nums`) for code and coordinates. Syntax highlighting differentiates tokens using weight, italics, underline, and luminance rather than color.
- **100% Local Storage**: Zero cloud backends, zero accounts, zero network telemetry. Desktop builds persist exclusively inside local OS user directories (`~/.config/return`, `~/.local/share/return` on Linux; `%APPDATA%\return`, `%LOCALAPPDATA%\return` on Windows). Browser previews persist exclusively inside local `IndexedDB` and `localStorage`.

## Cargo Workspace Topology

- `crates/return-core` — `ropey` text buffer, UTF-8/UTF-16 offsets, 1 GB+ mmap large-file mode, branching undo/redo tree, multi-cursor engine, regex search, `.editorconfig`, JSONC settings, local file history snapshots, and crash recovery WAL.
- `crates/return-syntax` — Dynamic local JSONC language registry (add languages without recompiling), extension/shebang/content detection, `tree-sitter` dynamic `.so`/`.dll` highlighting, and `syntect` TextMate fallback mapped to monochrome styles.
- `crates/return-lsp` — Async Content-Length JSON-RPC stdio LSP client (autocomplete, hover, signature help, go-to-definition, references, rename, code actions, diagnostics) plus standalone local external formatter runner.
- `crates/return-plugins` — Sandboxed Extism/Wasmtime WASM plugin host (network denied by default), hybrid Git engine (`gitoxide` reads + local `git` CLI writes/blame + `similar` monochrome diffs), cross-platform `portable-pty` terminal, local Task Runner, and local DAP Debugger client.
- `crates/return-ui` — Tauri v2 desktop host with frameless custom title bar, local IPC commands, single-instance CLI forwarding, and the Monolith React/TypeScript UI (including Vim/Emacs keymap modes and Monochrome Diff Viewer).
- `crates/return-cli` — `return` CLI launcher (`return .`, `return path/file.rs:42:10`).

## License

Dual-licensed under either **MIT** (`LICENSE-MIT`) or **Apache-2.0** (`LICENSE-APACHE`) at your option.
