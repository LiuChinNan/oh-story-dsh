# Architecture

`oh-story-dsh` is a Cordis plugin loaded into DeepSeek Harness (DSH). The repository ships one product package, `@oh-story/dsh`, with Host and Browser entries.

## Ownership

| Surface | Owner |
| --- | --- |
| Workspace, Session, and durable history | DeepSeek Harness |
| Agent loop, provider, model, and credentials | DeepSeek Harness |
| Preset, sandbox, tools, permissions, and approvals | DeepSeek Harness |
| Chat, Trajectory, Todo, and Composer | DeepSeek Harness conversation UI |
| Novel craft and specialist personas | Oh Story Skills and Roles maintained in this repository |
| Creative file tree, editor, Markdown/JSONL preview, and file following | `@oh-story/dsh` Browser contribution |

## Component map

The block below is generated from `.ael/system.k` by `ael inspect --mermaid`. It is the boundary view of the same surfaces the table above names: a solid arrow is a declared `uses`, and a dashed red arrow is a `forbids`, meaning the two components may not reach each other in that direction. The diagram carries no ownership globs, statements, or invariants on purpose; read those with `ael map`, and the rules that apply to one file with `ael contract <path>`.

`scripts/tests/ael-component-map-sync.test.mjs` compares this block with the current output of `ael inspect --mermaid` and fails on any difference. A component, a use, or a forbid therefore cannot change in the documentation without changing `.ael/system.k` first, and the other way round; regenerate here with the same command.

```mermaid
flowchart LR
  subgraph group_dsh_5f_plugin_5f_bundle["dsh_plugin_bundle"]
    cmp_dsh_5f_plugin_5f_bundle["dsh_plugin_bundle"]
    cmp_creative_5f_workbench["creative_workbench"]
    cmp_dsh_5f_host_5f_adapter["dsh_host_adapter"]
  end
  cmp_knowledge_5f_tooling["knowledge_tooling"]
  cmp_product_5f_harness["product_harness"]
  subgraph group_story_5f_knowledge["story_knowledge"]
    cmp_story_5f_knowledge["story_knowledge"]
    cmp_shared_5f_craft_5f_scripts["shared_craft_scripts"]
    cmp_story_5f_skills["story_skills"]
  end
  cmp_creative_5f_workbench --> cmp_dsh_5f_host_5f_adapter
  cmp_product_5f_harness --> cmp_dsh_5f_host_5f_adapter
  cmp_product_5f_harness --> cmp_knowledge_5f_tooling
  cmp_creative_5f_workbench -. "forbids" .-> cmp_product_5f_harness
  cmp_dsh_5f_host_5f_adapter -. "forbids" .-> cmp_creative_5f_workbench
  cmp_dsh_5f_host_5f_adapter -. "forbids" .-> cmp_product_5f_harness
  linkStyle 3 stroke:crimson,stroke-dasharray:5 4
  linkStyle 4 stroke:crimson,stroke-dasharray:5 4
  linkStyle 5 stroke:crimson,stroke-dasharray:5 4
```

## Runtime shape

One plugin process, one browser bundle, and the workspace files. Nothing in this repository runs an agent, a session store, or a model client.

```mermaid
flowchart LR
  subgraph DSH["DeepSeek Harness (not this repo)"]
    agent["Agent loop, provider, model"]
    session["Session, history, presets, permissions"]
    fs["DSH FileSystem + sandbox policy"]
    ui["Native Chat, Composer, Trajectory"]
  end

  subgraph host["@oh-story/dsh Host entry (src/index.ts)"]
    sk["Skill provider (skill-provider.ts)"]
    role["oh_story_role + tool guard (role-tool.ts)"]
    ref["oh_story_bundled_reference (reference-tool.ts)"]
    hooks["tools/pre-execute, tools/post-execute (native-hooks.ts)"]
    api["/api/oh-story/* via connection.fetch.register (workspace-route.ts)"]
  end

  subgraph browser["@oh-story/dsh Browser entry (src/client/index.tsx)"]
    slots["conversation.hero.frame, shell.overlay, plugins.bundle.config, tool.call.toolview"]
    wb["Workbench: file tree, editor, Markdown/JSONL preview, flow overview"]
  end

  knowledge["packages/knowledge/oh-story: 26 Skills, 17 Roles, shared scripts and schemas"]
  book["Author workspace files: chapters/*.md plus JSON for settings, outline, tracking, .story"]

  sk -->|registers| knowledge
  role -->|loads pinned Role text| knowledge
  ref -->|serves pinned craft references| knowledge
  agent -->|reads and writes| book
  hooks -->|gates prose and Track checks| book
  api -->|reads, atomic versioned writes| fs
  fs --> book
  slots -->|renders inside| ui
  wb -->|HTTP, same session| api
  session --> agent
  session --> ui
```

