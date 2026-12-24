<p align="center">
  <img src="https://raw.githubusercontent.com/zenstory-ai/zenstory/main/apps/web/public/brand/zenstory-ai-mark.svg" alt="ZenStory AI" width="76" height="76">
</p>

<h1 align="center">Oh Story DSH</h1>

<p align="center">
  <b>为 DeepSeek Harness 打造的小说创作工作台</b>
</p>

<p align="center">
  <a href="https://zenstory.ai/zh/dsh"><b>项目主页</b></a>
  &nbsp;·&nbsp;
  <a href="#安装"><b>快速安装</b></a>
  &nbsp;·&nbsp;
  <a href="#小说工作台"><b>小说工作台</b></a>
  &nbsp;·&nbsp;
  <a href="#看看它的输出"><b>看看它的输出</b></a>
  &nbsp;·&nbsp;
  <a href="README_EN.md"><b>English</b></a>
  &nbsp;·&nbsp;
  <a href="README_ZH_TW.md"><b>繁體中文</b></a>
</p>

<p align="center">
  <a href="https://github.com/zenstory-ai/oh-story-dsh/stargazers"><img alt="Stars" src="https://img.shields.io/github/stars/zenstory-ai/oh-story-dsh?style=flat-square&color=22D3EE&logo=github&logoColor=white&label=Stars"></a>
  <a href="https://github.com/zenstory-ai/oh-story-dsh/releases/latest"><img alt="Release" src="https://img.shields.io/github/v/release/zenstory-ai/oh-story-dsh?style=flat-square&color=081431&label=Release"></a>
  <img alt="Workbenches 1" src="https://img.shields.io/badge/Workbenches-1-081431?style=flat-square">
  <a href="./LICENSE"><img alt="License MIT" src="https://img.shields.io/badge/License-MIT-1F6FEB?style=flat-square"></a>
</p>

## 这是什么

`oh-story-dsh` 是 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness)（DSH）的开源社区插件，为 DSH Web 加上**小说**创作工作台。Agent、会话、模型配置与权限审批继续走原生 DSH，作品直接以普通文件保存在本地工作区里。

| 工作台 | 内置技能包（随插件固定版本打包） | 常用入口 |
| --- | --- | --- |
| **小说** | Oh Story 0.13.0 · 28 Skills（本仓库直接维护） · 17 Roles | `/story`、`/story-long-write`、`/story-proposal`、`/story-bible`、`/story-review`、`/story-publish` |

