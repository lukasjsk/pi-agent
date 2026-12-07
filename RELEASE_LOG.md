# Release Log

This log records notable functionality added to this configuration repository. Sections are headed by release dates; no release artifacts are published.

## 2026-12-07

### Added

- [`APPEND_SYSTEM.md`](APPEND_SYSTEM.md) at the repository root ships a user-level system prompt addendum that steers `codemode` toward the three call shapes where a script pays off: one bash command that chains two or more probes for a single question, one turn that reads three or more files, and a log, dump, or JSON output scanned for errors or fields. The reason is measured, not stylistic. In the local session logs, 983 tool calls with 2000+ token output carried 52% of all tool output, and the largest source was one bash command running `find`, `rg`, `ls`, `git`, or `gh` behind `printf` section markers — the same work a script can filter before it enters context, where a scan now begins only after the full dump has arrived. The addendum also names the cases where a script is wrong, one call, or a step whose argument needs judgement after the previous result, because a nudge without limits produced single-call scripts in 16 of the 58 observed `codemode` calls. The text follows ASD-STE100, keeps one instruction per sentence, and carries no instruction that fails to change behavior; the install links it to `~/.pi/agent/APPEND_SYSTEM.md`, where Pi renders it as the `<addendum>` section, after the rules and before the project context files.

### Changed

- The install script now links `APPEND_SYSTEM.md` into `~/.pi/agent` and moves an existing real file to `APPEND_SYSTEM.md.bak` before it does. The addendum is a single file rather than a resource directory, so the per-category loop never reached it, and a fresh install left the prompt unchanged. That one path is also the prompt file a user is most likely to have edited by hand, so the link is made only after the existing content is saved.

## 2026-12-06

### Added

- The footer shows token throughput for local models: a `speed` segment in the second row (default right side, before the cost) renders `⚡ 99.3 gen · 2026 prefill` — generation tokens per second from first to last streamed token, prefill tokens per second from request start to first token. It updates live while a response streams (a 250 ms refresh driven by `message_update`, stopped at the response's `toolResult`), then holds the finished numbers. The measurement (`extensions/footer/speed.ts`) folds itself into the assistant message's `usage.speed` at `message_end` — the same replacement mechanism pi documents for usage — so the last response's speed survives branch rebuilds after compaction or fork, and is re-read from the branch when the in-memory result is gone. Remote models never show the segment: a cloud round trip measures the provider, not throughput. The model switch is guarded by a provider/model key, so a previous model's speed never follows into a new one. Subagent panes are unaffected (the activity relay carries no timing data). The suite covers the rate math, the event plumbing, persistence, and the segment's rendering.

- The footer's speed segment now also covers API-served models, including the `opencode-go` subscription models. Generation rate is the streaming speed the user sees, so hiding it for a remote model withheld the most useful number; only prefill stays local-only, because over a network the same clock also covers the round trip and provider queueing, and a prompt rate of a few thousand tokens per second would describe the link, not the engine. Two defects in the same path: the live rate read `usage.output`, but OpenAI-style gateways attach usage to the final stream chunk alone, so a remote stream showed nothing until it ended — the live estimate now counts content deltas and the finalized usage replaces it at `message_end`; and the stream-open event counted as the first token, which dated a remote response's first token to the HTTP headers rather than to its first content. The suite covers the delta-based live rate, the stream-open case, and the remote segment rendering.

### Fixed

- The footer's speed segment now shows the real prefill rate on cache-hit turns, and appears at all after a model switch. Two defects: the segment's model lookup built its key from pi's `Model.model` field, which does not exist (the identifier is `Model.id`), so the key never matched the tracker's and the segment rendered as an invisible gap between separators; and the prefill rate divided pi's `usage.input` by the wall-clock time to first token, but on a prompt-cache hit `input` counts only the uncached remainder while the wall clock includes the cached prefix — a rate that matched neither the engine's throughput nor the response's cost. Prefill is now `input + cacheWrite` (pi's parser already excludes cache hits from `input`; a write was computed but not read back) over the time to first token, folded in from the finalized message at `message_end` because llama.cpp reports usage only on the final chunk. Verified against the live server: agent-shaped turns at ~44k context report 1800–2060 tok/s prefill, consistent with the cold-prompt benchmark curve, where the old code reported figures swinging between 65 and 660.

