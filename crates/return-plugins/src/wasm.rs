use crate::{PluginCapabilities, PluginError, PluginManifest, PluginResult};
use extism::{Manifest, Plugin, Wasm};
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};

/// Manages locally installed Extism/Wasmtime sandboxed WASM plugins.
/// Enforces strict local-only execution: network access (`allowed_hosts`) is
/// empty/denied by default, and filesystem paths are not mounted unless explicitly granted.
pub struct WasmPluginHost {
    manifests: HashMap<String, (PluginManifest, PathBuf)>,
}

impl Default for WasmPluginHost {
    fn default() -> Self {
        Self::new()
    }
}

impl WasmPluginHost {
    pub fn new() -> Self {
        Self {
            manifests: HashMap::new(),
        }
    }

    /// Scans a local directory (`~/.local/share/return/plugins`) for plugin manifests.
    pub fn load_from_local_dir(&mut self, dir: &Path) -> PluginResult<usize> {
        if !dir.exists() {
            return Ok(0);
        }
        let mut count = 0usize;
        for entry in fs::read_dir(dir)?.flatten() {
            let folder = entry.path();
            if !folder.is_dir() {
                continue;
            }
            let manifest_path = folder.join("manifest.json");
            if !manifest_path.exists() {
                continue;
            }
            let raw = fs::read_to_string(&manifest_path)?;
            let mut manifest: PluginManifest = serde_json::from_str(&raw)?;
            // Enforce default-deny network unless explicitly opted in.
            if !manifest.capabilities.allow_network {
                manifest.capabilities.allow_network = false;
            }
            let wasm_path = folder.join(&manifest.wasm_entry);
            self.manifests
                .insert(manifest.id.clone(), (manifest, wasm_path));
            count += 1;
        }
        Ok(count)
    }

    pub fn register_manifest(&mut self, manifest: PluginManifest, wasm_path: PathBuf) {
        self.manifests.insert(manifest.id.clone(), (manifest, wasm_path));
    }

    pub fn list(&self) -> Vec<PluginManifest> {
        let mut list: Vec<_> = self.manifests.values().map(|(m, _)| m.clone()).collect();
        list.sort_by(|a, b| a.id.cmp(&b.id));
        list
    }

    /// Invokes a named export inside a sandboxed Extism/Wasmtime instance.
    pub fn invoke(&self, plugin_id: &str, function_name: &str, input: &str) -> PluginResult<String> {
        let (manifest, wasm_path) = self
            .manifests
            .get(plugin_id)
            .ok_or_else(|| PluginError::NotFound(plugin_id.to_string()))?;

        validate_capabilities(&manifest.capabilities)?;

        let wasm = Wasm::file(wasm_path);
        // Zero allowed_hosts guarantees strict offline/local sandbox isolation.
        let extism_manifest = Manifest::new([wasm]).with_timeout(std::time::Duration::from_secs(5));
        let mut plugin = Plugin::new(&extism_manifest, [], true)
            .map_err(|e| PluginError::Wasm(e.to_string()))?;

        let output = plugin
            .call::<&str, String>(function_name, input)
            .map_err(|e| PluginError::Wasm(e.to_string()))?;
        Ok(output)
    }
}

pub fn validate_capabilities(caps: &PluginCapabilities) -> PluginResult<()> {
    if caps.allow_network {
        return Err(PluginError::CapabilityDenied(
            "Outbound network access is disabled under return's 100% local execution policy".into(),
        ));
    }
    Ok(())
}
