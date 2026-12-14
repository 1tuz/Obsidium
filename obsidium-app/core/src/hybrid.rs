//! Optional local retrieval. Only registered vaults can reach the user-installed worker.
mod worker;

use crate::settings::models::SearchIndexSettings;
use serde::Deserialize;
use serde_json::json;
use std::collections::HashMap;
use std::path::Path;

#[derive(Deserialize)]
pub struct Fragment {
    pub path: String,
    pub title: String,
    pub text: String,
    pub start: usize,
    pub end: usize,
}

#[derive(Deserialize)]
pub struct HybridHit {
    #[serde(flatten)]
    pub fragment: Fragment,
    pub before: Option<Fragment>,
    pub after: Option<Fragment>,
}

impl std::ops::Deref for HybridHit {
    type Target = Fragment;
    fn deref(&self) -> &Self::Target {
        &self.fragment
    }
}

fn allowed(path: &str, folders: &[String]) -> bool {
    let Some((folder, _)) = path.split_once('/') else {
        return false;
    };
    folders.iter().any(|f| f == folder)
        && !path.contains('\\')
        && path.to_ascii_lowercase().ends_with(".md")
        && path
            .split('/')
            .all(|s| !s.is_empty() && !s.starts_with('.') && !s.eq_ignore_ascii_case("agent-rules"))
}

pub fn retrieve(
    root: &Path,
    query: &str,
    folder: Option<&str>,
    tags: &[String],
    limit: usize,
    settings: &SearchIndexSettings,
    reindex: bool,
) -> Result<Vec<HybridHit>, String> {
    if !settings.hybrid_enabled {
        return Err("disabled".into());
    }
    if query.encode_utf16().count() > 512 || (query.trim().is_empty() && !reindex) {
        return Err("invalid_request".into());
    }
    let dir = std::env::var_os("HOME")
        .map(std::path::PathBuf::from)
        .ok_or("unavailable")?
        .join(".local/share/obsidium/hybrid");
    let root = root.canonicalize().map_err(|_| "not_allowed")?;
    let registry = std::fs::read(dir.join("workspaces.json")).map_err(|_| "not_allowed")?;
    let mut entries: HashMap<String, Vec<String>> =
        serde_json::from_slice(&registry).map_err(|_| "not_allowed")?;
    let folders = entries
        .remove(root.to_str().ok_or("not_allowed")?)
        .filter(|f| !f.is_empty())
        .ok_or("not_allowed")?;
    let limit = limit.clamp(1, 16);
    let mut hits = worker::request(
        &dir,
        json!({
            "root":root, "query":query, "folder":folder, "tags":tags, "limit":limit,
            "autoIndex":settings.hybrid_auto_index, "idleSeconds":settings.hybrid_idle_seconds.clamp(5,600),
            "reindex":reindex,
        }),
    )?;
    hits.truncate(limit);
    hits.retain_mut(|hit| {
        let path = &hit.fragment.path;
        if !allowed(path, &folders) {
            return false;
        }
        for neighbor in [&mut hit.before, &mut hit.after] {
            if neighbor.as_ref().is_some_and(|n| n.path != *path) {
                *neighbor = None;
            }
        }
        true
    });
    Ok(hits)
}

/// Weighted reciprocal rank fusion. Preserve first occurrence on tied scores.
pub fn fuse(worker: &[String], native: &[String]) -> (Vec<String>, HashMap<String, f64>) {
    let mut scores = HashMap::new();
    let mut paths = Vec::new();
    for (list, weight) in [(worker, 2.0), (native, 1.0)] {
        for (index, path) in list.iter().take(16).enumerate() {
            if list[..index].contains(path) {
                continue;
            }
            let score = scores.entry(path.clone()).or_insert_with(|| {
                paths.push(path.clone());
                0.0
            });
            *score += weight / (6 + index) as f64;
        }
    }
    paths.sort_by(|a, b| scores[b].total_cmp(&scores[a]));
    paths.extend(
        native
            .iter()
            .skip(16)
            .filter(|p| !scores.contains_key(*p))
            .cloned(),
    );
    (paths, scores)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn hybrid_fusion_preserves_singletons_and_rewards_agreement() {
        let worker = ["a", "b", "a", "c"].map(String::from);
        let native = ["b", "d"].map(String::from);
        assert_eq!(fuse(&worker, &native).0, ["b", "a", "c", "d"]);
        assert_eq!(fuse(&[], &native).0, native);
    }
    #[test]
    fn hybrid_scope_rejects_traversal_and_private_notes() {
        let folders = [String::from("Notes")];
        assert!(allowed("Notes/sub/t.md", &folders));
        for path in [
            "Notes/../other.md",
            "Notes/.hidden.md",
            "Notes/agent-rules/a.md",
            "Notes/a.txt",
            "More/b.md",
            "/Notes/a.md",
        ] {
            assert!(!allowed(path, &folders));
        }
    }
    #[test]
    fn hybrid_is_opt_in() {
        assert_eq!(
            retrieve(
                Path::new("."),
                "test",
                None,
                &[],
                4,
                &SearchIndexSettings::default(),
                false
            )
            .err()
            .as_deref(),
            Some("disabled")
        );
    }
}