- The footer's live speed refresh now stops at an assistant `message_end` that runs no tool. The 250 ms re-render interval was cleared only by a `toolResult` or a session shutdown, so a response that ended with plain text — no tool call — left the footer repainting four times a second until the next tool result, which on an idle session meant until exit.

## 2026-11-23

### Changed

- Past prompts in [`extensions/cc-ui/`](extensions/cc-ui) no longer sit in a background band. The extension stops painting the theme's `userMessageBg` behind a user message and drops that fill from the markdown's own style copy, so a prompt now renders on the terminal's background like the assistant messages and the tool rows around it; only the `❯` marker at column 1 and the three-column text alignment stay, so prompts still line up with the tool rows' `●` and labels. The reason: the full-width band made a long transcript look striped, and it had to repaint itself after every reset inside a line (`withUserBand`), which was fragile once themed markdown put its own colors and resets in the text.

### Fixed

- `ask_user_question` now marks the terminal as blocked for its option dialogs too, so a Herdr pane shows the agent as needing attention instead of working while a question waits. The 2026-11-21 change emitted a private `herdr:blocked` event, which only the older `herdr` binary understands: its pi integration is gated on `HERDR_ENV=1`. The terminal that runs Pi now is `hc` (herdr-core), which sets `HC_*` variables and reads the standard OSC 7501 program status instead, and Pi writes that status by itself — `working` and `idle` around a run, `blocked` only when a dialog passes it. Only the free-form editor passed it, so single- and multi-select questions left the pane in `working` and no notification asked for attention. All three dialogs now give `ctx.ui.custom` a `blocked: { kind: "question", message }` option, with the question collapsed to one line and "Waiting for your answer" as the fallback for an empty question, and the dead event emit is gone. The suite records the options each `ui.custom` call receives and covers the choice, editor, multi-select, and empty-question paths.
- `ask_user_question` now accepts a dictated transcript in all of its dialogs. Hex on Linux does not type: it puts the transcript on the clipboard and sends Ctrl+V (`hex::linux::paste`, with `paste_with_shift` off). Pi's main prompt inserts that keystroke because its composer binds `app.clipboard.pasteImage` (Ctrl+V) to a clipboard read, but the tool's dialogs used bare pi-tui `Editor` components, which insert only from a terminal bracketed paste, so a dictated answer was silently dropped and the transcript stayed on the clipboard. The text-mode question no longer calls `ctx.ui.editor`: `askText` is a custom component that owns the same keybinding, the picker dialogs insert the clipboard into their "Other" field, and a paste while the option list has focus opens "Other" first so the words cannot land nowhere. The clipboard is read the way Pi reads it (`wl-paste`, then `xclip`/`xsel`, then the native helper), trimmed of the newline xclip keeps, and rejected when it decodes to control characters. The text dialog now propagates focus to its editor, so the hardware cursor works, and it reports `blocked: { kind: "question" }` so Pi still shows the program status. The suite covers text mode, the "Other" field, a paste while the list has focus, a bracketed paste, a configured keybinding, an empty clipboard, and binary noise.

## 2026-11-21

### Fixed

- `ask_user_question` now reports the Herdr pane as blocked while its dialog waits for an answer. Herdr's pi integration (`~/.pi/agent/extensions/herdr-agent-state.ts`, written by `herdr integration install pi`) keeps a pane in `working` until an extension emits `herdr:blocked`; nothing emitted it, so every question left the sidebar in `working`. The tool now emits `herdr:blocked` with `{ active: true, label: <question> }` before each dialog (`ctx.ui.editor`, and the single-select and multi-select `ctx.ui.custom` widgets) and `{ active: false }` after it, inside the shared UI lock so the pair stays balanced, including cancellation and `Other` answers. The emit is gated on `HERDR_ENV=1` — the same gate the integration uses — so outside Herdr it does nothing, and a throwing event bus can never change an answer. The suite covers the emitted pair, the editor path, the no-emit case outside Herdr, and a failing emitter.

## 2026-11-20

### Added

- Subagent panes now also open in the Herdr desktop app. Inside an app terminal the extension detects `HC_TERMINAL_ID`, resolves the orchestrator's pane from `herdr-app ls`, and starts the same display-only viewer with `herdr-app do pane.split --argv …`. The app's pane header shows the viewer's terminal title, which the viewer now sets from the `hello` event; the app closes the pane when the viewer exits, while the manager keeps its close backstop for a pane whose viewer never attached. The pane layer is refactored around a `PaneMultiplexer` seam (`pane/multiplexer.ts`, `pane/registry.ts`): `pane/herdr.ts` is the TUI adapter, `pane/herdr-app.ts` is the app adapter, and `pane/placement.ts` holds the shared placement policy. Adding another multiplexer is one adapter module plus one registry entry. ADR 0001 and the glossary record the new seam and the app's local-only limitation.

