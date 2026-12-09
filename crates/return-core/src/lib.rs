//! `return-core`: Modular, 100% local-first text engine for the `return` code editor.

pub mod buffer;
pub mod config;
pub mod error;
pub mod search;
pub mod selection;
pub mod storage;
pub mod undo;

pub use buffer::{
    auto_close_pair, BufferMetadata, DocumentBuffer, FoldRegion, LineEnding, TextEncoding,
    ViewportLine, ViewportSlice,
};
pub use config::{parse_settings_jsonc, resolve_editorconfig, EditorSettings, ThemeMode};
pub use error::{CoreError, CoreResult};
pub use search::{
    find_in_buffer, fuzzy_rank_paths, search_workspace, BufferMatch, SearchQuery, WorkspaceMatch,
};
pub use selection::{Position, Selection, SelectionSet};
pub use storage::{atomic_write, LocalHistoryEntry, LocalStorage, SessionManifest};
pub use undo::{TextDelta, Transaction, UndoNode, UndoTree};
