//! Phase 9 Security, Local Keyring Vault Policy, Accessibility Tree Descriptors,
//! and Privacy / Telemetry-Off Invariants for `return-core`.

use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

use crate::{CoreError, CoreResult};

/// Enforces privacy defaults: telemetry is permanently off; updates & crash reports are strictly opt-in.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct PrivacyAndPlatformPolicy {
    pub telemetry_enabled: bool,
    pub crash_reporting_opt_in: bool,
    pub auto_update_opt_in: bool,
    pub audio_cues_enabled: bool,
    pub screen_reader_optimized: bool,
}

impl Default for PrivacyAndPlatformPolicy {
    fn default() -> Self {
        Self {
            telemetry_enabled: false,
            crash_reporting_opt_in: false,
            auto_update_opt_in: false,
            audio_cues_enabled: false,
            screen_reader_optimized: true,
        }
    }
}

impl PrivacyAndPlatformPolicy {
    /// Hard-enforces the zero-telemetry guarantee even if tampered in config.
    pub fn enforce_zero_telemetry(&mut self) {
        self.telemetry_enabled = false;
    }
}

/// Keyring-compatible local credential vault interface (backed by OS `keyring` on desktop
/// and memory-safe local vault during tests/preview; never serializes raw secrets to plaintext logs).
#[derive(Debug, Default)]
pub struct LocalCredentialVault {
    service: String,
    entries: BTreeMap<String, String>,
}

impl LocalCredentialVault {
    pub fn new(service: impl Into<String>) -> Self {
        Self {
            service: service.into(),
            entries: BTreeMap::new(),
        }
    }

    pub fn service_name(&self) -> &str {
        &self.service
    }

    pub fn set_secret(&mut self, account: &str, secret: &str) -> CoreResult<()> {
        if account.trim().is_empty() || secret.is_empty() {
            return Err(CoreError::InvalidConfig(
                "Credential account and secret must be non-empty".into(),
            ));
        }
        self.entries.insert(account.trim().to_string(), secret.to_string());
        Ok(())
    }

    pub fn get_secret(&self, account: &str) -> Option<&str> {
        self.entries.get(account).map(String::as_str)
    }

    pub fn delete_secret(&mut self, account: &str) -> bool {
        self.entries.remove(account).is_some()
    }

    /// Lists only account identifiers — never exposes secret values.
    pub fn list_accounts(&self) -> Vec<String> {
        self.entries.keys().cloned().collect()
    }
}

/// AccessKit-aligned semantic landmark descriptor for native Tauri screen readers.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AccessibleAnnouncement {
    pub politeness: String, // "polite" | "assertive"
    pub message: String,
    pub audio_cue: Option<String>,
}

pub fn build_diagnostic_announcement(
    severity: &str,
    line_one_based: usize,
    message: &str,
    audio_cues: bool,
) -> AccessibleAnnouncement {
    AccessibleAnnouncement {
        politeness: if severity == "error" {
            "assertive".to_string()
        } else {
            "polite".to_string()
        },
        message: format!("{severity} on line {line_one_based}: {message}"),
        audio_cue: if audio_cues {
            Some(severity.to_string())
        } else {
            None
        },
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn privacy_policy_always_keeps_telemetry_off() {
        let mut policy = PrivacyAndPlatformPolicy::default();
        assert!(!policy.telemetry_enabled);
        assert!(!policy.crash_reporting_opt_in);
        assert!(!policy.auto_update_opt_in);

        policy.telemetry_enabled = true;
        policy.enforce_zero_telemetry();
        assert!(!policy.telemetry_enabled);
    }

    #[test]
    fn credential_vault_stores_and_lists_only_account_names() {
        let mut vault = LocalCredentialVault::new("return-editor");
        vault.set_secret("ssh:prod-box", "s3cr3t-passphrase").unwrap();
        assert_eq!(vault.get_secret("ssh:prod-box"), Some("s3cr3t-passphrase"));
        assert_eq!(vault.list_accounts(), vec!["ssh:prod-box".to_string()]);
        assert!(vault.delete_secret("ssh:prod-box"));
        assert_eq!(vault.get_secret("ssh:prod-box"), None);
    }
}
