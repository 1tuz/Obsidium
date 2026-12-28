<p align="center">
  <img src="assets/readme/hero.png" alt="Obsidium — a local-first Markdown knowledge base" width="100%">
</p>

<p align="center">
  <a href="https://github.com/1tuz/Obsidium/releases/latest"><b>Download the latest version</b></a>
  · <a href="#installation">Installation</a>
  · <a href="README.ru.md">Русский</a>
</p>

<p align="center">
  <a href="https://github.com/1tuz/Obsidium/actions/workflows/ci.yml"><img src="https://github.com/1tuz/Obsidium/actions/workflows/ci.yml/badge.svg?branch=main" alt="Build status"></a>
  · Windows x64 · Apple Silicon · Ubuntu 24
</p>

---

## Your knowledge stays yours

Obsidium opens a folder you choose and works directly with the `.md` files inside it. There is no required account, proprietary note format, or cloud database. Notes and attachments remain usable in other tools, and you can back them up or synchronize them with any service you trust.

The desktop interface is built with Tauri and Preact's React-compatible API; disk access, indexing, search, and queries run in Rust. The result is a responsive workspace that keeps its source of truth on your computer.

## How Obsidium works

The desktop UI and CLI share the Rust core. Markdown files remain the source of truth; the core maintains local document sessions, indexes, and interface state.

![Obsidium application architecture](assets/readme/obsidium-architecture.svg)

Implementation: [UI](obsidium-app/src/main.tsx), [Tauri host](obsidium-app/src-tauri/src/lib.rs), [core services](obsidium-app/core/src/app_core.rs).

## A tour of Obsidium

### 1. Return to the same workspace

Obsidium restores the working context around your notes, not just the last open file. Reorderable tabs, back and forward navigation, and the document tree let you move between several lines of thought without losing your place. You can choose any note as the vault home page and turn it into a dashboard that mixes ordinary Markdown with live `TABLE`, `LIST`, and `TASK` queries.

The history panel shown on the right records how a note changed and where each edit came from. You can inspect a visual diff, create named versions at meaningful milestones, restore a complete earlier version, or reverse one selected change. This history complements the files on disk: the current document is still an ordinary `.md` file that remains usable outside Obsidium.

![Obsidium home workspace with note history](assets/screenshots/overview-history.jpg)

### 2. Search the entire vault while you type

Global search is backed by a local full-text index and returns matching notes as you type. Every result includes surrounding text, so you can judge a match before opening it; keyboard navigation makes it practical to move through a long result list quickly. Search indexes are maintained separately for each vault and updated when files change, including changes made by another editor.

The optional [hybrid search module](obsidium-app/hybrid/README.md) combines full-text, fuzzy and local embedding search. Install the worker and weights separately, then enable it for selected vaults. CLI and MCP can use it with the editor closed.

![Full-text search across an Obsidium vault](assets/screenshots/global-search.jpg)

For a narrower task, search inside the current note highlights matches without leaving the editor. Obsidium also indexes typed frontmatter fields, which lets live queries filter and organize notes by structured metadata rather than text alone.

### 3. Explore links as a knowledge graph

The graph turns wiki links between notes into a navigable map. Pan and zoom across the whole vault, select a node to highlight its neighborhood, and open a note directly from the visualization. Controls for link distance, node size, labels, colors, and date ranges help reduce visual noise when the vault becomes large.

The graph is part of the same navigation system as backlinks, outgoing links, and related-note suggestions. It therefore works both as a broad overview and as a way to answer a focused question: what supports this note, where does it lead, and which nearby ideas have not yet been connected explicitly?

![Interactive knowledge graph in Obsidium](assets/screenshots/graph-overview.jpg)

### 4. Write with live Markdown preview

The CodeMirror editor renders headings, emphasis, links, lists, callouts, code, and embedded content close to their final appearance while you write. Markdown markers are hidden only where that improves readability and reappear when the caret enters the corresponding construct, so the source never becomes inaccessible. A document outline provides quick navigation through long notes, while link completion helps connect the current paragraph to existing material.

The result remains portable Markdown on disk. Nested lists, both numbered-list styles, empty list items, tasks, fenced blocks, frontmatter, and wiki links are preserved as text rather than converted into a private document format. Page covers and book callouts add richer presentation without changing that ownership model.

