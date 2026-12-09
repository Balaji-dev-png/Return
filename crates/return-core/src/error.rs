use thiserror::Error;

#[derive(Debug, Error)]
pub enum CoreError {
    #[error("I/O error: {0}")]
    Io(#[from] std::io::Error),

    #[error("JSON/JSONC parse error: {0}")]
    Jsonc(String),

    #[error("Serialization error: {0}")]
    Serde(#[from] serde_json::Error),

    #[error("Invalid regular expression: {0}")]
    Regex(#[from] regex::Error),

    #[error("Buffer offset out of bounds: {offset} (len {len})")]
    OutOfBounds { offset: usize, len: usize },

    #[error("Operation unavailable in read-only large-file mmap mode")]
    ReadOnlyLargeFile,

    #[error("Local storage directory unavailable on this platform")]
    StorageUnavailable,

    #[error("Snapshot not found: {0}")]
    SnapshotNotFound(String),
}

pub type CoreResult<T> = Result<T, CoreError>;
