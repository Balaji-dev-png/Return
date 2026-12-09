use crate::config::{parse_settings_jsonc, EditorSettings};
use crate::error::{CoreError, CoreResult};
use chrono::{DateTime, Utc};
use directories::ProjectDirs;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct LocalHistoryEntry {
    pub id: String,
    pub file_path: PathBuf,
    pub content_hash: String,
    pub timestamp: DateTime<Utc>,
    pub byte_len: usize,
    pub label: String,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct SessionManifest {
    pub open_files: Vec<PathBuf>,
    pub active_file: Option<PathBuf>,
    pub recent_files: Vec<PathBuf>,
    pub split_enabled: bool,
}

/// Manages 100% local on-disk persistence (Linux XDG / Windows %APPDATA%).
/// Never communicates over the network.
#[derive(Debug, Clone)]
pub struct LocalStorage {
    config_dir: PathBuf,
    data_dir: PathBuf,
}

impl LocalStorage {
    /// Initializes storage inside native OS user directories.
    pub fn system_default() -> CoreResult<Self> {
        let dirs = ProjectDirs::from("dev", "return-editor", "return")
            .ok_or(CoreError::StorageUnavailable)?;
        Self::with_dirs(
            dirs.config_dir().to_path_buf(),
            dirs.data_local_dir().to_path_buf(),
        )
    }

    /// Initializes storage inside explicit local directories (used for portable mode & tests).
    pub fn with_dirs(config_dir: PathBuf, data_dir: PathBuf) -> CoreResult<Self> {
        fs::create_dir_all(&config_dir)?;
        fs::create_dir_all(data_dir.join("history"))?;
        fs::create_dir_all(data_dir.join("recovery"))?;
        Ok(Self {
            config_dir,
            data_dir,
        })
    }

    pub fn settings_path(&self) -> PathBuf {
        self.config_dir.join("settings.jsonc")
    }

    pub fn session_path(&self) -> PathBuf {
        self.data_dir.join("session.json")
    }

    pub fn load_settings(&self) -> CoreResult<EditorSettings> {
        let path = self.settings_path();
        if !path.exists() {
            return Ok(EditorSettings::default());
        }
        let raw = fs::read_to_string(path)?;
        parse_settings_jsonc(&raw)
    }

    pub fn save_settings_raw(&self, raw_jsonc: &str) -> CoreResult<EditorSettings> {
        let validated = parse_settings_jsonc(raw_jsonc)?;
        atomic_write(&self.settings_path(), raw_jsonc.as_bytes())?;
        Ok(validated)
    }

    pub fn save_session(&self, session: &SessionManifest) -> CoreResult<()> {
        let payload = serde_json::to_vec_pretty(session)?;
        atomic_write(&self.session_path(), &payload)
    }

    pub fn load_session(&self) -> CoreResult<SessionManifest> {
        let path = self.session_path();
        if !path.exists() {
            return Ok(SessionManifest::default());
        }
        let bytes = fs::read(path)?;
        Ok(serde_json::from_slice(&bytes)?)
    }

    /// Saves an immutable local file history snapshot on disk.
    pub fn save_history_snapshot(
        &self,
        file_path: &Path,
        content: &str,
        label: impl Into<String>,
    ) -> CoreResult<LocalHistoryEntry> {
        let path_key = hash_hex(file_path.to_string_lossy().as_bytes());
        let content_hash = hash_hex(content.as_bytes());
        let dir = self.data_dir.join("history").join(&path_key);
        fs::create_dir_all(&dir)?;

        let timestamp = Utc::now();
        let id = format!("{}-{}", timestamp.timestamp_millis(), &content_hash[..8]);
        let blob_path = dir.join(format!("{}.snap", id));
        atomic_write(&blob_path, content.as_bytes())?;

        let entry = LocalHistoryEntry {
            id,
            file_path: file_path.to_path_buf(),
            content_hash,
            timestamp,
            byte_len: content.len(),
            label: label.into(),
        };

        let index_path = dir.join("index.json");
        let mut entries = self.list_history(file_path)?;
        entries.insert(0, entry.clone());
        entries.truncate(50);
        atomic_write(&index_path, &serde_json::to_vec_pretty(&entries)?)?;

        Ok(entry)
    }

    pub fn list_history(&self, file_path: &Path) -> CoreResult<Vec<LocalHistoryEntry>> {
        let path_key = hash_hex(file_path.to_string_lossy().as_bytes());
        let index_path = self.data_dir.join("history").join(path_key).join("index.json");
        if !index_path.exists() {
            return Ok(Vec::new());
        }
        let bytes = fs::read(index_path)?;
        Ok(serde_json::from_slice(&bytes)?)
    }

    pub fn read_history_snapshot(&self, file_path: &Path, snapshot_id: &str) -> CoreResult<String> {
        let path_key = hash_hex(file_path.to_string_lossy().as_bytes());
        let blob_path = self
            .data_dir
            .join("history")
            .join(path_key)
            .join(format!("{}.snap", snapshot_id));
        if !blob_path.exists() {
            return Err(CoreError::SnapshotNotFound(snapshot_id.to_string()));
        }
        Ok(fs::read_to_string(blob_path)?)
    }

    /// Writes a crash-recovery snapshot of an unsaved buffer to the local recovery directory.
    pub fn write_recovery_wal(&self, buffer_id: &str, content: &str) -> CoreResult<PathBuf> {
        let path = self.data_dir.join("recovery").join(format!("{}.wal", buffer_id));
        atomic_write(&path, content.as_bytes())?;
        Ok(path)
    }

    pub fn read_recovery_wal(&self, buffer_id: &str) -> CoreResult<Option<String>> {
        let path = self.data_dir.join("recovery").join(format!("{}.wal", buffer_id));
        if !path.exists() {
            return Ok(None);
        }
        Ok(Some(fs::read_to_string(path)?))
    }

    pub fn clear_recovery_wal(&self, buffer_id: &str) -> CoreResult<()> {
        let path = self.data_dir.join("recovery").join(format!("{}.wal", buffer_id));
        if path.exists() {
            fs::remove_file(path)?;
        }
        Ok(())
    }
}

/// Crash-safe atomic local file replacement via temporary sibling + rename.
pub fn atomic_write(path: &Path, bytes: &[u8]) -> CoreResult<()> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    let tmp = path.with_extension("tmp.return");
    {
        let mut f = fs::File::create(&tmp)?;
        f.write_all(bytes)?;
        f.sync_all()?;
    }
    fs::rename(&tmp, path)?;
    Ok(())
}

fn hash_hex(bytes: &[u8]) -> String {
    let mut hasher = Sha256::new();
    hasher.update(bytes);
    hex::encode(hasher.finalize())
}
