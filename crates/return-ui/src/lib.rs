pub mod platform_hooks;
pub mod updater;

pub use platform_hooks::{
    apply_pre_init_platform_hooks, probe_display_and_a11y_status, DisplayAndA11yStatus,
};
pub use updater::{build_updater_plan, detect_runtime_package_format, PackageFormat, UpdaterFormatPlan};

use return_core::{
    atomic_write, detect_linux_de_conflicts, find_in_buffer, inspect_platform_path,
    linux_inotify_help, probe_os_keyring_status, search_workspace, BufferMatch, BufferMetadata,
    DocumentBuffer, EditorSettings, KeybindingRule, KeyringBackendStatus, LinuxDeConflict,
    LocalCredentialVault, LocalHistoryEntry, LocalStorage, PlatformDirs, PlatformPathInfo,
    PrivacyAndPlatformPolicy, SearchQuery, SessionManifest, TargetOs, ViewportSlice,
    WatcherDiagnostic, WorkspaceMatch,
};
use return_lsp::{
    bundled_language_servers, run_local_formatter, BundledLspServer, LanguageServerConfig,
    LspClient,
};
use return_plugins::{
    compute_text_diff, git_blame_file, git_stage_and_commit, inspect_repo_status, run_local_task,
    BlameLine, DiffLine, GitStatusSummary, LocalTaskDefinition, PluginManifest, TaskOutput,
    TerminalManager, WasmPluginHost,
};
use return_remote::{
    parse_ssh_config, parse_wsl_unc_path, windows_path_to_wsl, wsl_path_to_windows, SshHostEntry,
    WslUncPath,
};
use return_dap::{parse_launch_json, resolve_launch_adapter, LaunchConfig, LaunchFile};
use return_ext_bridge::{build_isolated_node_args, NodeBridgeConfig};
use return_git::LocalGitRepo;
use return_runner::{
    detect_host_linux_distro, parse_clickable_error_links, plan_file_run,
    probe_sandbox_capabilities, resolve_toolchain_binary, run_fixture_matrix,
    wrap_command_with_sandbox, ClickableErrorLink, DetectedToolchain, LanguageRunnerSpec,
    ManagedProcess, MatrixReport, ProcessRunOutput, ResolvedRunPlan, RunnerRegistry,
    SandboxCapabilities, SandboxPolicy, SandboxedInvocation,
};
use return_syntax::{
    parse_language_jsonc, validate_json_schema, validate_yaml_schema, LanguageDefinition,
    LanguageRegistry, SchemaDiagnostic, StyledSpan, TextMateFallbackEngine,
};
use return_terminal::{ShellProfileDescriptor, ShellProfileKind};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tauri::{Emitter, Manager, State};