> 当前版本 **v0.1.29**，默认配套 DeepSeek Harness `0.2.2-rc.5`（需 Node.js 24.9+），并已适配 `0.2.3-alpha.3`。版本记录与迁移说明见 [CHANGELOG.md](CHANGELOG.md)、[Releases](https://github.com/zenstory-ai/oh-story-dsh/releases) 与[升级问答](#升级到新版本后要做什么)。

## 安装

默认配套 DSH `0.2.2-rc.5`，需要 **Node.js 24.9+**（命令已自带临时 `pnpm`，无需提前安装）：

```bash
npx -y --package pnpm@11.7.0 --package @deepseek-ai/dsh@0.2.2-rc.5 dsh plugin --profile web add @oh-story/dsh@0.1.29 &&
npx -y @deepseek-ai/dsh@0.2.2-rc.5 web
```

保持终端开启；浏览器若未自动弹出，复制终端打印的完整 `http://127.0.0.1:3080/?token=...` 链接打开（首次登录靠链接里的 `token` 认证）。进入后在「设置 → 模型」填入 Provider 与 API Key，或在启动前设置环境变量 `DEEPSEEK_API_KEY`；只看本地已有工程可在首次引导点「稍后配置 / Configure later」。

安装和启动请保持同一个 DSH 版本（支持 `>=0.2.2-rc.5 <0.2.3-0` 与 `>=0.2.3-alpha.3 <0.2.4-0`；试用 `0.2.3-alpha.3` 时把两条命令里的版本号一起替换；旧版 DSH `<0.2.2-rc.5` 请使用插件 `0.1.28` 或升级 DSH）。

<details>
<summary>从 GitHub Release 安装预构建包</summary>

```bash
npx -y --package pnpm@11.7.0 --package @deepseek-ai/dsh@0.2.2-rc.5 dsh plugin --profile web add https://github.com/zenstory-ai/oh-story-dsh/releases/download/v0.1.29/oh-story-dsh-0.1.29.tgz &&
npx -y @deepseek-ai/dsh@0.2.2-rc.5 web
```

</details>

<details>
<summary>装进独立 profile，与日常编程环境分开</summary>

在装有本插件的 profile 下，只要会话模式启用了技能工具（如 `Standard`、`PTC`；`Minimal` 不加载技能），就能调用内置创作技能。想让默认 `web` 环境保持原样，可装进独立的 `story` profile：

```bash
npx -y --package pnpm@11.7.0 --package @deepseek-ai/dsh@0.2.2-rc.5 dsh plugin --profile story add @oh-story/dsh@0.1.29
```

再编辑 `~/.dsh/profiles/story/package.json`，把 Web 界面包排在插件前面：

```json
"bundles": [
  "@deepseek-ai/dsh-base",
  "@deepseek-ai/dsh-web-app",
  "@oh-story/dsh"
]
```

之后两个环境可用不同端口同时运行，模型配置、工作区与会话记录由 DSH 共享：

```bash
npx -y @deepseek-ai/dsh@0.2.2-rc.5 web                          # 原版 DSH
npx -y @deepseek-ai/dsh@0.2.2-rc.5 --profile story --port 3081  # 创作工作台
```

</details>

## 小说工作台

工作台跑在官方 DSH Web 会话里，右侧对话、模型切换、Token 统计与权限审批均为原生 DSH 界面。

![小说工作台](docs/images/story-workbench-demo.gif)

文件树、Markdown 编辑器与右侧对话同屏联动：Agent 写设定、大纲或正文时编辑器实时跟进，点对话里的文件路径就能打开对应文稿，你正在手动改写的未保存草稿也不会被 Agent 覆盖。打开一本书先看到**工作台总览**：这本书走到哪一步、下一步做什么（开书访谈 → 大纲 → 章纲 → 逐章写·去 AI 味·审查·修订·采用 → 卷末体检），可按完整／快速／涡轮流程预设调整每一步，被否决的提案会先挡住对应步骤。覆盖选题、扫榜、拆文、长短篇连载、审稿、去 AI 味、番茄建书资料与封面提示词。

### 共同原则

- **作品全在本地文件里**：界面内容直接读取工作区里的 Markdown、JSON 与媒体文件，不另建封闭数据库，改文件就是改作品。
- **代码仓库零打扰**：只有目录里存在创作文件时才展开工作台，随时可一键收起回原版 DSH；职责边界见 [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md)。

## 开始创作

点击左侧 **Workspaces** 旁的 **添加工作区 / Add workspace**，选定作品目录并新建会话：

- **已有工程目录**：自动识别并展示小说页卡，不挑会话模式。
- **全新空目录**：选用支持技能的会话模式（默认的 `Standard` 或 `PTC`），在对话里发 `/story`，写出第一份项目文件后工作台自动展开。空白会话的入门引导可当场关闭，也可在「插件 → `@oh-story/dsh`」随时开关（或通过 `cordis.patch.yml` 的 `welcomeGuide: false` 控制）。

可直接复制下面的开局提示词（替换方括号内容）：

**开一本新书**

> 我想写一部 [都市脑洞 / 历史古代] 长篇，主角开局处境是 [一句话核心设定]。先帮我梳理核心冲突、叙事视角限制和前三章的局面变化，列出还需要我拍板的问题；这一轮先定方向，暂不写正文。

**已有稿件讨论续写**

> 先读《tracking/_tracking-state.json》、[chapters/第020章.md] 和相关角色设定，帮我规划下一章的剧情推进。给两个不同的冲突切入方案，分别说明人物动机、阻力以及这场戏打完后的局面变化；先在对话里敲定细纲方向，暂不改文件。

## 看看它的输出

以下片段节选自仓库内置的演示工程（同步自 [oh-story-claudecode 示例](https://github.com/zenstory-ai/oh-story-claudecode/tree/abe96630d115afbd528f2329e2d8d604d5d5673c/demo/%E9%95%BF%E7%AF%87)）。

### 剧情追踪与细纲拦截

动笔写第 21 章前，剧情位置、下一章承诺与连贯性风险记在 [`tracking/_tracking-state.json`](scripts/demo-fixtures/story/让你管账号，你高燃混剪炸全网/tracking/_tracking-state.json) 的 `context` 段，未回收的伏笔在 `tracking/foreshadow/` 的条目里。主力账是 checkpoint，条目档叠在它上面：旧的 `context.md`、`foreshadow.md` 视图已退役（`tracking_commit.js` 遇到就删），人要读就跑 `tracking_query.js context`。下面摘出其中的关键行，按可读形式排版：

```markdown
## 当前位置
- 当前章：第20章
- 场景：火箭军文工团，钟嘉嘉送来老兵书法礼后
……
## 活跃伏笔
- F016｜钟嘉嘉并非普通军报实习生，她的军方家庭背景仍未完全公开｜埋第7章｜回收章未定｜高
……
## 连贯性风险
- 第21章尚无细纲，不能直接写正文。
```

若 Agent 跳过细纲直接写正文，插件会在写入前由 pre-execute hook 当场拦截：

```text
Oh Story 阻止写入第 21 章：未找到对应的 outline/chapter-021.md（旧名 细纲_第021章*.md）。先按 story-long-write 单章流程补建细纲再写正文。
```

## 常见问题

### 我已经在用 Claude Code 或 Codex，还需要装这个插件吗？

不需要，这套技能本身是独立的开源仓库（[oh-story-claudecode](https://github.com/zenstory-ai/oh-story-claudecode)），可直接装进常用编程 Agent；偏好免配置的在线小说工作台也可用 [ZenStory](https://app.zenstory.ai)。本插件把这套技能打包进 DeepSeek Harness，并加上 DSH Web 的小说图形工作台。若本机 `~/.agents/skills` 装过同名 Skill，启动前设 `DSH_AGENTS_HOME=~/.dsh-agents` 即可强制使用插件内置版本。

### 装上插件后，平时用 DSH 写代码会被影响吗？

不会，工作台只在包含创作文件的目录里出现，普通代码仓库保持原版界面。你也可以随时在顶栏收起工作台，或按[安装](#安装)中的折叠说明装进独立的 `story` profile。

### 安装报错、要求认证，或进入后看不到工作台标签？

报 `pnpm not found on PATH` 时，使用[安装](#安装)中带 `--package pnpm@11.7.0` 的完整命令即可。提示需要认证或 `3080` 端口被占用时，打开终端打印的完整 `?token=...` 链接，或改用 `web --port 3081` 重新启动。看不到工作台标签时，确认 `plugin add` 与 `web` 用了同一 DSH 版本和同一 profile（自定义 profile 的 `bundles` 需含 `@deepseek-ai/dsh-web-app`），空目录先在对话里运行 `/story` 等命令写出首个文件后工作台就会展开。

### 支持 Windows、macOS 和 Linux 吗？

支持，每次提交都会在 macOS、Windows 与 Linux CI 上跑完类型、内置技能校验、单测与构建检查。小说拆文与追踪需 Python 3 和 Node.js 24+（DeepSeek Harness `0.2.2-rc.5` 本身需 24.9+）。

### 升级到新版本后要做什么？

把[安装](#安装)命令里 `@oh-story/dsh@` 后的版本号改成最新版，重新运行 `plugin add` 并重启 DSH 即可，内置 Skills 与 Roles 会随插件自动更新。旧版工程的字段与参数迁移说明见 [CHANGELOG.md](CHANGELOG.md)。

## 致谢

- <https://github.com/deepseek-ai/deepseek-harness>
- <https://linux.do>

## ZenStory AI 项目

本仓库由 [ZenStory AI](https://zenstory.ai/zh)（GitHub：[@zenstory-ai](https://github.com/zenstory-ai)）维护，同系列开源项目：

| 项目 | 用途 |
| --- | --- |
| [oh-story-claudecode](https://github.com/zenstory-ai/oh-story-claudecode) | 网文写作技能包：扫榜、拆文、大纲细纲、长短篇写作、伏笔追踪、去 AI 味与封面生成 |
| [oh-story-dsh](https://github.com/zenstory-ai/oh-story-dsh) | DeepSeek Harness 社区插件：集成网文写作的可视化工作台（本仓库） |
| [zenstory](https://github.com/zenstory-ai/zenstory) | 对话即创作的 AI 小说网页工作台（[app.zenstory.ai](https://app.zenstory.ai)） |

<sub>本项目为独立开源社区插件，与 DeepSeek 官方无隶属、合作或背书关系；DeepSeek Harness 名称与相关品牌标识归其权利人所有。</sub>
