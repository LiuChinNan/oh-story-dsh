<!-- Last synced with README.md: 2026-12-23 -->

<p align="center">
  <img src="https://raw.githubusercontent.com/zenstory-ai/zenstory/main/apps/web/public/brand/zenstory-ai-mark.svg" alt="ZenStory AI" width="76" height="76">
</p>

<h1 align="center">Oh Story DSH</h1>

<p align="center">
  <b>Novel creation workbench for DeepSeek Harness</b>
</p>

<p align="center">
  <a href="https://zenstory.ai/dsh"><b>Project page</b></a>
  &nbsp;·&nbsp;
  <a href="#installation"><b>Install</b></a>
  &nbsp;·&nbsp;
  <a href="#novel-workbench"><b>Novel workbench</b></a>
  &nbsp;·&nbsp;
  <a href="#see-what-it-produces"><b>See what it produces</b></a>
  &nbsp;·&nbsp;
  <a href="README.md"><b>中文</b></a>
  &nbsp;·&nbsp;
  <a href="README_ZH_TW.md"><b>繁體中文</b></a>
</p>

<p align="center">
  <a href="https://github.com/zenstory-ai/oh-story-dsh/stargazers"><img alt="Stars" src="https://img.shields.io/github/stars/zenstory-ai/oh-story-dsh?style=flat-square&color=22D3EE&logo=github&logoColor=white&label=Stars"></a>
  <a href="https://github.com/zenstory-ai/oh-story-dsh/releases/latest"><img alt="Release" src="https://img.shields.io/github/v/release/zenstory-ai/oh-story-dsh?style=flat-square&color=081431&label=Release"></a>
  <img alt="Workbenches 1" src="https://img.shields.io/badge/Workbenches-1-081431?style=flat-square">
  <a href="./LICENSE"><img alt="License MIT" src="https://img.shields.io/badge/License-MIT-1F6FEB?style=flat-square"></a>
</p>

## What it is

`oh-story-dsh` is an open-source community plugin for [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) (DSH) that adds a **Novel** creation workbench to DSH Web. Agents, sessions, model settings, and tool approvals remain native to DSH, and every project lives as plain files in your local workspace.

| Workbench | Bundled skill suite (pinned per release) | Main entry points |
| --- | --- | --- |
| **Novel** | Oh Story 0.13.0 · 28 Skills (maintained in this repository) · 17 Roles | `/story`, `/story-long-write`, `/story-proposal`, `/story-bible`, `/story-review`, `/story-publish` |