The two paths that matter most:

```mermaid
sequenceDiagram
  participant A as Author in the workbench
  participant R as /api/oh-story/file (workspace-route.ts)
  participant F as DSH FileSystem + sandbox
  A->>R: GET workspace, then GET file (path, session)
  R->>R: Host, Origin, and Fetch Metadata checks
  R->>F: resolve the active Agent's filesystem
  F-->>R: bytes + opaque version
  R-->>A: content, version
  A->>R: POST file (content, baseVersion)
  R->>R: assertCreativePath (relative, no dot segment, inside creative root)
  R->>F: replaceIfVersion(baseVersion)
  alt version matches
    F-->>R: written, new version
    R-->>A: 200 with the new version
  else stale base
    F-->>R: rejected
    R-->>A: 412; the editor keeps the human buffer and asks
  end
```

```mermaid
sequenceDiagram
  participant G as Agent tool call (write, edit, apply_patch, oh_story_role)
  participant T as chat.timeline / runningCalls
  participant W as Workbench
  participant R as /api/oh-story/workspace
  G->>T: streamed arguments (lazy arguments while preparing)
  T-->>W: pending mutation
  W->>W: preview only from complete arguments over the last disk snapshot
  loop every few seconds while the Session runs
    R-->>W: fresh listing so Role-child and script writes appear
  end
  G->>G: tool settles
  W->>R: re-read the file
  R-->>W: settled bytes + version
```

## Host entry

The Host entry registers five contributions in the current Cordis context:

1. An `oh-story` Skill provider for 21 novel Skills and 8 specialist Roles maintained in this repository.
2. The `oh_story_role` tool, backed by DSH's `spawn` provider and bounded by the caller's visible tools.
3. The read-only `oh_story_bundled_reference` tool for exact, pinned Role craft references.
4. `tools/pre-execute` and `tools/post-execute` hooks for long-form outline and Tracking checks, plus a write fence limiting any `chapter-extractor` Role child to its `_analysis_cache/输入-{批次ID}.md` batch file (identified from the Role label DSH persists in `subagent/descriptor`).
5. A Session-scoped creative file route for Markdown, text, JSON, JSONL, and previewable media, plus config and workbench CSS routes.

DSH `0.2.1-alpha.1` dropped the earlier invariant export and split Composer statistics into separate projections; the plugin imports neither removed export nor retired Composer slots. Tool-call following reads lazy arguments for the file-mutating tools (`write`, `edit`, `str_replace_editor`) on every non-start phase while they stream and marks the call complete only when `args.closed()` reports it, while preserving the `0.2.0-rc.2` Assistant-block path.

The plugin's own `packages/dsh-plugin/package.json` pins only the default line: devDependencies hold the `@deepseek-ai/dsh-*` libraries at `0.2.2-rc.5`, `@deepseek-ai/cordis` `4.1.0`, `@deepseek-ai/schemastery` `3.19.0`, and React `18.3.1`, while `peerDependencies` widen to `@deepseek-ai/cordis` `^4.1.0 || ^4.2.0-alpha.1` and `@deepseek-ai/schemastery` `^3.19.0 || ^3.20.0-alpha.1`. The `0.2.3-alpha.3` line is never pinned here: `pnpm test:dsh:alpha` runs `scripts/native-dsh-smoke.ts`, which writes a throwaway `package.json` depending only on `@deepseek-ai/dsh@0.2.3-alpha.3` into a temporary installation and runs the host binary from there, so that host release supplies its own Cordis `~4.2.0-alpha.2` and Schemastery `~3.20.0-alpha.2`. `engines.dsh` and all DSH `peerDependencies` declare `>=0.2.2-rc.5 <0.2.3-0 || >=0.2.3-alpha.3 <0.2.4-0`, dropping legacy `<0.2.2-rc.5` compatibility paths (`subagents.start`, `/oh-story/*` fallback routes, and DOM-injected welcome fallback). All plugin routes mount exclusively on DSH `connection.fetch.register` under `/api/oh-story/*`. `oh_story_role` activates subagents through `subagents.startActivation` and includes `apply_patch` whenever a Role permits `edit` and the host exposes it.

The Oh Story Skill provider prepends a concise DSH bridge at load time. The bridge maps upstream host integration points to the active DSH Session, tools, approvals, and UI while leaving Oh Story craft instructions and references untouched.