pub struct AppState {
    buffers: Mutex<HashMap<String, DocumentBuffer>>,
    storage: LocalStorage,
    languages: Mutex<LanguageRegistry>,
    textmate: TextMateFallbackEngine,
    lsp_clients: tokio::sync::Mutex<HashMap<String, Arc<LspClient>>>,
    plugins: Mutex<WasmPluginHost>,
    terminals: TerminalManager,
    vault: Mutex<LocalCredentialVault>,
    runners: RunnerRegistry,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FsEntry {
    pub name: String,
    pub path: String,
    pub is_dir: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CliOpenPayload {
    pub path: String,
    pub line: Option<usize>,
    pub col: Option<usize>,
}

#[tauri::command]
fn open_local_file(path: String, state: State<'_, AppState>) -> Result<BufferMetadata, String> {
    let buffer = DocumentBuffer::open_file(&path).map_err(|e| e.to_string())?;
    let meta = buffer.metadata();
    state
        .buffers
        .lock()
        .map_err(|_| "Buffer lock poisoned".to_string())?
        .insert(meta.id.clone(), buffer);
    Ok(meta)
}

#[tauri::command]
fn save_local_file(
    buffer_id: String,
    label: Option<String>,
    state: State<'_, AppState>,
) -> Result<BufferMetadata, String> {
    let mut guard = state
        .buffers
        .lock()
        .map_err(|_| "Buffer lock poisoned".to_string())?;
    let buffer = guard
        .get_mut(&buffer_id)
        .ok_or_else(|| format!("Unknown buffer: {buffer_id}"))?;
    let path = buffer
        .path
        .clone()
        .ok_or_else(|| "Buffer has no local path assigned".to_string())?;

    let bytes = buffer.encode_bytes().map_err(|e| e.to_string())?;
    atomic_write(&path, &bytes).map_err(|e| e.to_string())?;

    let text = buffer.to_string_lossy().map_err(|e| e.to_string())?;
    let _ = state.storage.save_history_snapshot(
        &path,
        &text,
        label.unwrap_or_else(|| "Manual save".to_string()),
    );
    let _ = state.storage.clear_recovery_wal(&buffer_id);
    buffer.dirty = false;
    Ok(buffer.metadata())
}

#[tauri::command]
fn get_viewport(
    buffer_id: String,
    start_line: usize,
    count: usize,
    state: State<'_, AppState>,
) -> Result<ViewportSlice, String> {
    let guard = state
        .buffers
        .lock()
        .map_err(|_| "Buffer lock poisoned".to_string())?;
    let buffer = guard
        .get(&buffer_id)
        .ok_or_else(|| format!("Unknown buffer: {buffer_id}"))?;
    Ok(buffer.viewport_slice(start_line, count))
}

#[tauri::command]
fn insert_text(
    buffer_id: String,
    text: String,
    state: State<'_, AppState>,
) -> Result<BufferMetadata, String> {
    let mut guard = state
        .buffers
        .lock()
        .map_err(|_| "Buffer lock poisoned".to_string())?;
    let buffer = guard
        .get_mut(&buffer_id)
        .ok_or_else(|| format!("Unknown buffer: {buffer_id}"))?;
    buffer
        .insert_at_selections(&text)
        .map_err(|e| e.to_string())?;
    if !buffer.large_file_mode {
        if let Ok(full) = buffer.to_string_lossy() {
            let _ = state.storage.write_recovery_wal(&buffer_id, &full);
        }
    }
    Ok(buffer.metadata())
}

#[tauri::command]
fn undo_edit(buffer_id: String, state: State<'_, AppState>) -> Result<bool, String> {
    let mut guard = state
        .buffers
        .lock()
        .map_err(|_| "Buffer lock poisoned".to_string())?;
    let buffer = guard
        .get_mut(&buffer_id)
        .ok_or_else(|| format!("Unknown buffer: {buffer_id}"))?;
    buffer.undo().map_err(|e| e.to_string())
}

#[tauri::command]
fn redo_edit(
    buffer_id: String,
    branch: Option<usize>,
    state: State<'_, AppState>,
) -> Result<bool, String> {
    let mut guard = state
        .buffers
        .lock()
        .map_err(|_| "Buffer lock poisoned".to_string())?;
    let buffer = guard
        .get_mut(&buffer_id)
        .ok_or_else(|| format!("Unknown buffer: {buffer_id}"))?;
    buffer.redo(branch).map_err(|e| e.to_string())
}

#[tauri::command]
fn find_in_open_buffer(
    buffer_id: String,
    query: SearchQuery,
    state: State<'_, AppState>,
) -> Result<Vec<BufferMatch>, String> {
    let guard = state
        .buffers
        .lock()
        .map_err(|_| "Buffer lock poisoned".to_string())?;
    let buffer = guard
        .get(&buffer_id)
        .ok_or_else(|| format!("Unknown buffer: {buffer_id}"))?;
    find_in_buffer(buffer, &query).map_err(|e| e.to_string())
}

#[tauri::command]
fn search_local_workspace(
    root: String,
    query: SearchQuery,
    max_results: Option<usize>,
) -> Result<Vec<WorkspaceMatch>, String> {
    search_workspace(root, &query, max_results.unwrap_or(500)).map_err(|e| e.to_string())
}

#[tauri::command]
fn list_local_directory(dir_path: String) -> Result<Vec<FsEntry>, String> {
    let mut entries = Vec::new();
    let rd = std::fs::read_dir(&dir_path).map_err(|e| e.to_string())?;
    for item in rd.flatten() {
        let path = item.path();
        let name = item.file_name().to_string_lossy().to_string();
        if name.starts_with(".git") {
            continue;
        }
        let is_dir = path.is_dir();
        entries.push(FsEntry {
            name,
            path: path.to_string_lossy().to_string(),
            is_dir,
        });
    }
    entries.sort_by(|a, b| b.is_dir.cmp(&a.is_dir).then_with(|| a.name.cmp(&b.name)));
    Ok(entries)
}

#[tauri::command]
fn load_local_settings(state: State<'_, AppState>) -> Result<EditorSettings, String> {
    state.storage.load_settings().map_err(|e| e.to_string())
}

#[tauri::command]
fn save_local_settings(
    raw_jsonc: String,
    state: State<'_, AppState>,
) -> Result<EditorSettings, String> {
    state
        .storage
        .save_settings_raw(&raw_jsonc)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn list_local_history(
    file_path: String,
    state: State<'_, AppState>,
) -> Result<Vec<LocalHistoryEntry>, String> {
    state
        .storage
        .list_history(Path::new(&file_path))
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn read_local_snapshot(
    file_path: String,
    snapshot_id: String,
    state: State<'_, AppState>,
) -> Result<String, String> {
    state
        .storage
        .read_history_snapshot(Path::new(&file_path), &snapshot_id)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn save_local_session(session: SessionManifest, state: State<'_, AppState>) -> Result<(), String> {
    state.storage.save_session(&session).map_err(|e| e.to_string())
}

#[tauri::command]
fn load_local_session(state: State<'_, AppState>) -> Result<SessionManifest, String> {
    state.storage.load_session().map_err(|e| e.to_string())
}

// --- Phase 2: Dynamic Syntax & Local Async LSP IPC Commands ---

#[tauri::command]
fn list_languages(state: State<'_, AppState>) -> Result<Vec<LanguageDefinition>, String> {
    let guard = state
        .languages
        .lock()
        .map_err(|_| "Language registry poisoned".to_string())?;
    Ok(guard.all().into_iter().cloned().collect())
}

#[tauri::command]
fn register_language_jsonc(
    raw_jsonc: String,
    state: State<'_, AppState>,
) -> Result<LanguageDefinition, String> {
    let def = parse_language_jsonc(&raw_jsonc).map_err(|e| e.to_string())?;
    state
        .languages
        .lock()
        .map_err(|_| "Language registry poisoned".to_string())?
        .register(def.clone());
    Ok(def)
}

#[tauri::command]
fn highlight_viewport_lines(
    language_id: String,
    extension: Option<String>,
    lines: Vec<String>,
    state: State<'_, AppState>,
) -> Vec<Vec<StyledSpan>> {
    state
        .textmate
        .highlight_lines(&language_id, extension.as_deref(), &lines)
}

#[tauri::command]
async fn lsp_start_server(
    language_id: String,
    workspace_root: String,
    state: State<'_, AppState>,
    app: tauri::AppHandle,
) -> Result<bool, String> {
    let server_cfg = {
        let reg = state
            .languages
            .lock()
            .map_err(|_| "Language registry poisoned".to_string())?;
        let def = reg
            .get(&language_id)
            .ok_or_else(|| format!("Unknown language: {language_id}"))?;
        let cmd = def
            .lsp_command
            .clone()
            .ok_or_else(|| format!("No local LSP configured for {language_id}"))?;
        LanguageServerConfig {
            language_id: def.id.clone(),
            command: cmd,
            args: def.lsp_args.clone(),
            formatter_command: def.formatter_command.clone(),
        }
    };

    let client = Arc::new(
        LspClient::spawn(&server_cfg, Path::new(&workspace_root))
            .await
            .map_err(|e| e.to_string())?,
    );

    let mut diag_rx = client.subscribe_diagnostics();
    let app_handle = app.clone();
    tokio::spawn(async move {
        while let Ok(payload) = diag_rx.recv().await {
            let _ = app_handle.emit("return://lsp-diagnostics", payload);
        }
    });

    state.lsp_clients.lock().await.insert(language_id, client);
    Ok(true)
}

#[tauri::command]
async fn lsp_request_completion(
    language_id: String,
    uri: String,
    line: u32,
    character: u32,
    state: State<'_, AppState>,
) -> Result<Value, String> {
    let client = state
        .lsp_clients
        .lock()
        .await
        .get(&language_id)
        .cloned()
        .ok_or_else(|| format!("LSP not running for {language_id}"))?;
    client
        .completion(&uri, line, character)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn lsp_request_hover(
    language_id: String,
    uri: String,
    line: u32,
    character: u32,
    state: State<'_, AppState>,
) -> Result<Value, String> {
    let client = state
        .lsp_clients
        .lock()
        .await
        .get(&language_id)
        .cloned()
        .ok_or_else(|| format!("LSP not running for {language_id}"))?;
    client
        .hover(&uri, line, character)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn lsp_request_signature_help(
    language_id: String,
    uri: String,
    line: u32,
    character: u32,
    state: State<'_, AppState>,
) -> Result<Value, String> {
    let client = state
        .lsp_clients
        .lock()
        .await
        .get(&language_id)
        .cloned()
        .ok_or_else(|| format!("LSP not running for {language_id}"))?;
    client
        .signature_help(&uri, line, character)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn lsp_goto_definition(
    language_id: String,
    uri: String,
    line: u32,
    character: u32,
    state: State<'_, AppState>,
) -> Result<Value, String> {
    let client = state
        .lsp_clients
        .lock()
        .await
        .get(&language_id)
        .cloned()
        .ok_or_else(|| format!("LSP not running for {language_id}"))?;
    client
        .goto_definition(&uri, line, character)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn lsp_find_references(
    language_id: String,
    uri: String,
    line: u32,
    character: u32,
    state: State<'_, AppState>,
) -> Result<Value, String> {
    let client = state
        .lsp_clients
        .lock()
        .await
        .get(&language_id)
        .cloned()
        .ok_or_else(|| format!("LSP not running for {language_id}"))?;
    client
        .references(&uri, line, character)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn lsp_rename_symbol(
    language_id: String,
    uri: String,
    line: u32,
    character: u32,
    new_name: String,
    state: State<'_, AppState>,
) -> Result<Value, String> {
    let client = state
        .lsp_clients
        .lock()
        .await
        .get(&language_id)
        .cloned()
        .ok_or_else(|| format!("LSP not running for {language_id}"))?;
    client
        .rename(&uri, line, character, &new_name)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn lsp_code_actions(
    language_id: String,
    uri: String,
    line: u32,
    character: u32,
    state: State<'_, AppState>,
) -> Result<Value, String> {
    let client = state
        .lsp_clients
        .lock()
        .await
        .get(&language_id)
        .cloned()
        .ok_or_else(|| format!("LSP not running for {language_id}"))?;
    client
        .code_actions(&uri, line, character)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn format_buffer_external(
    language_id: String,
    content: String,
    workspace_root: Option<String>,
    state: State<'_, AppState>,
) -> Result<String, String> {
    let (cmd, args) = {
        let reg = state
            .languages
            .lock()
            .map_err(|_| "Language registry poisoned".to_string())?;
        let def = reg
            .get(&language_id)
            .ok_or_else(|| format!("Unknown language: {language_id}"))?;
        let cmd = def
            .formatter_command
            .clone()
            .ok_or_else(|| format!("No external local formatter configured for {language_id}"))?;
        (cmd, def.formatter_args.clone())
    };
    run_local_formatter(&cmd, &args, workspace_root.as_deref().map(Path::new), &content)
        .await
        .map_err(|e| e.to_string())
}

// --- Phase 3: Local Git, Diff, PTY Terminal, Extism WASM Plugins & Tasks ---

#[tauri::command]
fn git_status(repo_root: String) -> Result<GitStatusSummary, String> {
    inspect_repo_status(Path::new(&repo_root)).map_err(|e| e.to_string())
}

#[tauri::command]
fn git_diff_texts(old_text: String, new_text: String) -> Vec<DiffLine> {
    compute_text_diff(&old_text, &new_text)
}

#[tauri::command]
fn git_blame(repo_root: String, relative_path: String) -> Result<Vec<BlameLine>, String> {
    git_blame_file(Path::new(&repo_root), &relative_path).map_err(|e| e.to_string())
}

#[tauri::command]
fn git_commit(repo_root: String, paths: Vec<String>, message: String) -> Result<String, String> {
    git_stage_and_commit(Path::new(&repo_root), &paths, &message).map_err(|e| e.to_string())
}

#[tauri::command]
fn terminal_spawn(
    cwd: String,
    cols: u16,
    rows: u16,
    state: State<'_, AppState>,
    app: tauri::AppHandle,
) -> Result<String, String> {
    state
        .terminals
        .spawn(Path::new(&cwd), cols, rows, move |chunk| {
            let _ = app.emit("return://terminal-data", chunk);
        })
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn terminal_write(
    session_id: String,
    data: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    state
        .terminals
        .write_input(&session_id, &data)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn terminal_resize(
    session_id: String,
    cols: u16,
    rows: u16,
    state: State<'_, AppState>,
) -> Result<(), String> {
    state
        .terminals
        .resize(&session_id, cols, rows)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn plugin_list(state: State<'_, AppState>) -> Result<Vec<PluginManifest>, String> {
    let guard = state
        .plugins
        .lock()
        .map_err(|_| "Plugin host lock poisoned".to_string())?;
    Ok(guard.list())
}

#[tauri::command]
fn plugin_invoke(
    plugin_id: String,
    function_name: String,
    input: String,
    state: State<'_, AppState>,
) -> Result<String, String> {
    let guard = state
        .plugins
        .lock()
        .map_err(|_| "Plugin host lock poisoned".to_string())?;
    guard
        .invoke(&plugin_id, &function_name, &input)
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn task_run(task: LocalTaskDefinition, cwd: String) -> Result<TaskOutput, String> {
    run_local_task(&task, Path::new(&cwd))
        .await
        .map_err(|e| e.to_string())
}

// --- Phase 9: Remote SSH/WSL, Schema Validation, Keyring Vault & Privacy Policy ---

#[tauri::command]
fn remote_parse_ssh_config(raw: String) -> Vec<SshHostEntry> {
    parse_ssh_config(&raw)
}

#[tauri::command]
fn remote_translate_wsl_path(input: String) -> Result<String, String> {
    if input.starts_with("/mnt/") {
        wsl_path_to_windows(&input).map_err(|e| e.to_string())
    } else {
        windows_path_to_wsl(&input).map_err(|e| e.to_string())
    }
}

#[tauri::command]
fn validate_document_schema(file_name: String, content: String) -> Vec<SchemaDiagnostic> {
    let lower = file_name.to_ascii_lowercase();
    if lower.ends_with(".yaml") || lower.ends_with(".yml") {
        validate_yaml_schema(&content)
    } else {
        validate_json_schema(&file_name, &content)
    }
}

#[tauri::command]
fn get_privacy_policy() -> PrivacyAndPlatformPolicy {
    let mut policy = PrivacyAndPlatformPolicy::default();
    policy.enforce_zero_telemetry();
    policy
}

#[tauri::command]
fn keyring_set_secret(
    account: String,
    secret: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    state
        .vault
        .lock()
        .map_err(|_| "Vault lock poisoned".to_string())?
        .set_secret(&account, &secret)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn keyring_list_accounts(state: State<'_, AppState>) -> Result<Vec<String>, String> {
    Ok(state
        .vault
        .lock()
        .map_err(|_| "Vault lock poisoned".to_string())?
        .list_accounts())
}

#[tauri::command]
fn keyring_delete_secret(account: String, state: State<'_, AppState>) -> Result<bool, String> {
    Ok(state
        .vault
        .lock()
        .map_err(|_| "Vault lock poisoned".to_string())?
        .delete_secret(&account))
}

// --- Platform Scope Override (Windows x64 & Linux x64 Only) Phase 1 IPC ---

#[tauri::command]
fn platform_inspect_path(raw: String, os: Option<TargetOs>) -> PlatformPathInfo {
    inspect_platform_path(&raw, os.unwrap_or_else(TargetOs::current))
}

#[tauri::command]
fn platform_get_dirs() -> Result<PlatformDirs, String> {
    PlatformDirs::resolve().map_err(|e| e.to_string())
}

#[tauri::command]
fn platform_keyring_status() -> KeyringBackendStatus {
    probe_os_keyring_status("return-editor")
}

#[tauri::command]
fn platform_linux_inotify_help() -> WatcherDiagnostic {
    linux_inotify_help()
}

#[tauri::command]
fn platform_detect_linux_de_conflicts(rules: Vec<KeybindingRule>) -> Vec<LinuxDeConflict> {
    detect_linux_de_conflicts(&rules)
}

// --- Phase 2: Language Runner Engine, Process Isolation, Shells & Deep WSL IPC ---

#[tauri::command]
fn runner_list_specs(state: State<'_, AppState>) -> Vec<LanguageRunnerSpec> {
    state.runners.specs().to_vec()
}

#[tauri::command]
fn runner_plan_file(
    file_path: String,
    language_id: Option<String>,
    content: String,
    target_os: Option<TargetOs>,
    wsl_distro: Option<String>,
    workspace_trusted: bool,
    state: State<'_, AppState>,
) -> Result<ResolvedRunPlan, String> {
    let os = target_os.unwrap_or_else(TargetOs::current);
    let linux_distro = detect_host_linux_distro();
    plan_file_run(
        &state.runners,
        &file_path,
        language_id.as_deref(),
        &content,
        os,
        wsl_distro.as_deref(),
        workspace_trusted,
        linux_distro.as_ref(),
    )
    .map_err(|e| e.to_string())
}

#[tauri::command]
fn runner_execute_step(
    program: String,
    args: Vec<String>,
    cwd: String,
    stdin_data: Option<String>,
    timeout_ms: Option<u64>,
    workspace_trusted: bool,
) -> Result<ProcessRunOutput, String> {
    let proc = ManagedProcess::spawn(&program, &args, Path::new(&cwd), workspace_trusted)
        .map_err(|e| e.to_string())?;
    proc.run_to_completion(
        stdin_data.as_deref(),
        Duration::from_millis(timeout_ms.unwrap_or(30_000)),
    )
    .map_err(|e| e.to_string())
}

#[tauri::command]
fn runner_probe_toolchain(binary: String, target_os: Option<TargetOs>) -> DetectedToolchain {
    resolve_toolchain_binary(&binary, target_os.unwrap_or_else(TargetOs::current))
}

#[tauri::command]
fn runner_parse_error_links(lines: Vec<String>) -> Vec<ClickableErrorLink> {
    parse_clickable_error_links(&lines)
}

#[tauri::command]
fn terminal_list_shell_profiles() -> Vec<ShellProfileDescriptor> {
    ShellProfileKind::all_descriptors()
}

#[tauri::command]
fn terminal_default_shell_profile() -> ShellProfileKind {
    ShellProfileKind::default_for_os(TargetOs::current())
}

#[tauri::command]
fn remote_parse_wsl_unc(raw_path: String) -> Result<WslUncPath, String> {
    parse_wsl_unc_path(&raw_path).map_err(|e| e.to_string())
}

// --- Phase 3: Bundled LSP Catalog & Language Support Matrix Harness IPC ---

#[tauri::command]
fn lsp_list_bundled_servers() -> Vec<BundledLspServer> {
    bundled_language_servers()
}

#[tauri::command]
fn runner_run_fixture_matrix(repo_root: String) -> Result<MatrixReport, String> {
    run_fixture_matrix(Path::new(&repo_root))
}

// --- Phase 4: Opt-In Sandboxing, Git Longpaths, DAP Adapters & Node Extension Bridge IPC ---

#[tauri::command]
fn sandbox_probe_capabilities(target_os: Option<TargetOs>) -> SandboxCapabilities {
    probe_sandbox_capabilities(target_os.unwrap_or_else(TargetOs::current))
}

#[tauri::command]
fn sandbox_wrap_command(
    program: String,
    args: Vec<String>,
    policy: SandboxPolicy,
    cache_dir: String,
) -> Result<SandboxedInvocation, String> {
    wrap_command_with_sandbox(&program, &args, &policy, &cache_dir)
}

#[tauri::command]
fn git_list_branches(repo_root: String) -> Result<Vec<String>, String> {
    LocalGitRepo::new(Path::new(&repo_root))
        .branches()
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn git_status_porcelain(repo_root: String) -> Result<String, String> {
    LocalGitRepo::new(Path::new(&repo_root))
        .status_porcelain()
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn dap_parse_launch_json(raw: String) -> Result<LaunchFile, String> {
    parse_launch_json(&raw).map_err(|e| e.to_string())
}

#[tauri::command]
fn dap_resolve_adapter(
    config: LaunchConfig,
    workspace_trusted: bool,
) -> Result<(String, Vec<String>), String> {
    resolve_launch_adapter(&config, workspace_trusted, cfg!(windows)).map_err(|e| e.to_string())
}

#[tauri::command]
fn ext_bridge_validate_config(config: NodeBridgeConfig) -> Result<Vec<String>, String> {
    build_isolated_node_args(&config).map_err(|e| e.to_string())
}

// --- Phase 5: Display Server (Wayland/X11), IME, AccessKit (UIA/AT-SPI) & Per-Format Updater IPC ---

#[tauri::command]
fn platform_display_and_a11y_status() -> DisplayAndA11yStatus {
    probe_display_and_a11y_status()
}

#[tauri::command]
fn updater_detect_format_plan(auto_update_opt_in: bool) -> UpdaterFormatPlan {
    build_updater_plan(auto_update_opt_in)
}

fn parse_cli_target(arg: &str) -> CliOpenPayload {
    let parts: Vec<&str> = arg.rsplitn(3, ':').collect();
    if parts.len() == 3 {
        if let (Ok(col), Ok(line)) = (parts[0].parse::<usize>(), parts[1].parse::<usize>()) {
            return CliOpenPayload {
                path: parts[2].to_string(),
                line: Some(line),
                col: Some(col),
            };
        }
    }
    if parts.len() >= 2 {
        if let Ok(line) = parts[0].parse::<usize>() {
            let prefix = arg.strip_suffix(&format!(":{line}")).unwrap_or(arg);
            return CliOpenPayload {
                path: prefix.to_string(),
                line: Some(line),
                col: None,
            };
        }
    }
    CliOpenPayload {
        path: PathBuf::from(arg).to_string_lossy().to_string(),
        line: None,
        col: None,
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let storage = LocalStorage::system_default().expect("failed to initialize local storage");
    let mut languages = LanguageRegistry::with_builtins();
    let mut plugins = WasmPluginHost::new();
    if let Some(cfg_dir) = storage.settings_path().parent() {
        let _ = languages.load_from_local_dir(&cfg_dir.join("languages"));
        let _ = plugins.load_from_local_dir(&cfg_dir.join("plugins"));
    }

    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_single_instance::init(|app, argv, _cwd| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.set_focus();
                if let Some(target) = argv.get(1) {
                    let payload = parse_cli_target(target);
                    let _ = window.emit("return://cli-open", payload);
                }
            }
        }))
        .manage(AppState {
            buffers: Mutex::new(HashMap::new()),
            storage,
            languages: Mutex::new(languages),
            textmate: TextMateFallbackEngine::new(),
            lsp_clients: tokio::sync::Mutex::new(HashMap::new()),
            plugins: Mutex::new(plugins),
            terminals: TerminalManager::new(),
            vault: Mutex::new(LocalCredentialVault::new("return-editor")),
            runners: RunnerRegistry::builtin().expect("failed to load embedded runners.toml"),
        })
        .invoke_handler(tauri::generate_handler![
            open_local_file,
            save_local_file,
            get_viewport,
            insert_text,
            undo_edit,
            redo_edit,
            find_in_open_buffer,
            search_local_workspace,
            list_local_directory,
            load_local_settings,
            save_local_settings,
            list_local_history,
            read_local_snapshot,
            save_local_session,
            load_local_session,
            list_languages,
            register_language_jsonc,
            highlight_viewport_lines,
            lsp_start_server,
            lsp_request_completion,
            lsp_request_hover,
            lsp_request_signature_help,
            lsp_goto_definition,
            lsp_find_references,
            lsp_rename_symbol,
            lsp_code_actions,
            format_buffer_external,
            git_status,
            git_diff_texts,
            git_blame,
            git_commit,
            terminal_spawn,
            terminal_write,
            terminal_resize,
            plugin_list,
            plugin_invoke,
            task_run,
            remote_parse_ssh_config,
            remote_translate_wsl_path,
            remote_parse_wsl_unc,
            validate_document_schema,
            get_privacy_policy,
            keyring_set_secret,
            keyring_list_accounts,
            keyring_delete_secret,
            platform_inspect_path,
            platform_get_dirs,
            platform_keyring_status,
            platform_linux_inotify_help,
            platform_detect_linux_de_conflicts,
            runner_list_specs,
            runner_plan_file,
            runner_execute_step,
            runner_probe_toolchain,
            runner_parse_error_links,
            runner_run_fixture_matrix,
            lsp_list_bundled_servers,
            terminal_list_shell_profiles,
            terminal_default_shell_profile,
            sandbox_probe_capabilities,
            sandbox_wrap_command,
            git_list_branches,
            git_status_porcelain,
            dap_parse_launch_json,
            dap_resolve_adapter,
            ext_bridge_validate_config,
            platform_display_and_a11y_status,
            updater_detect_format_plan,
        ])
        .run(tauri::generate_context!())
        .expect("error while running return desktop shell");
}