![Rich Markdown editing with lists, callouts, and embedded content](assets/screenshots/rich-editor.jpg)

### 5. Manage tasks without a separate task database

Tasks remain ordinary Markdown checkboxes in the notes where they belong, but behave like interactive controls in the editor. You can complete an item in place, keep project context around it, and use metadata to distinguish areas, statuses, or dates without copying the task into another system.

A live `TASK` query can collect matching items from many notes into one dashboard. Completing an item in the query result updates the original source note, so the rollup and the underlying project page cannot silently drift apart.

![Interactive tasks and project rollups in Obsidium](assets/screenshots/tasks.jpg)

### 6. Edit structured tables visually

Tables stay readable as Markdown but gain spreadsheet-like interaction where it matters. You can resize columns, select a rectangular range, merge cells, and move rows or columns from visual controls instead of manually repairing separators after every change. Keyboard navigation keeps editing efficient when a table contains many fields.

The editor keeps the visual grid and Markdown source synchronized. That means the table can still be read and versioned as text, while Obsidium handles the error-prone structural edits for you.

![A structured Markdown table in Obsidium](assets/screenshots/tables.jpg)

### 7. Keep media, references, and context together

Paste an image from the clipboard or import an image or video file and Obsidium stores it as a local attachment in the vault. Images can be cropped inside the editor, so preparing a diagram, scan, or illustration does not require a separate round trip through another application. PDFs and other source files can live beside the notes that interpret them.

The link panels below the document show both directions of context: outgoing links reveal what the note cites, while backlinks reveal which other notes depend on it. Related-note suggestions help surface nearby material even before you add an explicit link. Together, media and links make a note a working research surface rather than an isolated page.

![Image editing and backlinks in an Obsidium note](assets/screenshots/media-backlinks.jpg)

### 8. Build a local book library

Add EPUB, MOBI, AZW3, and FB2 books without moving reading into a separate cloud service. The library presents covers, authors, formats, and reading progress in one place, while the original book files remain in the vault. Opening a title resumes the saved position, making the library useful for both reference works and long-form reading.

![Book library with reading progress](assets/screenshots/book-library.jpg)

### 9. Read and collect passages without leaving the vault

The built-in reader provides a focused two-column layout and controls for typeface, text size, line height, content width, alignment, and hyphenation. Reading position and progress stay synchronized with the library, so closing the book does not lose your place.

Selected passages can be saved as quotes in the corresponding book note. From there they become ordinary knowledge-base material: you can annotate them, link them to ideas and projects, find them through search, and include them in queries.

![Two-column book reader in Obsidium](assets/screenshots/book-reader.jpg)

### 10. Reuse structure with templates and metadata

Templates turn recurring note structures into a repeatable workflow. Search for a template, apply it to the current note, or create a new document from it; date and time placeholders are resolved when the template is used. Starter templates cover ordinary notes and books, while your own templates can represent meetings, research sources, people, projects, or any other repeated format.

The book example shows YAML frontmatter as editable fields rather than an opaque block: cover, author, status, dates, rating, tags, and source file remain structured and searchable. Because the metadata is still stored in the Markdown file, other tools can read it and Obsidium's queries can use it immediately.

![Book note template with structured metadata](assets/screenshots/book-template.jpg)

### 11. Adapt the interface to your way of working

Appearance settings cover the whole working environment rather than a single editor theme. Choose light or dark mode, the interface language, accent color, UI scale, editor and reader fonts, line height, and content width. You can also choose the home note and tune reading separately from writing, so a dense research workspace and a calm book layout do not have to share the same typography.

![Obsidium interface and appearance settings](assets/screenshots/appearance-settings.jpg)

### 12. Recover deleted notes and folders

Deleting content does not immediately erase it. Notes and whole folders move to Obsidium's trash, where you can see what was removed and restore it to its previous location. The retention period is configurable, so temporary cleanup and long-term safety can be balanced for the size of your vault.

Trash is one layer of a broader recovery model. Note history handles edits inside a document, while external-change detection protects work made by another editor or an AI agent; if competing changes cannot be merged safely, Obsidium preserves the disputed material in a conflict copy instead of silently discarding it.

