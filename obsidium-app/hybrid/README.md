# Optional local hybrid search

This standalone Node 26 worker combines local full-text and embedding search. It has no npm dependencies and does not download anything. Install a compatible `llama-server` with Unix-socket, embedding and `--offline` support separately.

1. Copy the contents of this directory to `~/.local/share/obsidium/hybrid/`.
2. Place the independently obtained `embeddinggemma-2-Q8_0.gguf` in `~/.cache/kb-search/models/`. The worker verifies its SHA-256 on startup. You can also check it with `shasum -a 256 ~/.cache/kb-search/models/embeddinggemma-2-Q8_0.gguf`; expected: `2188ac1deca4b77dffefd603c2776a9d76d9d74ec01841392982ebb840b09135`.
3. Opt in each canonical workspace and its permitted top-level folders in `~/.local/share/obsidium/hybrid/workspaces.json`, for example:

   ```json
   {"/absolute/path/to/workspace": ["notes", "guides"]}
   ```

4. Enable hybrid search in the application and request indexing. Disabling it in the application stops its use; remove a workspace from the JSON to revoke its opt-in. Remove the installed directory and the `obsidium-*` files under the corresponding hashed directory in `~/.cache/kb-search/` to uninstall its worker and index. The model is shared and may be removed separately.

The worker receives one JSON object per line on stdin: `root` (absolute canonical path), `query`, optional `folder`, `tags` array, `limit` (1–16), `autoIndex`, `idleSeconds` (0 means 60) and `reindex`. It responds with `hits` or a safe `error` code. A request with `reindex: true` may have an empty query; indexing runs in the background and returns `indexing`. Retry with `reindex: false`. Hidden entries, `agent-rules` directories and `_sidebar.md`, `_coverpage.md`, `_navbar.md` are excluded from indexing. Indexes contain document text and must remain private. Source files are checked for changes before results are returned; with `autoIndex` enabled, a source change during indexing triggers another build on the next request. Existing symbolic links are not traversed. A lock prevents concurrent worker index builds. If an indexer is forcibly killed, its lock can remain: verify no indexer is running before removing `obsidium-index.lock` from the corresponding cache directory.

Run the isolated tests with `node --test worker-check.ts`. They do not use a model or real documents. The worker assumes the workspace is not being maliciously modified concurrently: Node's path APIs cannot provide directory-relative no-follow opens for the whole traversal, so concurrent replacement of an ancestor directory cannot be fully excluded.