## 2026-11-11

### Added

- The `subagents` extension now makes the built-in `codemode` tool available to child sessions: `spawn.ts` adds `createCodemodeExtension()` to the child `DefaultResourceLoader`'s `extensionFactories`, because SDK sessions do not load the codemode extension by themselves (sdk.md, "Codemode and MCP"). The extension registers `codemode` inactive, so only a definition that names it in its `tools` allowlist gets it enabled, and the spawn-time validation now accepts `codemode` as a valid tool name. The `worker` definition gains the tool plus one prompt rule on when to use it: several independent tool calls in one parallel script (`Promise.allSettled`), or filtering a large result before the worker reads it. The reason: a worker verifying a change with several independent calls — running a test, reading a log, reading a diff — previously ran them one at a time, each round-trip to the model; a codemode script runs them in parallel and hands back only the filtered output. On the orchestrator side, `codemode` is enabled through `"defaultTools": ["+codemode"]` in `~/.pi/agent/settings.json` (user config, not part of this repository). `SUBAGENTS_EXTENSION.md` (§R5.2 and the `worker` section) records both changes; the shared platform mock and the spawn suite cover the new factory registration and tool name.

## 2026-11-09

### Added

- [`extensions/cc-ui/`](extensions/cc-ui) adds a Claude Code style UI: grouped one-line tool calls, syntax-highlighted edit/write diffs, an activity spinner, collapsible thinking (`Thought for Xs`), colors derived from the terminal theme, and `❯` markers on past prompts and the input line. The extension is a port of [FammasMaz/pi-cc-tools](https://github.com/FammasMaz/pi-cc-tools) (MIT), ported after a security review; its README records the provenance and the audit. The reason: the default Pi UI renders each tool call with full detail, which makes long sessions hard to scan, so the compact one-line style keeps the visible output short while the commands `/cc-tools`, `/cc-theme`, and `/cc-spinner` turn each part on and off independently. The extension carries npm dependencies (`diff`, `@shikijs/cli`); its `node_modules/` is git-ignored, and the README documents the one-time `npm install` step.

## 2026-10-25

### Fixed

- The Herdr subagent pane viewer starts with bun when bun is on PATH, falling back to the orchestrator's own runtime otherwise. The viewer's import chain mixes bun-style `.ts` specifiers (`pane/frame.ts` imports the footer segments by `.ts` path) with the TypeScript `.js` convention (the footer segments import their own modules by `.js` path); bun resolves both, but node's native TS type stripping does not rewrite `.js` to `.ts`, so the viewer process crashed at import with `ERR_MODULE_NOT_FOUND` and every pane stayed viewerless while the runs themselves finished. `paneViewerRuntime()` in `extensions/subagents/index.ts` resolves bun via `which` and quotes the binary in the viewer command line.

## 2026-10-26

### Added

- Inside the Herdr terminal, every subagent spawn now opens a Herdr pane hosting a display-only pane viewer: a scrollable live mirror of the child's activity (tool calls, streamed output lines) plus a status bar (agent name, model, context usage, cost) drawn from the footer extension's segment functions. The child's spawn path relays its activity events over a per-spawn local Unix socket; the viewer renders them and never receives input, so the pane is pure display — a Herdr, socket, or viewer failure can never fail or delay a spawn (ADR 0001, `docs/adr/0001-subagent-panes-are-display-only-mirrors.md`). Once the run settles, the pane closes after a 15-second countdown; the manager (orchestrator process) owns that close, so the pane goes away even when no viewer ever attached, and `session_shutdown` closes every open pane. A new `extensions/subagents/pane/` module holds the NDJSON wire protocol, the Herdr CLI wrapper, the per-spawn event server, the pane manager (placement, open chain, close backstop), and the viewer process; the pane header reuses the footer segments, and the glossary gains the pane terms.

## 2026-10-19

### Changed

- Subagent model selection moved from the agent definitions' frontmatter to `~/.pi/agent/subagents.json`, a JSON file mapping agent names to ordered model fallback lists (`provider/model-id`, optional `@level` pin). The reason: the model chains were user tuning, not part of an agent's role, so they do not belong in the definition files — with the config file the default becomes "reuse the main session's model" (no file needed), and unpinned chain entries ride the orchestrator's current thinking level instead of a per-definition default. `model` and `thinkingLevel` are no longer frontmatter fields (a definition carrying either gets an unknown-field warning and the value is ignored). The config file is re-read on every spawn; a malformed file or entry warns and is skipped, never failing a spawn. Spec §R13, the README install section, and the glossary are updated.

## 2026-10-18

### Added

- [`AGENTS.md`](AGENTS.md) adds project instructions for agents that work in this repository. The instructions set ASD-STE100 Simplified Technical English as the default style for agent output (explanations, instructions, log messages, and tool descriptions) and state when to use that style: dense or ambiguous text, text read by another agent or a translation pipeline, prompts and tool descriptions that must not be ambiguous, and before/after comparison of rule violations. The instructions also state where the style does not apply: creative or marketing text, where voice, nuance, or persuasion is the point. The README contents table lists the new file.

### Changed

- `CONTEXT.md` is renamed to `GLOSSARY.md`. The file was already a domain glossary — the exact structure the Matt Pocock `/domain-modeling` skill defines (context name, description, `## Language`, `**Term**:` entries with `_Avoid_:` synonyms) — but the skills that consume a project's ubiquitous language read `GLOSSARY.md` (or `GLOSSARY-MAP.md` for a multi-context repo), so the old name hid it from the convention. The glossary's content is unchanged; its references in [`SUBAGENTS_EXTENSION.md`](SUBAGENTS_EXTENSION.md) and the `extensions/subagents/` source comments were updated, and the README now links the file.

## 2026-10-15

### Changed

- The subagent row's live relay caps were raised from display caps to generous payload bounds (content lines 200 → 500 chars/line; tool-call summaries now relay-capped at 500 chars) — the display cut happens at render time, to terminal width, so a long command is no longer clipped in the collapsed row. `scout`, `researcher`, and `worker` gained `openrouter/anthropic/claude-haiku-5.5@high` as the second entry of their fallback chains, between the local primary and the Copilot entry.

### Fixed

- Expanding and collapsing a finished subagent run no longer corrupts the bottom of the screen. The settled expanded view pushed multi-line blocks (report body, decision points, open questions, provenance, tool-call list) as single array elements, but the TUI counts one terminal line per element — the frame drew taller than its bookkeeping, so the footer and the "jump to latest message" overlay landed on live text and stale lines survived collapse. `render.ts` now pushes every block line by line (restyled per line, since the TUI resets styling between lines), and a regression test asserts no rendered element carries an embedded newline.
- The repository's `slop` theme now loads again. Its `colors` block carried two roles the theme schema no longer defines — `separator` and `chatModeBorder` — and the schema is strict (`additionalProperties: false`), so either key made the whole file invalid and Pi fell back to the system theme with `/colors/separator: schema is false` at startup. Both keys are removed and the file now carries exactly the schema's required and optional roles. Neither role is read by the current UI, so the rendered palette is unchanged.

## 2026-09-28

### Changed

- The top-level agent no longer recommends a hard tool restriction. The README's **Orchestrator-only mode** section — which told users to set `defaultTools: ["subagent", "ask_user_question"]` and strip the main agent's `read`/`bash`/`edit`/`write` — is replaced by an **Orchestrator preference** section that frames delegate-first behavior as a soft `AGENTS.md` instruction. The top-level agent keeps its write tools so it can handle simple tasks directly or follow an explicit user request without a per-invocation override; `defaultTools` is still noted as available for anyone who wants the hard restriction.
- `worker` is now a leaf agent. It no longer receives a restricted `scout` tool, so it cannot spawn any subagent; it does its own reconnaissance with `read`/`grep`/`find`/`ls`. Its frontmatter keeps full `write` access (`[read, bash, edit, write, grep, find, ls]`) and the prompt now says so explicitly instead of pointing at the scout tool. `researcher` and `scout` still receive their injected leaf tools (firecrawl / git-history) through the same `customTools` path, which is now the only consumer of that path. A regression test asserts that a worker session gets no injected custom tools and no `subagent`/`scout` tool while retaining `write`.

### Removed

- The worker-side restricted scout tool: `createScoutTool` and the `WORKER_AGENT_NAME`/`SCOUT_TOOL_NAME` exports in `extensions/subagents/index.ts`, the `childTools` dependency that wired it, its §R10.6 test coverage in `index.test.ts`, and the worker prompt's scout-delegation instructions. `scout` remains spawnable directly from the orchestrator via the general `subagent` tool.

## 2026-09-25

### Added

- Project agent skills are now reproducible across machines. The [skills CLI](https://github.com/vercel-labs/skills) (skills.sh) lockfile `skills-lock.json` is committed, pinning the six `mattpocock/skills` project skills installed in `.pi/skills/` (domain-modeling, grilling, prototype, research, setup-matt-pocock-skills, wayfinder) with per-skill source, path, and content hash. On a fresh clone, `npx skills experimental_install` in the repository root restores the exact pinned skills, and `npx skills update -p` refreshes them within the locked sources (re-committing the lockfile propagates versions to everyone else). The README documents the restore step, and the generated `.pi/` directory is gitignored since the lockfile is the source of truth.
- A repository-owned `unslop` skill ([`skills/unslop/SKILL.md`](skills/unslop/SKILL.md)) that cuts AI tells from writing. It is a user-invoked skill (`disable-model-invocation: true`) whose numbered rule set (stable ids, gaps kept for removed rules) covers content, language, style, communication artifacts, filler, jargon, and plain speech. The install script now also links the `skills/` category, so `skills/unslop` is symlinked into `~/.pi/agent/skills/` like the extensions.

## 2026-09-24

### Added

- The README's install instructions gained an **Orchestrator-only mode** section: setting `defaultTools: ["subagent", "ask_user_question"]` in Pi's settings (`~/.pi/agent/settings.json` or project-local `.pi/settings.json`) strips the main agent down to exactly those two tools, so all work is delegated to subagents. Documented why it works (extension tool names are valid `defaultTools` entries, and configuring the setting suppresses the auto-enable of other extension tools), plus the recommended pairing with an orchestrator instruction in `AGENTS.md` and per-invocation overrides (`pi -t read,bash,edit,write`).

### Changed

- Migrated `ask_user_question` from the compatibility package names `@mariozechner/pi-coding-agent`, `@mariozechner/pi-tui`, and `@sinclair/typebox` to the canonical `@earendil-works/pi-coding-agent`, `@earendil-works/pi-tui`, and TypeBox 1.x `typebox` imports used by current Pi releases. Added focused extension tests and a repository test that rejects legacy imports in active extension sources.

## 2026-09-19

### Added

- `scout` can now read git history, token-efficiently, without gaining `bash`. Two purpose-built leaf tools (spec `SUBAGENTS_EXTENSION.md` §R12) are injected into scout child sessions through the same `customTools` path as the researcher's firecrawl set, so the frontmatter allowlist stays `[read, grep, find, ls]`: `git_history` returns one compact line per commit (`short-hash date author: subject`), follows a file through renames (`--follow`) when a `path` is given, defaults to 30 commits (`--max-count`, hard cap 100) with merges excluded, accepts `since`/`until`, and optionally adds a compressed per-commit `(N files, +I/-D)` shortstat; `git_show` inspects a single commit as a `--stat` summary, returning the patch only when `includePatch` is set. Both cap stdout at 32 KB, truncated on a line boundary with a marker naming the narrowing knobs — the 16 MB process `maxBuffer` is deliberately separate, deciding when a runaway command is killed rather than what reaches the model — run `git` via `execFile` with no shell and a fixed subcommand per tool, reject leading `-` and control characters in caller-supplied positionals, and turn a non-repo workspace, a repo with no commits yet, or an empty match set into one plain sentence. A `path` filter defeats git's own rename detection, so the `git_show` description and the scout prompt both say to omit `path` when tracing a rename. New files: `extensions/subagents/git-history.ts` (pure argv builders and log parser/formatter, injectable runner) and `git-history.test.ts`; the git calls also get deterministic tool-call-summary targets (`path`/`ref` for `git_history`, `commit` for `git_show`).

### Changed

- The `execFile` runner used by the injected CLI-backed tools moved into `extensions/subagents/cli.ts`; `firecrawl.ts` now delegates to it, so the researcher's web tools and the scout's git tools share one abort/error-handling seam (no behavior change).

### Fixed

- The date-adjusted Copilot quota-tier test no longer depends on the calendar day the suite runs: it pins the clock (`setSystemTime`) instead of asserting that a fixed ratio lands in the hex tier, which cannot hold on every day of a month.

## 2026-09-17

### Added

- Subagent model fallback gained two capabilities (spec `SUBAGENTS_EXTENSION.md` §R4): **per-entry thinking-level pins** — a `model` entry may end in an `@level` suffix (e.g. `github-copilot/gpt-5.6-luna@max`) to pin the thinking level for that chain entry alone; the split happens on the last `@` so model ids may legally contain one, and an unknown level fails the spawn with a clear diagnostic. And an **always-on parent fallback** — the orchestrator's current model is appended as the final entry of every resolved definition chain (deduped by ref id, so a definition listing the parent's own model does not run it twice), meaning an exhausted or unavailable list (e.g. the local server down) lands on the orchestrator's model instead of failing the spawn. Requested-level precedence: per-spawn `thinkingLevel` param > entry pin > definition default; a per-spawn `model` override stays definitive with no fallback net.
- The bundled subagents now ship explicit model chains: `scout` and `researcher` run `local-qwen38/unsloth/Qwen3.8-27B-GGUF:Q4_K_M@medium` (local llama-server, zero cost) → `github-copilot/gpt-5.6-luna@max` → the orchestrator's model; `worker` runs the same local primary → `github-copilot/gpt-5.6-terra@medium`, with `thinkingLevel: medium` as the default so its parent fallback entry also stays medium (worker is deliberately medium-only, never higher).

### Changed

- Tuned the bundled subagents' model chains: `scout` and `researcher` now pin `github-copilot/gpt-5.6-luna@xhigh` (was `@max`) in their cloud fallback entries, and `worker` moved from `github-copilot/gpt-5.6-terra@medium` to `github-copilot/gpt-5.6-luna@max` — worker is no longer medium-only, while its `thinkingLevel: medium` default still covers the local primary and the parent fallback entry.
- The footer's per-subagent cost breakdown now renders in a fixed, stable order: the orchestrator's share (`O:`) first, then the bundled agents in the order `S:` (scout), `R:` (researcher), `W:` (worker), then user-defined agents by initial letter in the order they first appeared in the session. Previously the order followed whichever subagent results first appeared in the session, so the same agents could appear in different positions over time.

## 2026-09-14

### Added

- A third bundled subagent, `researcher`, for live-web research. It runs read-only against the workspace (read/grep/find/ls) and — unlike the other roles — has no `bash`. Its live-web surface is a set of purpose-built `firecrawl_*` tools (`firecrawl_search`, `firecrawl_scrape`, `firecrawl_map`, `firecrawl_crawl`, `firecrawl_research`, `firecrawl_developer`) injected into the child session through the existing `childTools` path (the same wiring that gives a worker its restricted scout tool). Each tool wraps one firecrawl CLI subcommand via `execFile` (no shell): the subcommand and its primary argument(s) are typed parameters and extra flags ride in an `options` string array of individual argv tokens, so the researcher cannot run arbitrary commands. It returns a compressed report (`Summary` / `Findings` / `Sources` / `Gaps`) where every claim carries a source URL. New files: `extensions/subagents/agents/researcher.md` (agent definition, `bash` removed) and `extensions/subagents/firecrawl.ts` (the tool set, unit-tested in `firecrawl.test.ts`).

### Changed

- Transient provider/stream failures (dropped h2 streams, connection resets, timeouts, overload) are now retried on the **same** model up to twice with short backoff before any model-chain fallback (`spawn.ts`, §R4.2a). Previously a mid-stream upstream disconnect on a single-entry chain — the common case for definitions without a `model` list, which run on the parent's model — returned a truncated partial report marked `[failed]` with no retry, forcing the orchestrator to notice and re-dispatch manually. Spent usage folds into the child total (§R11.6); each retry is noted in diagnostics. Non-transient failures (auth, bad request) skip straight to chain fallback as before.
- The `typebox` test mock is now centralized in `extensions/test/pi-mock.ts` (`installTypeboxMock`, a superset of the shapes the subagents schemas use). Bun's `mock.module` registry is process-global across test files, so the subagents suites previously each registered their own inline `typebox` stub and whichever file loaded later won — a superset stub shared by all suites removes that poisoning (surfaced by the new `firecrawl` suite).

## 2026-09-11

### Added

- The subagents extension's TUI rows now render their own shell per spec §R11 (SUBAGENTS_EXTENSION.md): each subagent/scout row is framed by a border in the role color while running (worker accent, scout muted) shifting to the status color when settled, with no background tint and line-level truncation to terminal width. The live row shows a two-line header — role · task excerpt, then model · effective thinking level · elapsed · running tokens · live cost (4-decimal) — with the last 3 tool-call summary rows and last 3 content lines collapsed (all expanded). The settled expanded view appends the full persisted tool-call list (capped at 1000 with an omission marker); content lines are dropped at settle. A failed fallback attempt's partial usage folds into the child's returned usage total and is noted in diagnostics.

## 2026-09-10

### Added

- A new `subagents` extension that replaces the deprecated `subagent` extension (spec: `SUBAGENTS_EXTENSION.md`). It registers a single blocking `subagent` tool on the orchestrator; each call spawns an isolated, ephemeral, non-interactive child session whose entire context is the self-contained `task` brief. Bundled agent definitions ship with the extension: `worker` (general implementation work, self-selects skills, can spawn read-only scouts at depth 1 via an injected restricted tool) and `scout` (read-only exploration returning a compressed report with exact `file:line` references).
- Agent definitions are markdown files with a closed frontmatter set (`name`, `description`, required `tools` allowlist, ordered `model` fallback list, `thinkingLevel`, `skills` on/off). Bundled definitions live inside the extension; a same-named file in `~/.pi/agent/agents/*.md` overrides one. Discovery is fresh on every spawn, and a corrupt definition fails only its own spawn.
- Model fallback: at spawn, entries without valid auth are skipped; a runtime provider failure transparently retries the task on the next entry in the list; an exhausted list fails the spawn with per-candidate diagnostics. A per-spawn `model` or `thinkingLevel` override replaces the definition's list/level entirely, with the thinking level clamped by the platform.
- Structured output contract: every child report ends with a fenced JSON footer (`openQuestions`, `decisionPoints`, `filesTouched`) that the extension parses with graceful degradation (unparseable footers never fail the child). Extension-appended provenance records the model actually used, requested vs effective thinking level, and fallback/cancellation/parse diagnostics.
- Result transport: in-context results are capped at 10KB; oversized reports overflow to a session-scoped temp file (`$TMPDIR/pi-subagents/<session-id>/<spawn-id>.md`) whose path is referenced in the truncated in-context copy, with the full payload also available in the tool result's details.
- A per-session `SpawnScheduler` enforces a concurrency cap (default 4, configurable via `~/.pi/agent/configs/subagents.json`) and queues excess spawns. Esc cancels running and queued children, each returning a partial-result report. A failing child never cancels its siblings.
- Custom TUI rendering for subagent tool calls: collapsed status line per child (role, task excerpt, status, elapsed, usage) with the child's streamed output relayed live while running, and the final structured report (result body, decision points, open questions) rendered distinctly.
- Live subagent activity view: while a child runs, its tool call is relayed as one-line summaries (`status marker · tool name · single primary target` — file path, command head, task excerpt, or URL; recent five collapsed, all expanded), the last three raw content lines of its visible generated text (per-line capped with an ellipsis marker), the child's current model, and a best-effort accumulated cost once the first usage-bearing message settles. Thinking output is never shown.
- Subagent cost accounting in the footer: each subagent tool result now returns the child's total session usage (`getSessionStats()`-derived: input/output/cache tokens and cost, including nested scout spawns), so `/session`, RPC, the built-in footer, and this repo's custom footer all reflect child spend automatically. The custom footer folds tool-result usage into its totals (skipping only errored/aborted assistant messages) and shows a per-child cost breakdown keyed by agent name (`W:`/`S:` for the bundled agents, initial letter for user-defined); child costs are shares of the total, never added on top.

## 2026-09-03

### Added

- `/analyze-and-plan` now handles ambiguous tasks through sequential top-level `ask_user_question` clarifications. Its final action can continue analysis, automatically run the implementation-and-review workflow, or create a resolved implementation-ready handoff for later `/implement-and-review` execution. Synthesized planner output records `## User decisions` and `## Final action`. The existing `{parent}` handoff preserves those resolved constraints.
- A new `ask-user-question` extension that registers an `ask_user_question` tool, letting the agent pause execution and ask the user a single question through Pi's interactive TUI. It supports free-form text input, single-select option lists, and multi-select checklists (`multiSelect: true`); whenever options are provided, an "Other" entry is always available for custom answers. Results carry structured details (status, question, mode, answers) with dedicated call and result rendering, and pop-up-style tools serialize through a shared UI mutex so overlapping TUI prompts cannot collide.
- The `subagent` extension now creates a bounded handover for every completed agent attempt, stores it in the session’s tool-result details, and automatically supplies active-branch handovers to later subagents. The parent orchestrator can inspect the ledger with the new `handover` tool.
- Every delegated subagent now receives a bounded (36 KiB), compaction-aware reference transcript of the active parent-session conversation before its handover ledger and assigned task. This gives `/analyze-and-plan` (and all other subagent workflows) the previous conversation context it previously lacked: the canonical compaction summary is always preserved when present, then the newest active messages are retained within the byte budget, with an omission marker where older context is dropped. Truncation is UTF-8-safe and never splits a surrogate pair.

### Changed

- The `ask_user_question` extension's prompt guidance now instructs the agent to always use the tool when presenting two or more options or next-step choices, rendering decision points as interactive tool options rather than prose in its reply.
- The `footer` extension's context segment now shows the used context size in tokens next to the percentage (for example `23.1k/1M`), using a `k` suffix below 1M and `M` from 1M up.
- The `footer` extension now refreshes itself after compaction (manual `/compact` or automatic): the context segment shows the size of the rebuilt context (compaction summary plus kept messages) instead of the stale pre-compaction usage, and the tokens and cost segments reset to count only session activity since the latest compaction.
- Planner results now include a structured clarification-question contract and, after synthesis, stable `## User decisions` and `## Final action` sections. `/implement-and-review` treats handed-off decisions as binding constraints, while still accepting command arguments as additional user decisions.
- `/analyze-and-plan` now reproduces the complete planner result verbatim in the conversation before asking clarification or final-action questions, so the proposed plan is visible before anything is answered.
- The `/analyze-and-plan` final-action question now reads `Ready to proceed with implementation?`. Ready-to-implement plans omit the analysis action, and the follow-up option for non-ready plans is labelled `No, analyse with new information`.

### Fixed

- The `require-ripgrep` extension moved to an `extensions/require-ripgrep/` subdirectory with `index.ts` as its entry point. Its `rules.ts` helper module and `rules.test.ts` test file no longer sit directly in the extensions directory, so Pi stops trying to load them as standalone extensions and no longer reports "Extension does not export a valid factory function" errors for them.
- The `require-ripgrep` extension now explicitly prohibits `grep`, `egrep`, and `fgrep` in Bash pipelines, and its rejection guidance explains how to replace post-filtering with an `rg --glob` exclusion.
- Delegated Pi processes now exclude the `subagent` tool. Only the top-level orchestrator can start agent attempts; subagents cannot create nested subagents.

### Enhanced

- The `require-ripgrep` extension now appends a dedicated `## Bash search` section to the system prompt on every turn, so the ripgrep-only rule and `rg` flag semantics (pattern flag is `-e`; `-E` is encoding, not extended regex) are visible even before the model reaches for `grep`. Its detector also recognizes `grep`/`egrep`/`fgrep` in command-substitution and interpreter positions — `$(…)`, backticks, `xargs`, and `bash -c` strings — and its block guidance now includes the `rg` flag differences.

## 2026-07-27

### Fixed

- The `subagent` extension now requires an explicit invocation mode (`single`, `parallel`, or `chain`) and discards stale fields from other modes before validation. This prevents chained workflows such as `/analyze-and-plan` from failing when a provider retains fields from an earlier single or parallel tool-call shape.

## 2026-07-24

### Added

- A global `require-ripgrep` Pi extension that overrides the search tool metadata to advertise its ripgrep (`rg`) implementation and blocks direct `grep`, `egrep`, and `fgrep` invocations through Pi's `bash` tool, returning an actionable `rg` replacement message.

## 2026-07-23

### Added

- The footer cost breakdown now shows the top-level orchestrator's cost first as `O:$…`, followed by the costs of any workflow subagents.
- A reusable Pi agent configuration collection with installation instructions for agents, extensions, prompts, and themes.
- A bounded development workflow with `explorer`, `planner`, `implementer`, and `reviewer` agents, plus planning and implementation/review prompt templates.
- A `subagent` extension for isolated delegated Pi processes, supporting single-agent, parallel, and chained execution; live progress; usage reporting; cancellation; configurable agent scopes; and model fallback.
- A configurable two-row footer extension with model and Git details, context usage, token and cache metrics, cost reporting, GitHub Copilot quota information, path display, and customizable layout, colors, icons, and segment options.
- The `slop` interactive color theme.