Specialist Roles intersect their upstream tool lists with the calling Agent's visible DSH tools. Roles that read shared `story-setup` craft material receive only `oh_story_bundled_reference` when visible; that reader serves a canonical allowlist inside the pinned package, rejects path traversal, and fails closed if shadowed by a scoped same-name tool so project Skills cannot redirect or inject Role instructions. Roles never inspect `.claude`, `.codex`, or other external host directories.

Both prose hooks and workspace routes resolve the active Agent and read or write through its DSH `FileSystem` and sandbox policy, matching native tool behavior across local, sandboxed, and remote environments. Every `/oh-story` request first passes Host, `Origin`, and Fetch Metadata checks aligned with DSH's native browser API. Editable writes use atomic `replaceIfVersion` preconditions and are restricted to documented creative paths; child Sessions receive no editor route. Loopback origins are trusted by default, while non-loopback deployments must list authorities in `trustedHosts`. Media previews are read-only and extension-allowlisted: real files inside the host-visible workspace stream HTTP byte ranges without buffering whole files, while non-local backends use DSH's bounded byte API with a 256 MiB cap (malformed `Range` headers are ignored per RFC 9110, and only unsatisfiable ranges return `416`).

The Host `Config` also declares volatile `welcomeGuide` (default `true`), disables DSH's auto-generated settings card (`settings.configure({ auto: false })`) in favor of the Browser's `plugins.bundle.config` switch, and exposes live `welcomeGuide` state on `/oh-story/workspace` and `/oh-story/config`.

## Browser entry

The workbench has a **Workbench settings** dialog beside the mode tabs. The Oh Story tab shows by default and stays visible: with a single tab it cannot be hidden, and the dialog's "Show all" action is disabled while every tab is visible. Visibility preferences affect navigation only—files, unsaved buffers, and Skills stay untouched.

The Browser entry registers four official DSH slots:

| Slot | Contribution |
| --- | --- |
| `conversation.hero.frame` | Renders `WelcomeGuide` directly inside blank-home conversations without body observers |
| `shell.overlay` | Mounts the Session-scoped creative workbench beside native Chat |
| `plugins.bundle.config` | Renders the `@oh-story/dsh` blank-Session welcome-guide switch on the Plugins page |
| `tool.call.toolview` | Compact cards for `oh_story_role` calls |

The workbench stays out of the way in coding workspaces. It claims the conversation layout only when a Session's workspace holds creative files—long-form novel folders (`chapters/`, `outline/`, `settings/`, `tracking/`, `benchmarks/`, `references/`, `deconstructions/`, `scans/`, `covers/`, `illustrations/`, and their legacy `正文/`, `大纲/`, `设定/`, `追踪/`, `对标/`, `参考资料/`, `拆文库/`, `扫榜/`, `封面/`, `插画/` forms), short-story root files (`manuscript.md`, `settings.md`, `sections.md`, `characters.md`, and their legacy `正文.md`, `设定.md`, `設定.md`, `题材与大纲.md`, `題材與大綱.md`, `小节大纲.md`, `小節大綱.md`, `人物表.md` forms), publish metadata files, or a multi-book layout. The single Oh Story workbench is the only mode.

