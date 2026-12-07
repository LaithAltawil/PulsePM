use std::path::{Path, PathBuf};

use crate::models::PluginManifest;

pub fn default_plugins_dir() -> PathBuf {
    dirs::home_dir()
        .map(|h| h.join(".pms").join("plugins"))
        .unwrap_or_else(|| PathBuf::from("plugins"))
}

pub fn is_safe_plugin_id(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 48
        && id
            .bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'_' || b == b'-')
}

pub fn is_safe_plugin_file(file: &str) -> bool {
    !file.is_empty()
        && !file.contains('/')
        && !file.contains('\\')
        && !file.contains("..")
        && !file.contains('\0')
        && (file.ends_with(".js") || file.ends_with(".css") || file.ends_with(".json"))
}

pub fn discover_plugins(dir: &Path) -> Vec<PluginManifest> {
    if !dir.is_dir() {
        return Vec::new();
    }

    let entries = match std::fs::read_dir(dir) {
        Ok(entries) => entries,
        Err(err) => {
            tracing::warn!("Failed to read plugins directory {}: {}", dir.display(), err);
            return Vec::new();
        }
    };

    let mut manifests = Vec::new();
    for entry in entries.flatten() {
        let path = entry.path();
        if !path.is_dir() {
            continue;
        }
        let Some(folder_name) = path
            .file_name()
            .and_then(|s| s.to_str())
            .map(str::to_string)
        else {
            continue;
        };
        if !is_safe_plugin_id(&folder_name) {
            tracing::warn!(
                "Skipping plugin directory with unsafe id '{}': {}",
                folder_name,
                path.display()
            );
            continue;
        }

        let manifest_path = path.join("manifest.json");
        if !manifest_path.is_file() {
            continue;
        }

        let raw = match std::fs::read_to_string(&manifest_path) {
            Ok(raw) => raw,
            Err(err) => {
                tracing::warn!(
                    "Failed to read plugin manifest {}: {}",
                    manifest_path.display(),
                    err
                );
                continue;
            }
        };

        let mut manifest_val: serde_json::Value = match serde_json::from_str(&raw) {
            Ok(v) => v,
            Err(err) => {
                tracing::warn!(
                    "Invalid JSON in plugin manifest {}: {}",
                    manifest_path.display(),
                    err
                );
                continue;
            }
        };
        if let Some(obj) = manifest_val.as_object_mut() {
            if !obj.contains_key("id") || obj.get("id").is_some_and(|v| v.is_null()) {
                obj.insert(
                    "id".to_string(),
                    serde_json::Value::String(folder_name.clone()),
                );
            }
        }

        let mut manifest: PluginManifest = match serde_json::from_value(manifest_val) {
            Ok(m) => m,
            Err(err) => {
                tracing::warn!(
                    "Invalid plugin manifest {}: {}",
                    manifest_path.display(),
                    err
                );
                continue;
            }
        };

        if manifest.name.trim().is_empty() {
            tracing::warn!(
                "Plugin manifest {} has an empty name; skipping",
                manifest_path.display()
            );
            continue;
        }

        if let Some(ref entry_file) = manifest.entry {
            if !is_safe_plugin_file(entry_file) {
                tracing::warn!(
                    "Plugin '{}' has unsafe entry filename '{}'; skipping",
                    folder_name,
                    entry_file
                );
                continue;
            }
        }

        if let Some(ref css_file) = manifest.css {
            if !is_safe_plugin_file(css_file) {
                tracing::warn!(
                    "Plugin '{}' has unsafe css filename '{}'; skipping",
                    folder_name,
                    css_file
                );
                continue;
            }
        }

        manifest.id = folder_name;
        manifests.push(manifest);
    }

    manifests.sort_by(|a, b| {
        a.name
            .to_ascii_lowercase()
            .cmp(&b.name.to_ascii_lowercase())
            .then_with(|| a.name.cmp(&b.name))
            .then_with(|| a.id.cmp(&b.id))
    });
    manifests
}

pub fn resolve_plugin_asset(dir: &Path, id: &str, file: &str) -> Option<PathBuf> {
    if !is_safe_plugin_id(id) || !is_safe_plugin_file(file) {
        return None;
    }
    let canon_dir = std::fs::canonicalize(dir).ok()?;
    let candidate = dir.join(id).join(file);
    let canon_file = std::fs::canonicalize(&candidate).ok()?;
    if !canon_file.starts_with(&canon_dir) || !canon_file.is_file() {
        return None;
    }
    Some(canon_file)
}