![Trash with restorable notes and folders](assets/screenshots/trash-restore.jpg)

## Feature overview

### Writing and organization

- CodeMirror-based editor with live Markdown preview and document outline.
- Reorderable tabs, restored workspace sessions, and back and forward navigation.
- A file tree for creating folders, renaming, moving, duplicating, and safely deleting notes.
- YAML frontmatter presented as editable fields, plus quick insertion of a metadata starter block.
- Searchable templates that can be applied to the open note or used for a new one, with date and time placeholders and starter note and book templates.
- Images and videos pasted or imported into local attachments, with image cropping inside the editor.
- Multiple independent vaults, each with its own index.
- Note history with edit sources, visual diffs, named versions, full-version restore, and reversal of an individual change.
- Trash with configurable retention and restoration of notes and folders to their previous location.
- External changes are detected and merged safely; when an unambiguous merge is impossible, Obsidium preserves the disputed content in a conflict copy.

### Search and discovery

- Full-text vault search powered by Tantivy, with results while you type.
- Search inside the current note with highlighted matches.
- Typed metadata in the index for fast structured filtering.
- Backlinks, outgoing links, graph navigation, and related-note suggestions.
- Source analysis with Wikipedia discovery, candidate selection, and saving results into a note.
- Keyboard shortcuts for creating notes, global search, result navigation, and opening content in a new pane.

### Local-first collaboration with agents

Obsidium exposes an optional local MCP server. Compatible AI tools can search and read content, create or precisely edit notes, and work with links, metadata, version history, and trash. An agent can access another connected vault in the background without switching the user's active window or tabs. Documents use a Yjs CRDT model: changes are applied as small edits instead of replacing the entire note, allowing your typing and an agent's work to merge safely. The Markdown file on disk remains the durable source of truth.

### Export and portability

- Export a note to an A4 PDF using its rendered appearance.
- Keep ordinary Markdown and attachments in ordinary folders.
- Use your existing backup, version-control, or synchronization workflow.

## Performance

Search stays interactive as a vault grows. The table is one release run on Apple Silicon macOS over deterministic vaults generated by `obsidium-app/scripts/bench/gen-vault.mjs`; every number comes from the run logs in `.artifacts/benchmarks/`.

| Notes | Cold indexing | Warm search | BM25F, warm | Index size | Process RSS |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 1 000 | 0.31 s | 2.97 ms | 1.85 ms | 432 KB | 129 MB |
| 10 000 | 1.39 s | 2.55 ms | 2.42 ms | 4.1 MB | 129 MB |
| 100 000 | 18.1 s | 4.5 ms | 4.21 ms | 42 MB | — |

Cold indexing is the first full scan of an empty index. Warm search is the median of repeated in-process queries; BM25F is the related-notes pass on a median note. RSS is the application process right after startup in an empty workspace, so it does not grow with the vault in that sample; the 100 000-note process sample was not taken.

Reproduce the measurements and rebuild this table:

```sh
SIZES=1000,10000,100000 obsidium-app/scripts/bench/run-all.sh
node obsidium-app/scripts/bench/summarize.mjs --format=readme .artifacts/benchmarks/*.log
```

Every change under `obsidium-app/core/**` runs `benchmark_indexing` and `benchmark_search_pipeline` on 1 000 notes in release mode. The CI job publishes the table and the raw `BENCH-` lines in its summary and fails when any metric exceeds its recorded baseline in `obsidium-app/scripts/bench/baseline.json` by more than 1.5×; the baseline is updated by hand, as described in [knowledge base/ci-pipelines.md](knowledge%20base/ci-pipelines.md).

## Installation

