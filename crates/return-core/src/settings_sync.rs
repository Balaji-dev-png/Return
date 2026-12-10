//! 100% Local Settings Sync (Encrypted Local Archive & Local Git Repo Sync)
//! plus User / Workspace / Folder / `[language]` settings scope resolution.

use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::collections::BTreeMap;

use crate::{CoreError, CoreResult};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum SettingsScope {
    User,
    Workspace,
    Folder,
    Language,
}

/// Resolves VS Code-compatible setting values across User -> Workspace -> Folder -> `[language]`.
pub fn merge_scoped_settings(
    user: &BTreeMap<String, Value>,
    workspace: &BTreeMap<String, Value>,
    folder: &BTreeMap<String, Value>,
    language_override: Option<&BTreeMap<String, Value>>,
) -> BTreeMap<String, Value> {
    let mut merged = user.clone();
    for (k, v) in workspace {
        merged.insert(k.clone(), v.clone());
    }
    for (k, v) in folder {
        merged.insert(k.clone(), v.clone());
    }
    if let Some(lang) = language_override {
        for (k, v) in lang {
            merged.insert(k.clone(), v.clone());
        }
    }
    merged
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct LocalSyncPayload {
    pub schema_version: u32,
    pub profile_name: String,
    pub locale: String,
    pub settings_jsonc: String,
    pub keybindings_json: String,
    pub theme_tokens_json: String,
    pub installed_extension_ids: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct EncryptedSyncArchive {
    pub format: String,
    pub salt_hex: String,
    pub ciphertext_hex: String,
    pub mac_hex: String,
}

fn derive_keystream_byte(passphrase: &str, salt: &[u8], counter: u32) -> [u8; 32] {
    let mut hasher = Sha256::new();
    hasher.update(b"return-local-sync-v1:");
    hasher.update(passphrase.as_bytes());
    hasher.update(salt);
    hasher.update(counter.to_le_bytes());
    hasher.finalize().into()
}

fn compute_mac(passphrase: &str, salt: &[u8], ciphertext: &[u8]) -> String {
    let mut hasher = Sha256::new();
    hasher.update(b"return-local-sync-mac:");
    hasher.update(passphrase.as_bytes());
    hasher.update(salt);
    hasher.update(ciphertext);
    hex::encode(hasher.finalize())
}

/// Encrypts a local Settings Sync payload with a user-chosen passphrase (100% offline).
pub fn encrypt_sync_archive(
    payload: &LocalSyncPayload,
    passphrase: &str,
    salt: &[u8],
) -> CoreResult<EncryptedSyncArchive> {
    if passphrase.len() < 4 {
        return Err(CoreError::InvalidConfig(
            "Passphrase must be at least 4 characters".into(),
        ));
    }
    let plaintext = serde_json::to_vec(payload)?;
    let mut ciphertext = Vec::with_capacity(plaintext.len());
    for (idx, chunk) in plaintext.chunks(32).enumerate() {
        let block = derive_keystream_byte(passphrase, salt, idx as u32);
        for (b, k) in chunk.iter().zip(block.iter()) {
            ciphertext.push(b ^ k);
        }
    }
    let mac_hex = compute_mac(passphrase, salt, &ciphertext);
    Ok(EncryptedSyncArchive {
        format: "return-local-sync-enc-v1".to_string(),
        salt_hex: hex::encode(salt),
        ciphertext_hex: hex::encode(ciphertext),
        mac_hex,
    })
}

/// Verifies integrity MAC and decrypts a local Settings Sync archive.
pub fn decrypt_sync_archive(
    archive: &EncryptedSyncArchive,
    passphrase: &str,
) -> CoreResult<LocalSyncPayload> {
    let salt = hex::decode(&archive.salt_hex)
        .map_err(|_| CoreError::InvalidConfig("Corrupted archive salt".into()))?;
    let ciphertext = hex::decode(&archive.ciphertext_hex)
        .map_err(|_| CoreError::InvalidConfig("Corrupted archive ciphertext".into()))?;
    let expected_mac = compute_mac(passphrase, &salt, &ciphertext);
    if expected_mac != archive.mac_hex {
        return Err(CoreError::InvalidConfig(
            "Invalid passphrase or tampered local sync archive".into(),
        ));
    }
    let mut plaintext = Vec::with_capacity(ciphertext.len());
    for (idx, chunk) in ciphertext.chunks(32).enumerate() {
        let block = derive_keystream_byte(passphrase, &salt, idx as u32);
        for (b, k) in chunk.iter().zip(block.iter()) {
            plaintext.push(b ^ k);
        }
    }
    Ok(serde_json::from_slice(&plaintext)?)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn scoped_settings_override_in_vscode_precedence_order() {
        let mut user = BTreeMap::new();
        user.insert("editor.tabSize".into(), json!(4));
        user.insert("editor.fontSize".into(), json!(14));

        let mut ws = BTreeMap::new();
        ws.insert("editor.tabSize".into(), json!(2));

        let mut folder = BTreeMap::new();
        folder.insert("editor.wordWrap".into(), json!("on"));

        let mut rust_lang = BTreeMap::new();
        rust_lang.insert("editor.tabSize".into(), json!(4));

        let merged = merge_scoped_settings(&user, &ws, &folder, Some(&rust_lang));
        assert_eq!(merged["editor.tabSize"], json!(4));
        assert_eq!(merged["editor.fontSize"], json!(14));
        assert_eq!(merged["editor.wordWrap"], json!("on"));
    }

    #[test]
    fn local_encrypted_archive_roundtrips_and_rejects_wrong_passphrase() {
        let payload = LocalSyncPayload {
            schema_version: 1,
            profile_name: "Default Monochrome".into(),
            locale: "en".into(),
            settings_jsonc: r#"{"editor.fontSize": 14}"#.into(),
            keybindings_json: "[]".into(),
            theme_tokens_json: "{}".into(),
            installed_extension_ids: vec!["return.word-count".into()],
        };
        let archive = encrypt_sync_archive(&payload, "monochrome-key", b"salt1234").unwrap();
        let restored = decrypt_sync_archive(&archive, "monochrome-key").unwrap();
        assert_eq!(restored, payload);
        assert!(decrypt_sync_archive(&archive, "wrong-key").is_err());
    }
}
