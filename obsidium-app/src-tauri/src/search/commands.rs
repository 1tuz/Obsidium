use super::bases::{BaseEvaluation, BaseQuery};
use super::dataview::QueryOutput;
use super::error::SearchError;
use super::fields::NoteFields;
use super::models::{
    Backlink, NoteSuggestion, OutgoingLink, SearchIndexStatus, SearchResponse, SearchResult,
    WikiLinkResolution,
};
use super::CalendarEvent;
use crate::app_core::Core;
use crate::blocking::run_blocking;
use crate::files::error::FileCommandError;
use obsidium_core::search::activity::{ActivityMeasure, ActivityNote};
use serde::Serialize;
use std::sync::Arc;
use tauri::State;

#[tauri::command]
pub async fn prepare_search_index(
    core: State<'_, Arc<Core>>,
    workspace_path: String,
) -> Result<SearchIndexStatus, SearchError> {
    let core = Arc::clone(&core);
    run_blocking(move || {
        let workspace_path = core.access.check_root(&workspace_path)?;
        if let Err(error) = core.watcher.watch(&workspace_path) {
            eprintln!(
                "[obsidium:watch] наблюдение за базой не запущено: {error}. \
                 Внешние правки будут подтягиваться при возврате фокуса в окно."
            );
        }
        core.search.prepare(&workspace_path.to_string_lossy())
    })
    .await
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GuiSearchResponse {
    #[serde(flatten)]
    response: SearchResponse,
    #[serde(skip_serializing_if = "Option::is_none")]
    hybrid_fallback: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    hybrid_status: Option<&'static str>,
}

#[tauri::command]
pub async fn search_knowledge_base(
    core: State<'_, Arc<Core>>,
    workspace_path: String,
    query: String,
    limit: Option<usize>,
    reindex: Option<bool>,
) -> Result<GuiSearchResponse, SearchError> {
    let service = core.search.clone();
    let settings = core.settings.get_config().search;
    let core = Arc::clone(&core);
    run_blocking(move || {
        let root = core.access.check_root(&workspace_path)?;
        let mut response = service.search(&root.to_string_lossy(), &query, limit, &settings)?;
        if !settings.hybrid_enabled {
            return Ok(GuiSearchResponse {
                response,
                hybrid_fallback: None,
                hybrid_status: None,
            });
        }
        let filters = obsidium_core::search::query::parse_query(&query).filters;
        if !reindex.unwrap_or(false)
            && (!filters.tags.is_empty()
                || !filters.titles.is_empty()
                || !filters.folders.is_empty()
                || !filters.extensions.is_empty()
                || !filters.sections.is_empty()
                || !filters.blocks.is_empty())
        {
            return Ok(GuiSearchResponse {
                response,
                hybrid_fallback: None,
                hybrid_status: None,
            });
        }
        let hits = match obsidium_core::hybrid::retrieve(
            &root,
            &query,
            None,
            &[],
            16,
            &settings,
            reindex.unwrap_or(false),
        ) {
            Ok(hits) => hits,
            Err(error) => {
                let status = if reindex.unwrap_or(false) {
                    Some(match error.as_str() {
                        "indexing" => "indexing",
                        "not_allowed" => "not_allowed",
                        _ => "error",
                    })
                } else {
                    None
                };
                return Ok(GuiSearchResponse {
                    response,
                    hybrid_fallback: Some(true),
                    hybrid_status: status,
                });
            }
        };
        let root = match root.canonicalize() {
            Ok(root) => root,
            Err(_) => {
                return Ok(GuiSearchResponse {
                    response,
                    hybrid_fallback: Some(true),
                    hybrid_status: None,
                })
            }
        };
        let mut worker_results = std::collections::HashMap::new();
        let mut worker_paths = Vec::new();
        for hit in hits {
            let hit = hit.fragment;
            let relative = std::path::Path::new(&hit.path);
            if !relative
                .components()
                .all(|part| matches!(part, std::path::Component::Normal(_)))
            {
                continue;
            }
            let Ok(path) = root.join(relative).canonicalize() else {
                continue;
            };
            if !path.starts_with(&root) || !path.is_file() {
                continue;
            }
            let Ok(content) = std::fs::read_to_string(&path) else {
                continue;
            };
            let Some(offset) = hybrid_offset(&content, &hit.text, hit.start, hit.end) else {
                continue;
            };
            let extension = path
                .extension()
                .and_then(|part| part.to_str())
                .unwrap_or_default()
                .to_owned();
            let title = path
                .file_stem()
                .and_then(|part| part.to_str())
                .unwrap_or(&hit.title)
                .to_owned();
            worker_paths.push(hit.path.clone());
            worker_results.entry(hit.path).or_insert(SearchResult {
                path: path.to_string_lossy().into_owned(),
                score: 0.0,
                title,
                extension,
                snippet: hit.text,
                match_count: 0,
                match_offset: offset,
                heading: None,
                matched_terms: Vec::new(),
                matched_tags: Vec::new(),
            });
        }
        let mut native = std::collections::HashMap::new();
        let native_paths: Vec<String> = response
            .results
            .drain(..)
            .filter_map(|result| {
                let relative = std::path::Path::new(&result.path)
                    .strip_prefix(&root)
                    .ok()?
                    .to_string_lossy()
                    .replace('\\', "/");
                native.insert(relative.clone(), result);
                Some(relative)
            })
            .collect();
        let (paths, scores) = obsidium_core::hybrid::fuse(&worker_paths, &native_paths);
        response.results = paths
            .into_iter()
            .filter_map(|path| {
                worker_results
                    .remove(&path)
                    .or_else(|| native.remove(&path))
                    .map(|mut hit| {
                        hit.score = scores.get(&path).copied().unwrap_or_default() as _;
                        hit
                    })
            })
            .take(limit.unwrap_or(50))
            .collect();
        Ok(GuiSearchResponse {
            response,
            hybrid_fallback: Some(false),
            hybrid_status: if reindex.unwrap_or(false) {
                Some("ready")
            } else {
                None
            },
        })
    })
    .await
}

fn hybrid_offset(content: &str, text: &str, start: usize, end: usize) -> Option<usize> {
    if start == 0 || end < start || text.trim_end_matches('\n').is_empty() {
        return None;
    }
    let lines: Vec<&str> = content.split_inclusive('\n').collect();
    if end > lines.len() {
        return None;
    }
    let fragment = lines[start - 1..end].concat().replace("\r\n", "\n");
    let position = fragment.find(text.trim_end_matches('\n'))?;
    let prefix = &fragment[..position];
    let preceding_lines = prefix.bytes().filter(|byte| *byte == b'\n').count();
    let offset: usize = lines[..start - 1 + preceding_lines]
        .iter()
        .map(|line| line.encode_utf16().count())
        .sum();
    Some(
        offset
            + prefix
                .rsplit('\n')
                .next()
                .unwrap_or_default()
                .encode_utf16()
                .count(),
    )
}

#[cfg(test)]
mod hybrid_gui_tests {
    use super::hybrid_offset;

    #[test]
    fn finds_fragment_offset_in_utf16_with_crlf_and_emoji() {
        let content = "Первая 😀\r\nвторая строка\r\nтретья";
        let expected = "Первая 😀\r\nвторая ".encode_utf16().count();
        assert_eq!(
            hybrid_offset(content, "строка\nтретья", 2, 3),
            Some(expected)
        );
        assert_eq!(hybrid_offset(content, "несуществующая", 2, 3), None);
        assert_eq!(hybrid_offset(content, "строка", 0, 3), None);
    }
}

#[tauri::command]
pub fn get_search_index_status(
    core: State<'_, Arc<Core>>,
    workspace_path: Option<String>,
) -> SearchIndexStatus {
    let service = &core.search;
    let workspace_path = workspace_path
        .and_then(|path| core.access.check_root(&path).ok())
        .map(|path| path.to_string_lossy().into_owned());
    service.status(workspace_path.as_deref())
}

#[tauri::command]
pub fn get_search_cache_size(core: State<'_, Arc<Core>>) -> u64 {
    core.search.search_cache_size()
}

#[tauri::command]
pub async fn clear_unused_search_cache(core: State<'_, Arc<Core>>) -> Result<u64, SearchError> {
    let service = core.search.clone();
    run_blocking(move || service.clear_unused_search_cache()).await
}

#[tauri::command]
pub async fn rebuild_search_index(
    core: State<'_, Arc<Core>>,
    workspace_path: String,
) -> Result<SearchIndexStatus, SearchError> {
    let service = core.search.clone();
    let core = Arc::clone(&core);
    run_blocking(move || {
        let workspace_path = core.access.check_root(&workspace_path)?;
        service.rebuild_active_index(&workspace_path.to_string_lossy())
    })
    .await
}

#[tauri::command]
pub async fn get_backlinks(
    core: State<'_, Arc<Core>>,
    workspace_path: String,
    document_path: String,
) -> Result<Vec<Backlink>, SearchError> {
    let service = core.search.clone();
    let core = Arc::clone(&core);
    run_blocking(move || {
        let workspace_path = core.access.check_root(&workspace_path)?;
        let document_path = core.access.check(&document_path)?;
        service.backlinks(
            &workspace_path.to_string_lossy(),
            &document_path.to_string_lossy(),
        )
    })
    .await
}

#[tauri::command]
pub async fn get_outgoing_links(
    core: State<'_, Arc<Core>>,
    workspace_path: String,
    document_path: String,
) -> Result<Vec<OutgoingLink>, SearchError> {
    let service = core.search.clone();
    let core = Arc::clone(&core);
    run_blocking(move || {
        let workspace_path = core.access.check_root(&workspace_path)?;
        let document_path = core.access.check(&document_path)?;
        service.outgoing_links(
            &workspace_path.to_string_lossy(),
            &document_path.to_string_lossy(),
        )
    })
    .await
}

#[tauri::command]
pub async fn run_dataview_query(
    core: State<'_, Arc<Core>>,
    workspace_path: String,
    document_path: String,
    query: String,
    tz_offset_minutes: i64,
) -> Result<QueryOutput, SearchError> {
    let service = core.search.clone();
    let core = Arc::clone(&core);
    run_blocking(move || {
        let workspace_path = core.access.check_root(&workspace_path)?;
        let document_path = core.access.check(&document_path)?;
        service.run_dataview_query(
            &workspace_path.to_string_lossy(),
            &document_path.to_string_lossy(),
            &query,
            tz_offset_minutes,
        )
    })
    .await
}

#[tauri::command]
pub async fn get_note_fields(
    core: State<'_, Arc<Core>>,
    workspace_path: String,
    document_paths: Vec<String>,
) -> Result<Vec<NoteFields>, SearchError> {
    let service = core.search.clone();
    let core = Arc::clone(&core);
    run_blocking(move || {
        let workspace_path = core.access.check_root(&workspace_path)?;
        let document_paths = document_paths
            .iter()
            .map(|path| {
                core.access
                    .check(path)
                    .map(|path| path.to_string_lossy().into_owned())
            })
            .collect::<Result<Vec<_>, _>>()?;
        service.note_fields(&workspace_path.to_string_lossy(), &document_paths)
    })
    .await
}

#[tauri::command]
pub async fn get_base_rows(
    core: State<'_, Arc<Core>>,
    workspace_path: String,
) -> Result<Vec<NoteFields>, SearchError> {
    let service = core.search.clone();
    let core = Arc::clone(&core);
    run_blocking(move || {
        let workspace_path = core.access.check_root(&workspace_path)?;
        service.base_rows(&workspace_path.to_string_lossy())
    })
    .await
}

#[tauri::command]
pub async fn get_note_activity(
    core: State<'_, Arc<Core>>,
    workspace_path: String,
) -> Result<Vec<obsidium_core::search::activity::NoteTimestamp>, SearchError> {
    let service = core.search.clone();
    let core = Arc::clone(&core);
    run_blocking(move || {
        let workspace_path = core.access.check_root(&workspace_path)?;
        service.note_timestamps(&workspace_path.to_string_lossy())
    })
    .await
}

#[tauri::command]
pub async fn get_note_day_notes(
    core: State<'_, Arc<Core>>,
    workspace_path: String,
    day: String,
    measure: ActivityMeasure,
    tz_offset_minutes: i64,
) -> Result<Vec<ActivityNote>, SearchError> {
    let service = core.search.clone();
    let core = Arc::clone(&core);
    run_blocking(move || {
        let workspace_path = core.access.check_root(&workspace_path)?;
        service.notes_on_day(
            &workspace_path.to_string_lossy(),
            &day,
            measure,
            tz_offset_minutes,
        )
    })
    .await
}

#[tauri::command]
pub async fn get_recent_changes(
    core: State<'_, Arc<Core>>,
    workspace_path: String,
    limit: Option<usize>,
) -> Result<Vec<ActivityNote>, SearchError> {
    let service = core.search.clone();
    let core = Arc::clone(&core);
    run_blocking(move || {
        let workspace_path = core.access.check_root(&workspace_path)?;
        service.recent_changes(&workspace_path.to_string_lossy(), limit)
    })
    .await
}

#[tauri::command]
pub async fn get_calendar_events(
    core: State<'_, Arc<Core>>,
    workspace_path: String,
    year: i64,
    month: i64,
) -> Result<Vec<CalendarEvent>, SearchError> {
    let service = core.search.clone();
    let core = Arc::clone(&core);
    run_blocking(move || {
        let workspace_path = core.access.check_root(&workspace_path)?;
        service.calendar_events(&workspace_path.to_string_lossy(), year, month)
    })
    .await
}

#[tauri::command]
pub async fn query_base(
    core: State<'_, Arc<Core>>,
    workspace_path: String,
    query: BaseQuery,
) -> Result<BaseEvaluation, SearchError> {
    let service = core.search.clone();
    let core = Arc::clone(&core);
    run_blocking(move || {
        let workspace_path = core.access.check_root(&workspace_path)?;
        service.query_base(&workspace_path.to_string_lossy(), &query)
    })
    .await
}

#[tauri::command]
pub async fn resolve_markdown_link(
    core: State<'_, Arc<Core>>,
    workspace_path: String,
    source_path: String,
    target: String,
) -> Result<Option<String>, SearchError> {
    let core = Arc::clone(&core);
    run_blocking(move || {
        let workspace = core.access.check_root(&workspace_path)?;
        let source = core.access.check(&source_path)?;
        if !source.starts_with(&workspace) {
            return Err(SearchError::invalid_workspace(
                "Source is outside workspace",
            ));
        }
        Ok(
            obsidium_core::search::wiki::target::resolve_markdown_file(
                &workspace, &source, &target,
            )
            .map(|path| path.to_string_lossy().into_owned()),
        )
    })
    .await
}

#[tauri::command]
pub async fn resolve_wiki_links(
    core: State<'_, Arc<Core>>,
    workspace_path: String,
    source_path: String,
    targets: Vec<String>,
) -> Result<WikiLinkResolution, SearchError> {
    let service = core.search.clone();
    let core = Arc::clone(&core);
    run_blocking(move || {
        let workspace_path = core.access.check_root(&workspace_path)?;
        let source_path = core.access.check(&source_path)?;
        service.resolve_wiki_links(
            &workspace_path.to_string_lossy(),
            &source_path.to_string_lossy(),
            &targets,
        )
    })
    .await
}

#[tauri::command]
pub async fn suggest_notes(
    core: State<'_, Arc<Core>>,
    workspace_path: String,
    query: String,
    limit: Option<usize>,
) -> Result<Vec<NoteSuggestion>, SearchError> {
    let service = core.search.clone();
    let core = Arc::clone(&core);
    run_blocking(move || {
        let workspace_path = core.access.check_root(&workspace_path)?;
        service.suggest_notes(
            &workspace_path.to_string_lossy(),
            &query,
            limit.unwrap_or(12),
        )
    })
    .await
}

#[tauri::command]
pub async fn update_task_status(
    core: State<'_, Arc<Core>>,
    path: String,
    task_id: String,
    new_status: String,
) -> Result<bool, FileCommandError> {
    let core = Arc::clone(&core);
    run_blocking(move || {
        let path = core.access.check(&path)?;
        super::tasks::update_task_status(&path, &task_id, &new_status)
    })
    .await
}