In a blank Session with no creative files, `WelcomeGuide` renders only while `welcomeGuide` is enabled. It explains that existing creative folders open the workbench under any preset while starting a new project via `/story` requires a skill-enabled preset (`Standard` or `PTC`, as `Minimal` skips skills), and provides a one-click dismiss button backed by DSH `configForms` (`welcomeGuide` on the `oh-story` plugin, persisted by DSH in the profile's `cordis.patch.yml`, falling back to browser storage on profileless hosts, with a toggle in `Plugins → @oh-story/dsh`). Once the first turn starts or `welcomeGuide` is turned off, non-creative workspaces render nothing at all, leaving stock DSH Chat, Composer, `Ctrl/Cmd+S`, and file links untouched until an Agent writes the first creative file. Creators can also collapse the workbench back to stock DSH at any time, leaving a small corner launcher and remembering that choice per workspace across reloads and restarts.

When open, the workbench portals into `conversation.session` with a file-tree / editor / native-Chat layout. Its first screen is the book overview: a declarative next-step model for the long-form flow (`src/story-flow.ts` owns the step registry and the three tiers; `client/story-flow-preset.ts` owns the named presets that switch steps off and the prompt each step sends through the native Chat composer). Rejected or partially accepted proposals gate the step they belong to, so the overview shows the reason before the author advances. Short-story books are detected separately and told they do not use the long-form tiers. The registry is data: adding, removing, or reordering a step never changes a branch. On narrow viewports the workbench switches to a single `文稿 / 对话` pane without unmounting either side.

Live file following reads streamed tool blocks from `chat.timeline` (including tool-only Assistant steps omitted from `partial`) and `runningCalls`, projecting creative writes over the last disk snapshot until the tool settles and re-listing the workspace every few seconds while the Session runs so Role-child and script writes appear promptly. Clicking creative file paths in idle Chat opens them in the workbench. Human-edited buffers take precedence over incoming Agent or disk updates, raising an explicit per-file conflict prompt on version mismatch rather than overwriting unsaved work. Markdown and JSONL previews share buffers and atomic save paths with the source editor; Markdown renders safely in React (hiding HTML comments outside code blocks, treating raw HTML as text, and restricting external links to `http`/`https`).

## Upstream assets

- `packages/knowledge/oh-story/manifest.json`: a first-party registry (`schemaVersion` 3, `source: first-party`) listing the 26 Skills, 17 Roles, `bundleVersion` 0.13.0, and `agentsVersion` 50. This set has no upstream sync, no pinned commit, and no neighbouring checkout: skills are edited here, `pnpm assets:index:story` rewrites the registry, and `scripts/check-oh-story-index.ts` fails when the registry, `skills/story/VERSION`, `agents_version`, or the packaging exclusions drift. Author-memory scripts (`packages/knowledge/oh-story/skills/story-long-write/scripts/author_memory_commit.js` and its `story-short-write` copy) stay owned by `story-long-write` and `story-short-write`; `story` routes memory requests there, while standalone `story-review` and `story-deslop` neither read nor write author memory.

Oh Story has no upstream synchronization. Its packaging exclusions live in `scripts/knowledge-assets.ts` as `ohStoryPlatformGlue` — the standalone dashboard server and its guide, the `story-setup` deployers and reference copies written for other agent hosts, and one ignored local backup — and `scripts/check-oh-story-index.ts` fails when any of them reappears. The rank scrapers are not excluded: `story-long-scan` and `story-short-scan` run them through the bundled `browser-cdp` skill, so no browser session or credential is opened by the plugin itself (see [`SECURITY.md`](../SECURITY.md)).

## Product intent and generic Agent integration

本 repo 是 forked DSH Web 加小說創作工作台，是小說 AI genernator。產品意圖逐字保留如下：

* 本 repo 是 forked DSH Web 加小说创作工作台，是小說 AI genernator。
* 所以要有小說基本設定類的 class:
   * World Setting, Specics, Charactor, Faction, Items (Scene)
* 所以要有戲劇編劇/導演分鏡類的 class:
   * Outline-Volume%d, Outline-Vol%d-Beat, Outline-Vol%d-Cut, Outline-Vol%d-Chapter%d,
   * Snapshot-Vol%d-World, Snapshot-Vol%d-Character,
     Snapshot-Vol%d-Faction
* 引入 ck3 like, trait/skill/event attribue
* 引入 R-18 Jananese noval ERO scenes,
* 引入 ck3 tracking state 來記錄變化
* 引入 AI native proposal from concept and accept, reject.
* 從 R-18 帶進來，又精簡掉的表，都要留在現在的欄位，變成 attriubute 當 example enums 

現有 11 個 module，module 與 context 清單見 [`docs/reference/schema-contexts.md`](reference/schema-contexts.md)。本節是產品意圖，不是開發治理；class／契約的目前對照見 [`docs/reference/repo-map.md`](reference/repo-map.md)。

通用 Agent / Web AI 接入的 Skill 路由表、`skills/` 與 `{書名}/` 檔案結構、寫作約定、作者協作與 Compact 後恢復上下文由 `packages/knowledge/oh-story/skills/story-setup/references/generic/AGENTS.md.tmpl` 單一維護，合併腳本是 `packages/knowledge/oh-story/skills/story-setup/scripts/merge-project-instructions.js`。這份通用寫作指引不是本 repo 的治理規則，也不是 `story-sim` 的資料流；`story-sim` 的契約只認 `docs/reference/schema-contexts.md` 與 `.ael/` 的 module／invariant 定義。

## Product boundaries

The workbench projects the Oh Story contract without becoming a competing source of project state:

- **Creative files stay authoritative**: the workbench reads and writes the workspace's Markdown and JSON through the documented creative paths, with atomic versioned saves and no sidecar database.
- **Credential privacy**: API keys stay in the DSH host environment; secret values never enter Skill text, browser responses, or project files.

## Release boundary

`pnpm build` emits Host and Browser bundles under `packages/dsh-plugin/lib`, copies the bundled Oh Story knowledge set with CommonJS-safe `package.json` boundaries for upstream scripts, and fails if anything from `ohStoryPlatformGlue` (the standalone dashboard server and its guide, the `story-setup` deployers and reference copies for other agent hosts), a development React build, or a parallel-runtime marker appears. Generated `lib/` artifacts and release tarballs stay out of Git history.
