# dsh-tui-find

![dsh-tui-find cover](./assets/dsh-tui-find-cover-title.png)

**Cross-session full-text search for dsh-TUI** — instant incremental search across all local dsh sessions (zstd frame chains + plain JSONL): read the context, copy the text, resume the session.

[中文说明](./README.md) · MIT · Zero runtime dependencies

- Repository: https://github.com/xiaoxiaohaigui/dsh-tui-find
- npm: https://www.npmjs.com/package/dsh-tui-find

## What it is

With [dsh-TUI](https://github.com/ccch1mneyyy/dsh-TUI) 0.22.1 and DSH 0.4+, `/resume` searches the selected workspace. If you forget which project a conversation belongs to, use `/find` to search all local workspaces, jump to a matching message, read its context or copy the original text.

- **Instant**: fzf-style in-memory filtering with results streaming in as the scan runs; multi-term AND, JS regex, pinyin (full readings / initials), title-only mode, time windows.
- **Readable & copyable**: the split layout (list on the left, conversation reader on the right, styled after /resume) or a full-screen preview — anchored on the hit with highlighting, one-key copy of the text or the log path.
- **Resumable**: `↵` resumes the session with double confirmation; context menu on right-click.
- **Always in the sidebar**: the same single-column list also lives in a right-column panel — search straight from the sidebar and click a row to continue reading in the full-screen scene.

![The full-screen search scene: results grouped per session on the left, the read-only reader on the right, hits highlighted](./assets/dsh-tui-find-scene.png)

## Install

```bash
dsh plugin --profile dsh-tui add -w dsh-tui-find@latest
```

Replace `dsh-tui` with your actual profile name (a directory under `$DSH_HOME/profiles/`; the default root is `~/.dsh` when `DSH_HOME` is unset). The CLI registers the package into the profile's bundle list and applies the bundled `cordis.patch.yml` automatically — no config editing needed; restart dsh-TUI (or run `/restart`) after install / upgrade / removal — the host's `/reload` never reloads plugin code.

Local development install: `npm install && npm pack` (the prepack hook builds and runs the full test suite), then `dsh plugin --profile dsh-tui add -w ./dsh-tui-find-<version>.tgz`; never install the source directory directly.

## Upgrade & uninstall

Upgrade = re-run the install command (idempotent); if the version doesn't move, `npm cache clean --force`, then verify via `/plugins` after a restart. Uninstall: `dsh plugin --profile dsh-tui remove -w dsh-tui-find`, then restart.

If the profile's `package.json → dsh.profile.bundles` still lists the entry (CLI version differences), delete it manually; settings saved through `/settings` live on the host side (the `settings.yaml` user layer on `@deepseek-ai/dsh-settings` ≤0.1.6, the profile patch `cordis.patch.yml` on ≥0.1.7) and reapply after a reinstall. Uninstalling only affects this plugin: session data is strictly read-only and untouched.

## Usage

| Action | Description |
|---|---|
| `/find <query>` | Jump straight to results (space-separate multiple terms) |
| `/find` | Open the full-screen search scene |
| `Alt+F` | Global entry: one press opens the scene, **a second press inside it closes the scene** (remap or `off` via `shortcut`) |

### The full-screen scene

| Key | Action |
|---|---|
| any character | Instant filtering; an empty query lists recent sessions |
| `↑↓` / `PgUp` `PgDn` | Move between entries / page |
| `Tab` | Split layout: expand / hide the workspace column (shown by default — see `workspacePane`; the scope follows its selected row — see below); classic layout: scope (this repo ⇄ all) |
| `Alt+T` | Time window (all ⇄ last 7 days ⇄ last 30 days) |
| `Alt+R` / `Alt+N` | Regex matching / title-only search |
| `→` / `←` | Split layout: `→` focuses the reader pane, `←` returns to the list and one more `←` enters the workspace column |
| `Alt+P` | Classic layout: open the full-screen preview (anchored on the hit, highlighted) |
| `Alt+C` / `Alt+E` | Copy the hit's text / fold, unfold this session's hits (the row-end `▸ (+N)` badge's own action) |
| `Alt+H` | Keyboard-help panel |
| `↵` / `Esc` | Resume session (double confirmation) / clear the query, go back, exit |

Mouse: left-click selects, hover highlights, the wheel moves the selection by the host's own notch size (about 3 rows per notch; inside the reader it scrolls the reader, over the workspace column it walks the workspaces). A session with more than three hits carries a `▸ (+N)` badge at the right end of its last visible hit row — click it to reveal the session's remaining hits (it turns into `▴ less` in place); it is the one control whose click does not follow the row, which selects and opens the resume confirmation. Right-click opens a context menu: copy message text / copy session log path / resume this session.

- **Layout** is picked by the `layout` config: `split` (default) shows the list and a conversation reader side by side on terminals ≥ 100 columns (styled after the /resume browser) — the selection anchors the reader, the pane scrolls / copies / right-clicks on its own, and `→` focuses the pane while `←` returns to the list (`Alt+P` is not used in split); narrower terminals fall back to the single column automatically. Split opens with the workspace column already on the left, so `/find` starts on "workspaces + list + reader" (set `workspacePane: false` to start two-column; `Tab` still hides / expands the column in the scene — see below). `classic` keeps the single-column list with the full-screen `Alt+P` preview, where `Tab` still toggles the scope.
- **The reader has no cursor**: `↑↓` scroll it line by line, `PgUp`/`PgDn` and the wheel move it by page / notch, and `n`/`N` jump to the next / previous hit outside the window (wrapping). `Alt+C` copies the current hit (the one n/N is parked on, or the nearest hit above the viewport after free scrolling; the top message when the session has no hits). When a hit sits too deep in its message for the viewport, the reader opens windowed onto the hit's own line instead of parking on a message head that hides it.
- **Results** are grouped per session, the first 3 hits show per session (`(+N)` hint), most-recent-first; the scan starts the moment the scene opens and results stream in, with live progress in the header.
- **Warm-up**: about 10 seconds after startup the plugin pre-builds the index in the background (disable via the `warmup` config), so the first `/find` opens instantly; while the background index runs, an "indexing n/m" row sits above the prompt — click it to cancel. The warm-up only moves the cold decode into idle time; it does not reduce total decoding.

### The workspace column (split layout)

The third column — shown by default in split, and opened with `Tab` when `workspacePane` is off — is the visible form of the search scope: "All sessions" is pinned on top and every workspace the sweep found gets **two lines** (most-recently-used first) — the first carries the workspace name (the path's last segment) and the **session count** at the row's end, the second carries its full path (`~` for home, tail-kept when the column is narrow). The count follows the same rule the scope itself runs (exact cwd, subdirectories, and the resumed-into-a-subdirectory inverse; containers such as home, drive roots and UNC roots match exactly). The time window (`Alt+T`) and the query filter the middle column further, so the number can exceed what the list shows at that moment.

| Key / action | Effect |
|---|---|
| `←` (from the session list) | Enter the workspace column; press `Tab` first while it is hidden |
| `↑↓` / `PgUp` `PgDn` | Move the selection / page it by one viewport — **selecting IS applying**: the middle column and the reader follow immediately |
| `↵` / `→` | Hand the keyboard back to the session list |
| `Esc` | Back out one layer (workspace column → list) |
| hover / click | Tint only / select and hand the keyboard back (hover never switches the scope — a pointer passing over the column must not change it) |
| wheel | Move the selection (one notch = the host's ±3 rows, the same step the session list uses) — no keyboard focus needed, and selecting applies |

- **The scope IS the selected workspace**: "All sessions" means no scope at all; a workspace row matches that path (its own cwd, its subdirectories, and sessions resumed into a subdirectory) — the same semantics the old "this repo" scope had, as a list instead of a two-state toggle.
- **The full-width selection fill follows the keyboard**: the selected workspace only fills while the workspace column holds the focus, and the selected session row only fills while the list does. With the focus in the other pane (the reader included), both keep their text highlight (`❯`, the bold / highlighted title) and drop the fill — one filled focus per screen.
- **Both prompts follow the scope**: the search card's placeholder and the empty-list hint spell the current range, and a deep path keeps its **tail** (the last segment is what tells one workspace from another).
- **The opening row** still comes from `defaultScope` (`all` → all sessions, `repo` → the live workspace); a scope handed over by the sidebar panel wins over it.

### Global shortcut

The default is `Alt+F`, not `Ctrl+Shift+F`: mainstream terminals reserve that chord for their own find UI and intercept it. On a conflict, remap via the `shortcut` config to any combo carrying `Ctrl` or `Alt`.

- The entry is a **toggle**: pressing the same combo inside the scene exits it right away (from the list, the confirm, the preview or the help sheet alike), and the key follows the `shortcut` config. The `Alt+H` sheet spells the effective combo, and an `off` entry drops that row.
- Remapping onto a scene key (`alt+h`/`alt+t`/`alt+n`/`alt+p`/`alt+c`/`alt+e`) is **not** refused by the host — but the entry wins inside the scene: that key exits instead of doing its scene job. The plugin logs a warning and raises a toast when the binding lands, and the scene's hint line keeps naming it as taken by the entry.
- The other way round, **some combos belong to the host itself and a remap onto them never takes effect**: `alt+r` (the host's Continue), `alt+s`/`alt+v`/`alt+z`, and `ctrl+b`/`ctrl+e`/`ctrl+g`/`ctrl+k`/`ctrl+l`/`ctrl+o`/`ctrl+p`/`ctrl+q`/`ctrl+r`/`ctrl+t`/`ctrl+v`/`ctrl+z` and friends (the full set follows the host's own action bindings). The registration is refused and **the plugin keeps the previous binding** (still `alt+f` by default); the scene's hint line then reads "refused — the entry is `Alt+F`". The settings card keeps showing the value you typed, so trust the hint line.
- The toasts on these paths all start with `dsh-tui-find: `, so the host's shared notification frame says who is talking.

### Sidebar panel

dsh-TUI 0.13.0 added the right column, and the plugin registers a "Search" panel there (`⌕` tab) that carries the single-column list from above: search straight from the sidebar instead of opening the full-screen scene first.

| Key / action | Effect |
|---|---|
| any character | Edits the query in place (while the panel is focused the keyboard belongs to it: plain keys nobody consumes are swallowed by the host, so nothing leaks into the chat input) |
| `↑↓` / wheel | Move the selection (`PgUp`/`PgDn` do nothing — see Known limits) |
| `Tab` | Switch the search scope (this repo ⇄ all sessions) — the scene's key, confirmed in the same words on the status row |
| `Shift+Tab` / the `▸ (+N)` badge | Fold / unfold the session's hits |
| `↵` / a click on the **already-selected** row | Open the full-screen `/find`, seeded with this query, row and scope (reading, copying and resuming live there) |
| `Esc` | Clear the query; an empty query hands Esc back to the host (focus returns to the chat) |
| `←` `→` | Host fallback keys: cycle panels (the only plain keys the panel leaves unconsumed — `z`, digits, `[`, `]`, `+`, `-` are taken as query characters) |
| hover / click | Move the selection / select; a second click on a selected row opens the scene |

**Enabling and turning off**

- **Tick it once if the panel is missing after install** (0.13.0–0.16.1, the pre-#1695 hosts): `/settings › Sidebar › Enabled panels` lists the plugin panel as a checkbox row (described as `Plugin panel (act1)`); **ticking writes `<actN>:search` into the persisted layer**, which survives restarts. To reorder or type ids by hand, use the page's "Advanced: edit raw panel list" row (durable forms only). Why: a registration only appends the id to the *live* `sidePanel.panels` list, and these hosts then overwrite that list with the persisted value (at startup and on every `dsh-tui.sidePanel` write); hosts from 0.15.0 on (upstream #1441) merge registered-but-unpersisted ids back, but on the maintainer's 0.16.1 it still needed a tick once — so tick when it is missing.
- **Turn it off for good with `panel: false`** (the settings card's front page): the plugin registers nothing at all; on hosts up to 0.16.1 untick that row too, or the sidebar keeps a host-named empty tab `Search` (rendering the first enabled panel) — hosts from #1695 on no longer leave that tail, but the old persisted value remains, so untick it once to clear it.
- **From upstream #1695 on (merged into main 2026-10-22; shipped from 0.17.0)**: a panel without a verified Component identity is *temporary* (`session:act<N>:search`); ticking takes effect immediately and is never persisted, and the next start brings the panel back by itself — so **there is no "tick it once to remember it" any more, and none is needed**. A stale `act1:search` cannot be mapped to the new number and is labelled "old anonymous address" — delete it.
- The id is assigned by the host and the plugin only controls the `search` segment: `actN` is handed out in activation order and can change on every re-registration, so **never copy a machine's id into config** (the plugin addresses its own panel by the `:search` suffix alone). Timing and migration details: `docs/decisions/2026-10-22-host-panel-identity-1695.md`.

**Shared with the full-screen scene**

- One scanner, one in-memory index, and one "one sweep at a time" rule: a panel search makes the background warm-up yield, and opening the scene aborts the panel's sweep (coming back rebuilds instantly from the warm cache).
- Time window / regex / title-only / pinyin follow the config; **the scope** can be switched in the panel with `Tab`, per activation and never written back — `/find` and the shortcut still start from `defaultScope`, while the scene the panel hands over to carries its current scope.
- The host mounts a plugin panel only while it is in the foreground, but the query, the index and the selection are owned by the plugin: switching away and back keeps state and never resets the query. **Coming back re-runs one sweep** (new sessions and messages just written must be searchable): unchanged logs cost a single stat, grown logs resume from the watermark, a log written within the last second pays one re-proof read; the list and the selected row stay put and are replaced wholesale when the sweep lands.

**Known limits**

- **`PgUp`/`PgDn` do not reach the panel** (0.13.0–0.20.1; 0.20.1 ships the same guard, re-checked in source on 2026-11-15, not yet re-tested key by key on a real terminal): the host's paging guard `return`s from the `(key.pageUp || key.pageDown) && fullscreen` branch — including while the panel has focus — and that `return` leaves the one `useInput` callback that owns the panel's only dispatch point (`sidePanel.handleKey`, further down in the same callback), so the panel can never see the key. The plugin keeps its branch, so moving the dispatch ahead of the guard would light it up; paging in the scene and its reader is unaffected.
- **No usable `Ctrl`/`Alt` combos** (the host routes those to the chat; from 0.18.0 the keymap paste chord is dispatched to the panel first and then swallowed by the host, so it stays unusable), so the only modifiers available are `Tab` and `Shift+Tab` — `Alt+E` from the scene cannot reach the panel, which is why folding lives on `Shift+Tab`.

**IME**: the candidate window follows the sidebar query caret. On 0.21.0+ the plugin reads the cursor hooks and character widths from the bundled host UI. If the internal layout changes, the panel falls back to a painted caret. Candidates may appear at the bottom and some emoji or combining marks may shift the caret. Use full-screen `/find` in that case. While the query row is empty and the panel holds the keyboard, the row paints the cursor only: composition is invisible to the plugin, so a placeholder would be shoved around by the pre-edit.

### @ completion in the prompt box (0.20.1+)

From dsh-TUI 0.20.1 on, the plugin contributes rows to the composer's `@` completion popup: type `@keywords` and it answers from the session index this plugin has already built, in the same card as file names. The use case is narrow on purpose — "we talked about this before" — without opening `/find` first and copying the result with `Alt+C`.

| Field | Content |
|---|---|
| Row label | The session's title plus its short id (`Some session title [abc12345]`), kept within 80 columns; an untitled session shows its id alone |
| Row detail | How many places matched inside that session |
| What it inserts | A continuation prompt: `Picking up <keywords> from the session "<title>":` — you append what you actually want done. The short id is **not** in the sentence: it exists for the human picking a row, and inside a prompt it is noise the model cannot resolve |

**Where the line is (deliberately)**: that sentence is ALL it inserts — never the matched message body, never an `@` token, never a tool invocation. A completion popup is a completion popup, not a channel for moving conversation text into a prompt; read the original with `/find`.

The sentence is phrased as a **continuation**, not a citation, and that is deliberate too: the plugin gives the agent no way to read a past session, so "referring to the discussion in…" would put the model in a position where inventing is the only move. "Picking up … from the session" is honest and hands the thread back to you.

**What answers**: the same scanner and the same in-memory index as `/find` and the sidebar panel, so all three agree about which sessions exist and what is in them. Matching follows the config (case sensitivity, pinyin, title-only, regex — in regex mode the whole text after `@` is one pattern); the index shape (`indexTools` / `indexThinking` / `showSubagentSessions` / `maxMessageChars` / `sessionRoot`) refreshes quietly on the next keystroke after it changes.

- **Always scoped to all sessions**: this seam hands the provider no cwd, and a repo-scoped search with nothing to compare against matches nothing — the label and detail are the disambiguation a cwd would have provided.
- **The first `@` of a cold process may come back empty**: the host gives every provider 300 ms per query and the plugin answers from memory only — it never decodes a log inside that budget. The index normally comes from the background warm-up or from the scene/panel sweep; when nobody has swept yet the plugin starts one pass in the background (for `@` alone: it takes no slot in the one-sweep-at-a-time discipline and preempts neither the panel nor the warm-up), and the next keystroke finds it ready.
- **Turn it off with `mention: false`** (the settings card's front page): the provider is **released from the host** (not left mounted and muted), so `@` falls back to file names; flipping it back re-registers immediately, no restart.

**Known limits (both decided by the seam itself)**

- **Ordering**: the host appends provider rows whose label the fuzzy matcher did not score AFTER every file row, and the popup shows 6 rows. So when the same words hit both file names and (only) session bodies, the session rows fall outside the window — narrow the `@` query to a word only the conversation contains, or use `/find`.
- **The first query can be slow**: the host budgets 300 ms per provider, and `complete` runs synchronously (the host side is only a timer, it cannot preempt). On a multi-thousand-session library the FIRST query pays one pinyin-fold build (measured ~350 ms at 3000 sessions; 14-19 ms per keystroke afterwards; the background warm-up usually absorbs that first build).

## Search semantics

- **Indexed**: user messages, assistant text, session titles; tool-call summaries with `indexTools`, thinking text with `indexThinking`.
- **Matching**: case-insensitive substring by default (CJK-correct by construction, no segmenter); multi-term AND (double-quoted phrases keep their inner spaces, at most 16 terms); regex mode treats the whole query as ONE pattern — no term splitting.
- **Pinyin** (on by default, disable via `pinyin`): letter-only terms also match Chinese — full readings (`zhangsan` → 张三), default-reading chains (`zhongqing` → 重庆), initials (`zs` → 张三, `bjdx` → 北京大学 — one letter per character, contiguous across words); full readings match from a syllable start (a syllable tail never joins the next character's initial); polyphones use every reading, ü is written as v; a 3500-character reading table ships built in, out-of-table characters fold to themselves; regex mode is never pinyin-expanded.
- **Title-only** (`Alt+N` toggles live): session titles only, message bodies excluded — for "find that session"; untitled sessions cannot match.
- **Sub-agent sessions** (hidden by default, enable with `showSubagentSessions`): a delegated sub-agent run is its own session log, so it enters neither the list nor the search index by default — the reason is not how many there are but what they are: the model's own work, not a conversation you opened, the same posture the `/resume` browser takes when it folds them away. The discriminator is the header's `origin: subagent`: a `/rewind` fork records a parent session too but is NOT a sub-agent run, and always stays visible. The header gives them their own count (`N sessions · M sub-agent sessions hidden`). The switch only decides delivery — a filtered log is decoded and kept in the in-memory index all the same, so flipping it on re-reads nothing and flipping it back loses nothing.
- **Default scope**: current repo (session cwd matched against the live channel cwd, the resume browser's semantics, subdirectory sessions included).

## Configuration

Override on the plugin row in `cordis.patch.yml` (all keys optional):

```yaml
- insert:
    - id: dsh-tui-find
      name: 'dsh-tui-find'
      defaultScope: 'all'        # initial scope: repo (default) | all
      defaultTime: 'all'         # initial time window: all (default) | 7d | 30d
      layout: 'split'            # scene layout: split (default, list + reader, needs >= 100 columns) | classic (single column + full-screen preview)
      workspacePane: true        # show the workspace column when /find opens (default on; Tab still toggles it, split only)
      panel: true                # sidebar search panel switch (default on)
      mention: true              # @ completion in the prompt box, answered from this plugin's index (default on; needs dsh-TUI 0.20.1+)
      caseSensitive: false       # case-sensitive matching (default off)
      regex: false               # start with regex matching on (default off; Alt+R toggles it live)
      pinyin: true               # pinyin matching (default on; letter-only terms also match Chinese via readings + initials)
      titleOnly: false           # title-only search (default off; Alt+N toggles it live)
      showSubagentSessions: false # show sub-agent sessions (default off; the /resume browser folds them away too)
      indexTools: false          # index tool-call summaries (default off)
      indexThinking: false       # index thinking text (default off)
      sessionRoot: ''            # manual session root override
      maxMessageChars: 4000      # per-message index character budget
      warmup: true               # background warm-up index (default on; off = /find scans on open)
      lang: 'auto'               # zh | en | auto (follow the host language)
      shortcut: 'alt+f'          # global entry combo: opens the scene, pressed again inside it closes it (ctrl or alt required; 'off' disables)
```

Every option except `lang` can also be edited in the TUI: `/settings` → the **dsh-tui-find (session search)** card. The card is two-level: its page keeps the everyday knobs (default scope, time window, layout, workspace column visibility, global shortcut) and three subpages — Matching, Indexing and Advanced — hold the rest (Enter opens one, Esc goes back). From dsh-TUI 0.17.0 on the screen is paged into tabs and the card gets its own **Session search** page (the tab strip appears once the screen holds more than one page; `Tab`/`Shift+Tab` or a click switches), so it no longer shares the host's General page; on 0.13–0.16 hosts there are no tabs and the card lists on one screen as before. Booleans/selects save on the spot, text drafts confirm with Enter; the card copy follows the TUI language. Where a save lands depends on the host's settings generation: the `settings.yaml` user layer on `@deepseek-ai/dsh-settings` ≤0.1.6, the active profile's patch (`cordis.patch.yml`) on ≥0.1.7.

`lang: auto` follows the dsh-TUI language chain: `DSH_TUI_LANG` → `~/.dsh-tui/lang.json` → OS locale → zh; a `/lang` switch applies immediately.

Session root is probed in order (first hit wins): the `sessionRoot` config (exclusive override) → the `DSH_TUI_SESSION_ROOT` env var → `$DSH_HOME || ~/.dsh` + `/sessions` → `~/.dsh-tui/sessions`.

## Privacy & safety

- **Read-only end to end**: logs are opened read-only; the history lock is never touched, history is never rewritten.
- **Minimal disk footprint**: conversation content lives only in memory, never on disk. The single written file is the watermark journal `~/.dsh-tui/dsh-tui-find/watermark.json` — paths plus byte/mtime/offset metadata only, never conversation text (0700/0600 + tmp+rename atomic write; `DSH_TUI_FIND_WATERMARK=off` disables it).
- **Generation naming**: dsh logs are named per format generation (`session.jsonl`, `session.vN.jsonl`, each with a `.zstd` variant). A session directory is read from its numerically highest generation, compressed winning within one — a retired generation left behind in a migration window is never indexed.
- **Incremental decode & tolerance**: appends decode only new frames, a same-size touch decodes nothing, shrink/rewrite/encoding flips fall back to a full decode; a torn final frame is recognized per RFC 8878 and skipped — never fatal, never residue.
- **Resume needs confirmation**: resuming discards the current context; `↵` asks twice, with a loud warning while the live session is still working.

## Development

```bash
npm install          # dev dependencies
npm run build        # tsc → dist/
npm test             # pretest builds and generates fixtures, then runs the full vitest suite
npm run verify:hosts # host matrix: isolated-copy host swap, one build+test each on 0.13.0 (supported floor), 0.20.1 (per-module) and 0.22.1 (bundled)
```

The suite covers frame-chain parsing, the scanner (change tokens and the stamp-tick guard, offset-watermark incremental decode, generation enumeration, sub-agent filtering), search (multi-term AND / regex / pinyin / title-only / time window / scope), the regex backtracking cost screen, the preview reader and the scene wiring (against the real host renderer, with mouse injection), the shared list model, host-generation dispatch and the settings card, and the entry combo's grammar and shadow table — see the cases under `test/` for the itemized list.

The host matrix runs the whole suite against the real 0.13.0 / 0.20.1 / 0.22.1 tarballs; add `--host 0.18.0` when touching the `@` provider — that is the pre-0.20.1 leg which exercises the structural soft probe's no-op posture; `test/admission.test.ts` also mounts the host's own scene, settings and **panel** runtimes (the panel service is 0.13.0+) so the plugin registers through the real services. A missing scene, panel or settings card therefore fails the matrix instead of waiting for a real-machine check.

## Requirements

- dsh-TUI **≥ 0.13.0** (v0.15 community-draft plugin system): 0.13.0 is the line that introduced the right column and `ctx.tuiPanels`, and it is this plugin's minimum supported host (`peerDependencies` says the same). Pre-0.13 hosts are unsupported and have no sidebar panel
- The sidebar panel ships with that baseline (0.13.0+ always has `ctx.tuiPanels`); a host build whose seam is missing still gets the soft fallback — zero registration, zero warnings
- **`@` completion in the prompt box needs dsh-TUI 0.20.1+** (`ctx.tuiMentions`); older hosts get no registration and no warning, and `@` keeps completing file names only
- Version policy and verification scope: `docs/decisions/2026-10-20-host-baseline-0-13.md`
- Node `^22.19 || >=24`; Windows / macOS / Linux

## License

MIT