> Latest release: **v0.1.29**, paired by default with DeepSeek Harness `0.2.2-rc.5` (Node.js 24.9+) and also compatible with `0.2.3-alpha.3`. See [CHANGELOG.md](CHANGELOG.md), [Releases](https://github.com/zenstory-ai/oh-story-dsh/releases), and [Upgrading](#what-do-i-do-after-upgrading) for release and migration notes.

## Installation

Paired by default with DSH `0.2.2-rc.5` on **Node.js 24.9+** (the command brings a temporary `pnpm`, so nothing else needs to be installed globally):

```bash
npx -y --package pnpm@11.7.0 --package @deepseek-ai/dsh@0.2.2-rc.5 dsh plugin --profile web add @oh-story/dsh@0.1.29 &&
npx -y @deepseek-ai/dsh@0.2.2-rc.5 web
```

Keep the terminal open; if the browser does not launch automatically, open the full `http://127.0.0.1:3080/?token=...` URL printed in the terminal (first-time login uses the `token` query parameter). Add a provider and API key under **Settings → Models** or export `DEEPSEEK_API_KEY` before launching; to browse existing local projects without configuring a provider, click **Configure later** in the first-run guide.

Use the **same DSH version** for both `plugin add` and `web` (`>=0.2.2-rc.5 <0.2.3-0` and `>=0.2.3-alpha.3 <0.2.4-0` are supported; update both commands together if you run `0.2.3-alpha.3`. For older DSH `<0.2.2-rc.5`, pin `@oh-story/dsh@0.1.28` or upgrade DSH).

<details>
<summary>Install the prebuilt tarball from GitHub Releases</summary>

```bash
npx -y --package pnpm@11.7.0 --package @deepseek-ai/dsh@0.2.2-rc.5 dsh plugin --profile web add https://github.com/zenstory-ai/oh-story-dsh/releases/download/v0.1.29/oh-story-dsh-0.1.29.tgz &&
npx -y @deepseek-ai/dsh@0.2.2-rc.5 web
```

</details>

<details>
<summary>Install into a separate profile alongside stock DSH</summary>

Bundled Skills load in any session preset that enables the skill tool (`Standard` or `PTC`; `Minimal` skips skills). To leave your default `web` profile untouched, install into a separate `story` profile:

```bash
npx -y --package pnpm@11.7.0 --package @deepseek-ai/dsh@0.2.2-rc.5 dsh plugin --profile story add @oh-story/dsh@0.1.29
```

Then edit `~/.dsh/profiles/story/package.json` so DSH's Web UI loads before the plugin:

```json
"bundles": [
  "@deepseek-ai/dsh-base",
  "@deepseek-ai/dsh-web-app",
  "@oh-story/dsh"
]
```

Run both profiles side by side on different ports while sharing models, workspaces, and session history:

```bash
npx -y @deepseek-ai/dsh@0.2.2-rc.5 web                          # stock DSH
npx -y @deepseek-ai/dsh@0.2.2-rc.5 --profile story --port 3081  # novel workbench
```

</details>

## Novel workbench

The workbench runs inside official DSH Web, keeping native DSH chat, model switching, token counts, and tool approvals on the right.

![Novel workbench](docs/images/story-workbench-demo.gif)

File tree, Markdown editor, and native Chat work side by side: the editor follows live as the agent writes character sheets, outlines, or chapters, clicking any file path in Chat opens it, and unsaved manual edits are protected from concurrent writes. Opening a book lands on the **workbench overview**: where this book stands and what comes next (opening interview → outline → chapter outlines → per-chapter write, de-AI-flavor polish, review, revise, adopt → volume checkup), with Full, Fast, and Turbo presets that switch steps off; a rejected proposal gates the step it belongs to. Covers topic planning, chart scanning, book deconstruction, serialized long- and short-form drafting, review, de-AI-flavor polish, platform listing copy, and cover prompts.

### Shared principles

- **Plain files first**: every view reads Markdown, JSON, and media files straight from your workspace with no hidden database — editing a file updates the project directly.
- **Out of the way for coding**: workbenches open only in folders with creative files and collapse to stock DSH in one click; see [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) for boundaries.

## Start creating

Click **Add workspace** beside **Workspaces** in the left sidebar, choose your project folder, and start a session:

- **Existing creative folder**: the novel tab opens automatically regardless of session preset.
- **Empty folder**: pick a skill-enabled preset (`Standard` or `PTC`) and send `/story` in Chat; the workbench opens as soon as the first project file is written. Dismiss the welcome card inline or toggle it under **Plugins → `@oh-story/dsh`** (`welcomeGuide: false` in `cordis.patch.yml`).

Copy and adapt any starter prompt below:

**Start a new novel**

> I want to write an [urban high-concept / historical] serial novel where the protagonist starts in [one-line premise]. Map out the core conflict, POV limits, and situation shifts across the first three chapters, plus the open choices that need my call; let's lock the direction in Chat before drafting prose.

**Plan the next chapter of an existing manuscript**

> Read `tracking/_tracking-state.json`, `[chapters/第020章.md]`, and the relevant character sheets, then plan the next chapter. Propose two distinct conflict angles — what each character wants, what pushes back, and how the situation shifts by the end of the scene. Let's settle the chapter outline in Chat before editing files.

## See what it produces

Excerpts below come from the sample workspace in this repository (synced from the [oh-story-claudecode demo](https://github.com/zenstory-ai/oh-story-claudecode/tree/abe96630d115afbd528f2329e2d8d604d5d5673c/demo/%E9%95%BF%E7%AF%87)).

### Continuity tracking and outline gate

Before chapter 21 is drafted, [`tracking/_tracking-state.json`](scripts/demo-fixtures/story/让你管账号，你高燃混剪炸全网/tracking/_tracking-state.json) records the story position, the next-chapter commitments, and the continuity risks in its `context` section; the open foreshadowing threads live in the entry files under `tracking/foreshadow/`. The checkpoint is the ledger and the entry files are overlaid on it: the old `context.md` and `foreshadow.md` views are retired (`tracking_commit.js` deletes them when it finds one), and a human reads the state through `tracking_query.js context`. The excerpt below pulls out the key lines, laid out for reading (translated):

```markdown
## Current position
- Current chapter: Chapter 20
- Scene: Rocket Force arts troupe, after Zhong Jiajia delivers the veterans' calligraphy gift
…
## Active foreshadowing
- F016 | Zhong Jiajia is not an ordinary military-press intern; her family's military background is still partly undisclosed | Planted: Ch. 7 | Payoff: TBD | High
…
## Continuity risks
- Chapter 21 has no chapter outline yet; do not draft prose directly.
```

If the agent tries to draft prose before the chapter outline exists, the plugin's pre-execute hook blocks the write on the spot (translated):

```text
Oh Story blocked writing Chapter 21: no matching outline/chapter-021.md found (legacy 细纲_第021章*.md). Build the chapter outline via the story-long-write single-chapter flow before drafting prose.
```

## FAQ

### I already use Claude Code or Codex — do I need this plugin?

No — the skill suite is a standalone open-source repository ([oh-story-claudecode](https://github.com/zenstory-ai/oh-story-claudecode)) for general coding agents, and [ZenStory](https://app.zenstory.ai) offers a zero-setup browser workspace for novels. This plugin packages it for DeepSeek Harness and adds the novel graphical workbench in DSH Web. If `~/.agents/skills` already contains same-named skills, set `DSH_AGENTS_HOME=~/.dsh-agents` before launch to use the bundled versions.

### Will installing this affect normal coding sessions in DSH?

No — the workbenches stay hidden unless the workspace contains creative project files. You can collapse them anytime from the header or isolate the plugin in a separate `story` profile as shown under [Installation](#installation).

### Troubleshooting install, authentication, or missing workbench tabs

If `plugin add` reports `pnpm not found on PATH`, run the full command under [Installation](#installation) with `--package pnpm@11.7.0`. For authentication prompts or port `3080` conflicts, open the full `?token=...` URL printed in the terminal or restart with `web --port 3081`. If the workbench tabs are missing, make sure `plugin add` and `web` use the same DSH version and profile (with `@deepseek-ai/dsh-web-app` in custom `bundles`), and run `/story` or another creation command in an empty folder to create the first project file.

### Does it run on Windows, macOS, and Linux?

Yes — CI runs type, asset, unit, and build checks across macOS, Windows, and Linux on every commit. Novel analysis and tracking need Python 3 and Node.js 24+ (DeepSeek Harness `0.2.2-rc.5` itself needs 24.9+).

### What do I do after upgrading?

Rerun the `plugin add` command under [Installation](#installation) with the latest `@oh-story/dsh@` version and restart DSH; bundled Skills and Roles update automatically. Migration notes for projects created with older versions are documented in [CHANGELOG.md](CHANGELOG.md).

## Acknowledgments

- <https://github.com/deepseek-ai/deepseek-harness>
- <https://linux.do>

## Part of ZenStory AI

Maintained by [ZenStory AI](https://zenstory.ai) (GitHub: [@zenstory-ai](https://github.com/zenstory-ai)). Sibling open-source projects:

| Project | What it does |
| --- | --- |
| [oh-story-claudecode](https://github.com/zenstory-ai/oh-story-claudecode) | Web-fiction skill pack: chart scanning, deconstruction, outlining, long/short drafting, continuity tracking, de-AI-flavor polish, and covers |
| [oh-story-dsh](https://github.com/zenstory-ai/oh-story-dsh) | Community DeepSeek Harness plugin bundling the novel visual workbench (this repo) |
| [zenstory](https://github.com/zenstory-ai/zenstory) | Chat-to-create AI web workbench for novels ([app.zenstory.ai](https://app.zenstory.ai)) |

<sub>Independent open-source community plugin, unaffiliated with and not endorsed by DeepSeek; DeepSeek Harness names and brand assets belong to their respective owners.</sub>