1. Open the [latest release](https://github.com/1tuz/Obsidium/releases/latest).
2. Download the package for your system: Windows x64 `.exe`, Apple Silicon macOS `.dmg`, or Ubuntu 24 x64 `.deb`.
3. Install it and choose a new or existing folder for your vault.

Obsidium installs for the current user and does not require administrator rights. The installer is not currently signed with a Windows code-signing certificate, so SmartScreen may show a warning. Choose **More info → Run anyway** if you downloaded it from this repository.

### One-line install and uninstall

macOS Apple Silicon and Ubuntu 24 x64 use the Bash installer, which detects the operating system:

```sh
curl -fsSL https://raw.githubusercontent.com/1tuz/Obsidium/main/scripts/install.sh | bash
```

Remove the application on macOS or Ubuntu with [`scripts/uninstall.sh`](scripts/uninstall.sh):

```sh
curl -fsSL https://raw.githubusercontent.com/1tuz/Obsidium/main/scripts/uninstall.sh | bash
```

Uninstall removes the app only. Vault folders, Markdown files, and Obsidium settings remain on disk.

On Windows x64, run these commands in PowerShell:

```powershell
irm https://raw.githubusercontent.com/1tuz/Obsidium/main/scripts/install.ps1 | iex
irm https://raw.githubusercontent.com/1tuz/Obsidium/main/scripts/uninstall.ps1 | iex
```

The Windows scripts install or remove Obsidium for the current user. They leave vaults, Markdown files, and application data untouched.

### Command line

The application bundle ships the headless CLI: on macOS it is `Obsidium.app/Contents/MacOS/obsidium-cli`, on Windows it sits next to `Obsidium.exe`, and the Linux package installs it as `/usr/bin/obsidium`.

To link the macOS binary into `~/.local/bin`, run:

```sh
sh scripts/install-cli.sh
```

The script uses `/Applications/Obsidium.app` (or `~/Applications/Obsidium.app`) and accepts `--app <path>` for another bundle and `--prefix <dir>` for another destination. It refuses to replace a regular file and prints the exact `export PATH=...` line when the directory is not on `PATH`. Remove the link with `sh scripts/uninstall-cli.sh`; uninstall deletes only a symlink that points into an `Obsidium.app`.

`obsidium mcp stdio` starts the MCP server over stdio without opening the desktop window, so editors and agents can use the CLI headlessly.

Run `obsidium connect [PATH]` to add project-scoped MCP settings for Claude Code and Codex. It preserves other entries in `.mcp.json` and `.codex/config.toml`, and does not read or index the vault. The clients may ask you to trust the project or approve the server. On macOS, install the CLI symlink with `sh scripts/install-cli.sh` first.

## Updates

Obsidium checks this public repository for updates at launch. When a newer version is available, it can download it, show progress, verify the signed update package, install it, and restart. Without a network connection, the app starts normally and your local vault remains available.

## Requirements

- Windows 10 or Windows 11, 64-bit; Apple Silicon macOS; or Ubuntu 24, x64.
- Windows requires Microsoft Edge WebView2. It is normally present; the installer can obtain it when needed.

The macOS DMG is ad-hoc signed. Gatekeeper may require you to approve the first launch in System Settings; trusted distribution requires Apple Developer ID signing and notarization.

## Privacy and data locations

Your content remains on your computer:

- notes are `.md` files in the vault folder you selected;
- attachments and books live in that vault;
- settings, window state, search indexes, and other rebuildable application data live in Obsidium's application-data directory.

Obsidium does not require a cloud account. Network access is used for update checks and, only when you explicitly use source analysis, for retrieving Wikipedia material. The optional MCP server is local and starts only when enabled.

## Feedback

Report bugs and suggest improvements in [Issues](https://github.com/1tuz/Obsidium/issues). Please include the Obsidium version from **Settings → System → About**, what you expected, what happened, and the steps that reproduce it. Screenshots and a small example vault are useful when they do not contain private information.

## Source code and license

Obsidium is a modified version of an upstream project; the original sources stay reachable through the sync workflow (see [knowledge base/upstream-sync.md](knowledge%20base/upstream-sync.md)). This fork adds:

- GitHub Actions checks and installer builds for Windows, Apple Silicon macOS, and Ubuntu 24.
- One-line install and uninstall scripts for macOS, Ubuntu, and Windows that leave user data untouched.
- Scheduled reports on upstream core changes and a fix for the blank startup window.

Build instructions are in [DEVELOPMENT.md](DEVELOPMENT.md) (Russian) and [application README](obsidium-app/README.md); architecture notes live in [knowledge base](knowledge%20base).

Obsidium is free software licensed under the [GNU Affero General Public License v3.0 only](LICENSE). You may use, study, modify, and share it, but any distributed version — and any modified version offered to users over a network — must be released under the same license with its complete source code. For use under other terms, such as a commercial license, contact the author.
