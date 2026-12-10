//! `return-core`: Modular, 100% local-first text engine for the `return` code editor.

pub mod buffer;
pub mod config;
pub mod error;
pub mod keybindings;
pub mod search;
pub mod security;
pub mod selection;
pub mod settings_sync;
pub mod phase5_editor;
pub mod phase6_search;
pub mod platform;
pub mod storage;
pub mod undo;
pub mod watcher;
pub mod workbench;

pub use buffer::{
    auto_close_pair, BufferMetadata, DocumentBuffer, FoldRegion, LineEnding, TextEncoding,
    ViewportLine, ViewportSlice,
};
pub use config::{parse_settings_jsonc, resolve_editorconfig, EditorSettings, ThemeMode};
pub use error::{CoreError, CoreResult};
pub use keybindings::{
    detect_linux_de_conflicts, evaluate_when_clause, normalize_ctrl_chord, preset_keybindings,
    KeybindingRule, KeymapPreset, LinuxDeConflict, WhenContext,
};
pub use platform::{
    atomic_write_with_lock_retry, ensure_windows_long_path, find_windows_reserved_name,
    inspect_platform_path, probe_os_keyring_status, resolve_symlink_safely, DefaultEolPolicy,
    KeyringBackendStatus, PlatformDirs, PlatformPathInfo, TargetOs,
};
pub use watcher::{classify_watcher_error, linux_inotify_help, WatcherDiagnostic, WorkspaceWatcher};
pub use settings_sync::{
    decrypt_sync_archive, encrypt_sync_archive, merge_scoped_settings, EncryptedSyncArchive,
    LocalSyncPayload, SettingsScope,
};
pub use phase5_editor::{
    decode_with_encoding, detect_indentation, expand_snippet_template, format_hex_dump,
    parse_merge_conflicts, resolve_merge_conflict, trim_trailing_whitespace, BookmarkStore,
    ConflictResolution, HexDumpRow, IndentationGuess, MergeConflict,
};
pub use phase6_search::{
    build_call_hierarchy, build_type_hierarchy, preserve_case_replace, CallHierarchyResult,
    HierarchyNode, ReplacePreviewHunk, TypeHierarchyResult,
};
pub use search::{
    find_in_buffer, fuzzy_rank_paths, search_workspace, BufferMatch, SearchQuery, WorkspaceMatch,
};
pub use security::{
    build_diagnostic_announcement, AccessibleAnnouncement, LocalCredentialVault,
    PrivacyAndPlatformPolicy,
};
pub use selection::{Position, Selection, SelectionSet};
pub use storage::{atomic_write, LocalHistoryEntry, LocalStorage, SessionManifest};
pub use undo::{TextDelta, Transaction, UndoNode, UndoTree};
pub use workbench::{
    move_tab_between_groups, EditorGridLayout, EditorGroupState, EditorTabEntry,
    MultiRootWorkspace, RestrictedAction, WorkbenchProfile, WorkspaceFolder, WorkspaceTrustStore,
};
