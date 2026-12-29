use crate::args::Args;
use crate::client::{call, optional};
use crate::error::{CliResult, Failure};
use crate::output::{emit, Options};
use obsidium_core::Core;
use serde_json::json;
use std::io::Read;

fn stdin_query(input: impl Read) -> CliResult<String> {
    let mut query = String::new();
    input
        .take(8193)
        .read_to_string(&mut query)
        .map_err(|_| Failure::usage("Не удалось прочитать запрос UTF-8 из stdin"))?;
    if query.len() > 8192 {
        return Err(Failure::usage("Слишком длинный запрос из stdin"));
    }
    Ok(query.trim().to_owned())
}

pub fn run(core: &Core, args: &mut Args, options: &Options, workspace: &str) -> CliResult<()> {
    match args.at(1) {
        Some("search") => search(core, args, options, workspace),
        Some("connections") => connections(core, args, options, workspace),
        other => Err(Failure::usage(format!(
            "неизвестная подкоманда context: {}. Используйте search или connections",
            other.unwrap_or("")
        ))),
    }
}

fn search(core: &Core, args: &mut Args, options: &Options, workspace: &str) -> CliResult<()> {
    let mut arguments = json!({});
    optional(
        &mut arguments,
        "folder",
        args.take_option("--folder")?.map(Into::into),
    );
    optional(
        &mut arguments,
        "tags",
        args.take_list("--tags")?.map(|tags| json!(tags)),
    );
    optional(
        &mut arguments,
        "limit",
        args.take_number("--limit")?.map(Into::into),
    );
    optional(
        &mut arguments,
        "maxChars",
        args.take_number("--max-chars")?.map(Into::into),
    );
    optional(
        &mut arguments,
        "graphDepth",
        args.take_number("--graph-depth")?.map(Into::into),
    );
    optional(
        &mut arguments,
        "seedNotes",
        args.take_list("--seeds")?.map(|notes| json!(notes)),
    );
    let deep = args.take_flag("--deep");
    let first = args.take_flag("--hybrid-first");
    let hybrid = args.take_flag("--hybrid") || first;
    let neighbors = args.take_flag("--neighbors");
    let reindex = args.take_flag("--reindex");
    if first
        && (reindex
            || arguments.get("seedNotes").is_some()
            || arguments.get("graphDepth").is_some())
    {
        return Err(Failure::usage(
            "--hybrid-first несовместим с --reindex, --seeds и --graph-depth",
        ));
    }
    if (deep && hybrid) || (!hybrid && (neighbors || reindex)) {
        return Err(Failure::usage(
            "--hybrid несовместим с --deep; --neighbors и --reindex требуют --hybrid",
        ));
    }
    if deep {
        arguments["mode"] = json!("deep");
    }
    if hybrid {
        arguments["mode"] = json!("hybrid");
    }
    if neighbors {
        arguments["neighbors"] = json!(true);
    }
    if reindex {
        arguments["reindex"] = json!(true);
    }
    args.reject_unknown_flags(2)?;
    let mut query = args.rest_from(2);
    if query == "-" {
        query = stdin_query(std::io::stdin().lock())?;
    }
    if query.trim().is_empty() {
        return Err(Failure::usage(
            "использование: obsidium context search \"запрос\" [--folder F] [--tags a,b] [--limit N] [--max-chars N] [--graph-depth N] [--deep | --hybrid [--neighbors] [--reindex] | --hybrid-first [--neighbors]]",
        ));
    }
    arguments["query"] = json!(query);
    if first
        && core
            .search
            .prepare(workspace)
            .is_ok_and(|status| status.updating && status.indexed_documents == 0)
    {
        let mut early = arguments.clone();
        early["workspace"] = json!(workspace);
        early["graphDepth"] = json!(0);
        let value = call(core, "search_context", early, None)?;
        if has_hybrid_hit(&value) {
            return emit(&value, options);
        }
    }
    let value = call(core, "search_context", arguments, Some(workspace))?;
    emit(&value, options)
}

fn connections(core: &Core, args: &mut Args, options: &Options, workspace: &str) -> CliResult<()> {
    let mut arguments = json!({});
    let notes = args.take_list("--notes")?;
    optional(
        &mut arguments,
        "depth",
        args.take_number("--depth")?.map(Into::into),
    );
    optional(
        &mut arguments,
        "limit",
        args.take_number("--limit")?.map(Into::into),
    );
    args.reject_unknown_flags(2)?;
    let query = args.rest_from(2);
    if let Some(notes) = notes {
        arguments["notes"] = json!(notes);
    } else if !query.trim().is_empty() {
        arguments["query"] = json!(query);
    } else {
        return Err(Failure::usage(
            "использование: obsidium context connections \"тема\" | --notes A,B [--depth N] [--limit N]",
        ));
    }
    let value = call(core, "discover_connections", arguments, Some(workspace))?;
    emit(&value, options)
}

#[cfg(test)]
#[test]
fn hybrid_stdin_query_is_bounded_utf8() {
    assert_eq!(
        stdin_query("  тест\n".as_bytes()).ok().as_deref(),
        Some("тест")
    );
    assert!(stdin_query(&[0xff][..]).is_err());
    assert!(stdin_query(&[0; 8193][..]).is_err());
}

fn has_hybrid_hit(value: &serde_json::Value) -> bool {
    value["results"]
        .as_array()
        .is_some_and(|hits| hits.iter().any(|hit| hit["signals"]["hybrid"] == true))
}

#[test]
fn early_response_requires_a_verified_hybrid_result() {
    assert!(!has_hybrid_hit(&json!({"results":[] })));
    assert!(!has_hybrid_hit(
        &json!({"results":[{"signals":{"text":1}}],"hybridFallback":"stale"})
    ));
    assert!(has_hybrid_hit(
        &json!({"results":[{"signals":{"hybrid":true}}]})
    ));
}
