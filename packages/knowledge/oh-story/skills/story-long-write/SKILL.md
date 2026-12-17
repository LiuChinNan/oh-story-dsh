---
name: story-long-write
version: 2.0.0
description: "长篇网文规划与写作。支持只讨论结构、只写大纲或指定细纲，明确要求正文后再写章节。触发方式：/story-long-write、/写长篇、「帮我开书」「定设定」「出卷纲」「规划剧情」「写大纲」「补细纲」「日更」「续写」「继续写」「修改第X章」「回炉」「重写第X章」。"
metadata: {"openclaw":{"source":"https://github.com/zenstory-ai/oh-story-claudecode"}}
---

<!-- story-io-contract begin -->
## JSON 輸入與輸出契約

1. 先把作者的需求整理成 `story-long-write-input` JSON（schema 在 `references/data/story-long-write-input.schema.json`）。
2. 缺欄位、型別不對，或值不在 enum 裡時，逐項問作者；不要猜，也不要先做再補。
3. 用 `json-schema.js` 驗證輸入；不通過就停，回報缺什麼。
4. 完成後只輸出 `story-long-write-output` JSON（schema 在 `references/data/story-long-write-output.schema.json`）；需要更多資訊時用 `run_status: needs_input` 並列 `questions`。
5. 會改到書的結果（正文或任何 schema state）先寫成 `story-proposal` 提案，`output.proposal_id` 指向它，`run_status: pending_accept`；只有作者 accept（全部或部分）後才套用，reject 的理由永久保留。state 變更至少包含：角色成長、死亡、轉學或遠行；派閥被消滅或合併；場景或道具被永久破壞或換持有者；秘密被公開或新增知情者。
6. 不要自己逐字判斷是否改到書：先跑 `node scripts/classify-change.mjs --input <change.json>`，`proposal_required: true` 就一定走提案。
7. 純查詢或分析（不改書）可以直接輸出，不必提案。
<!-- story-io-contract end -->
# story-long-write：长篇网文写作

帮作者从立项、卷纲、细纲到日更连载完成有追读力的长篇网文。

## 写前必读（强制，先读后写）

动笔前按下表读完当前时刻手册与命中流派包（唯一读取清单）；只读本文件、`rg` 或摘读不算。缺文件或未读完即停报路径，**不得先写再补读**；每次任务重读。

| 时刻 | 必读 | 条件满足才读 |
|---|---|---|
| 立项、定设定、出卷纲 | `references/flow-opening-plan.md` + 命中 1 份流派包 | 有对标：`references/benchmark-recall.md`；子代理：`references/agent-calls.md`；角色状态／事件排程：`references/story-sim.md` |
| 排分镜 | `references/flow-storyboard.md` + 命中流派包 | 子代理：`references/agent-calls.md` |
| 出细纲、补纲 | `references/flow-outline.md` + 命中流派包（已有 `outline/storyboard-{NNN}.md` 时另读 `references/flow-storyboard.md` 的投影表） | 有对标：`references/benchmark-recall.md`；子代理：`references/agent-calls.md` |
| 写一章、日更 | `references/flow-drafting.md` + 命中流派包 | 降档不成立或取对标切片：`references/benchmark-recall.md`；子代理：`references/agent-calls.md`；首章初始化/追踪报错：`references/tracking-protocol.md` |
| 大修、回炉 | `references/flow-revision.md` + `references/flow-drafting.md`「正文笔法与竖屏网感」+ 流派包 | 子代理：`references/agent-calls.md`；追踪报错：`references/tracking-protocol.md` |
| 管理作者习惯 | `references/author-memory.md`（完成即停，不建书不写正文） | — |

- **22 份流派包（按书只读命中 1 份）**：男频 `references/genre-styles/都市脑洞系统.md`、`references/genre-styles/都市日常神豪.md`、`references/genre-styles/都市高武异能.md`、`references/genre-styles/传统玄幻仙侠.md`、`references/genre-styles/玄幻脑洞反套路.md`、`references/genre-styles/历史架空权谋.md`、`references/genre-styles/末世规则科幻.md`、`references/genre-styles/悬疑灵异.md`、`references/genre-styles/西幻游戏同人.md`、`references/genre-styles/动漫男频衍生.md`、`references/genre-styles/官场商战职场.md`、`references/genre-styles/男频年代乡村.md`；女频与双男主 `references/genre-styles/现言脑洞快穿.md`、`references/genre-styles/豪门虐恋追妻.md`、`references/genre-styles/古言宅斗重生.md`、`references/genre-styles/幻想言情仙侠.md`、`references/genre-styles/女频年代军婚.md`、`references/genre-styles/年代种田经商.md`、`references/genre-styles/女频末世天灾囤货.md`、`references/genre-styles/青春甜宠文娱.md`、`references/genre-styles/双男主.md`；兜底 `references/genre-styles/通用长篇.md`。
- **R-18 男性向扩展**：题材定位声明男性向 R-18 尺度（男凝向）的书，立项、排纲、写作、审查与去味全程加读 `references/r18-male-gaze.md`（尺度分级、男凝三轴、亲密场工法、禁忌引擎、防疲劳三闸与卖座结构；尺度问题上它优先于通用默认值与去味词表）；流派包改读男凝包 `references/genre-styles/` 下 `R18男凝通用.md`、`R18男凝禁忌危险.md`（按亚类型命中 1 份，未命中用 `R18男凝通用.md` 兜底，不与全龄包混读）；只声明 R-18 的女性向／腐向书不加载本扩展，只适用 deslop 的 R-18 豁免；未声明不读。
- **角色个人状态与事件排程**：定角色个性／技能／欲望／性欲类型、生成 NPC、排卷纲事件或查好感关系时，读 `references/story-sim.md`，数据走 `node {skill 根}/scripts/story-sim.js`。个人状态在 `tracking/personal/<x-tag>.json`，主账仍是 `tracking/_tracking-state.json`，只单向读取、不回写；未满 18 岁的角色不得有三围、性欲类型或成人事件，由 linter 硬挡。
- 派 `story-architect` 时主会话读对应流程手册与 `agent-calls.md`；派 `narrative-writer` 时由它按自身读取表读，不得用临时 prompt 替代。写正文/改稿前读本书 `settings/style.md`；按正文语言命中 `references/locale-{en|zh-cn|zh-tw}.md` 的 1 份（未明示时取 spec_language；该语言份未建立时回报缺失，不套用他语言），内容为专用字、全形标点、引号与破折号形状、量词与繁简转换；本书文风对引号另有裁决时从其裁决，但同一稿不得两套混用。
- **记下本轮约束**：重读请求、细纲与卷纲，原样记下字数范围、必发生、禁发生、时间锚与停笔点；参考文件不覆盖既定事实，作者字数范围写入细纲「字数范围」。
- **纲完整性闸门（进卷纲、细纲、写正文任一步前先查）**：逐级核对上一级模板要求的章节是否已写全——卷纲段落清单见 `references/flow-opening-plan.md` 卷纲模板，细纲段落清单见 `references/flow-outline.md` 细纲白话模板，该书的章纲层若建档且非空也照其模板核对（层不存在或已清空只报告「该层未启用」，不算失败，交作者定）。缺段时停下，用白话列出缺哪几段，问「纲还没写全，要继续吗？」；只有作者明确同意才继续，agent 不得自行判定缺段可忽略。各层段落是否齐全以模板区块为单一真相源，卷纲另跑 `outline_view.js --check --strict` 核对作用域标注。

> 专业 agent 只查当前宿主：Claude `.claude/agents`、OpenCode `.opencode/agents`、Codex `.codex/agents` TOML、Antigravity `.agents/agents`（`invoke_subagent` + 同名 `TypeName`）；ZCode 查已启用插件注册角色，用 `Agent` 工具按实际 schema 派发，不要求 `.zcode/agents`。返回 unknown agent 按降级处理，不因他端目录存在而降级。
>
> 版本：项目根 `.story-deployed` 的 `agents_version` 与 `agents_version: 50` 不一致时照常检查并 spawn，只提示一句「写作助手是旧版，运行 /story-setup（ZCode 先更新插件）后新开会话」；大于 48 时补充提示先更新 oh-story-claudecode。仅当前宿主角色缺失或无调用能力时降级 solo/direct，对作者只说「这次我自己写」。

## 项目目录与语言（权威）

目录形状、设定档名与内容语言，一律以 [references/artifact-layout.md](references/artifact-layout.md) 为准：结构名（`settings/`、`outline/`、`chapters/`、`tracking/`、`benchmarks/`、`deconstructions/`）固定英文，只有书名目录保留任意语言；设定档名默认英文，可由 `spec_file_names` 切到 zh-CN／zh-TW；设定／大纲／追踪三层的叙述语言由书内 `.story/config.json` 的 `spec_language` 决定（`en`／`zh-CN`／`zh-TW`，缺省 `zh-CN`）。

- 解析与建立走 `node {skill 根}/scripts/layout.js`；一次性改名走 `node {skill 根}/scripts/migrate-layout.js --project {书目录}`（默认乾跑，加 `--apply` 才动磁盘）。
- 契约检查走 `node {skill 根}/scripts/book_lint.js --project {书目录}`：只读不改名，有 error 才非零退出；旧书先 `--baseline` 存档，再用 `--diff` 只挡新增问题，`--allow <规则>:<理由>` 放行已知项。
- 读写规则：读取英文名优先，其次繁中旧名，再次简中旧名；写入只写英文名，不新建旧名。symlink 层（例如指到 `wiki-root/raw/` 的 `settings/`）只报告、不改名。
- 本文件与 flow-* 手册里的路径例子正在分批换成英文树；例子与本契约不一致时，以契约与解析器为准。

## 平台与男女频速查

| 平台 | 男频重点 | 女频重点 | 常规单章字数 |
|---|---|---|---|
| **番茄** | 强噱头直给；第 1 章开头尽快入冲突、多数首章亮金手指；竖屏短段，章末强卡点 | 下沉强钩、早给安全感；短段快拉扯、强反转或脑洞系统 | 2000–2500（默认 2200） |
| **七猫** | 免费爽感直推，首章立困局与反击筹码，节奏不拖 | 甜虐交替、极限推拉、宅斗/豪门/年代强情绪，卡点密 | 2000–2400（默认 2150） |
| **起点** | 代入与体系扎实，可首章立压迫、第 2–3 章亮底牌，仍须留钩 | 长线人设细、文风稳，容忍适度铺垫，主线清晰 | 2800–3500（默认 3000） |
| **晋江** | 非主力 | 人设与情感张力优先，女主主体性强、安全感高，互动不水 | 2800–3500（默认 3000） |

- **男女频差异**：男频以剧情爽感与实力/地位/资源升级为主轴，感情线辅助；女频以情绪价值与关系/成长双轴咬合，重被珍视、认可与主动权。刺猬猫/二次元向参考起点，单章 2500–3000 字，重人设吐槽与设定反差。

## 写作流程与授权边界

先定操作对象、交付范围和停点，再看项目状态；空项目不等于授权完整开书。

| 场景 | 触发条件 | 执行流程 |
|---|---|---|
| **结构讨论** | "只讨论/推敲故事结构" | 只交方案，不建工程、不写文件 |
| **大纲规划** | "写大纲/规划剧情/规划第X卷/开新卷" | 走 `flow-opening-plan.md` 到卷纲后停，不出细纲、不建追踪 |
| **细纲规划** | "出细纲/补纲/扩纲/写或修改第N章细纲" | 走 `flow-outline.md`；只补/改点名范围，不写正文 |
| **开书** | "帮我开书"（未限层级） | 定方向 → 定设定 → 出卷纲 → 前 10 章细纲，**最远停在细纲交付，不自动写正文** |
| **定设定** | "定设定"，或有题材定位缺角色关系 | 走 `flow-opening-plan.md` 定设定后停 |
| **写指定章** | "写第 N 章" / "写第1章" / "开书并写首章" | 走 `flow-drafting.md` 只写点名章后停；缺前置只补必要设定、卷纲和点名章细纲 |
| **日更续写** | "日更"/"续写"/"继续写" **且**已有正文与追踪 | 走 `flow-drafting.md` 日更批（默认 2–3 章，单轮 ≤3 章） |
| **大修** | "修改第X章" / "回炉" / "重写第X章" | 走 `flow-revision.md`；只改细纲不进此流程 |

- **对象优先与续接**："写/改第N章细纲"属规划不写正文；"继续/按这个来"不扩范围，完成即停；"继续写/接着写"指正文——下章有细纲就写，上轮在规划就问「要接着写第N章正文吗？」（默认是）。规划模式不写追踪、不调写手。
- **裸调用停靠点**：无明确意图调用 `/story-long-write` 只诊断项目给白话选项，**不得自动进入正文写作，也不得把已有项目默认为日更 3 章**：空项目 →「讨论结构 / 写大纲 / 帮我开书」；有纲无正文 →「补细纲 / 写第1章」；有正文+追踪 → 报进度并列「规划下一卷 / 日更2章 / 修改第X章」。
- **匹配优先级**：规划按 结构讨论 → 细纲规划 → 大纲规划 → 开书；正文按 大修 → 写指定章 → 日更续写。

### 面向作者的汇报

给作者的汇报、提问和停下说明只讲故事：写了/改了什么（章名、核心情节）；要作者定的事（白话问题 + 选项 + 推荐）；下一步。**严禁出现**脚本名、字段名、参数名、状态码、版本号和内部清单名；编号必带故事标签（如「伏笔 F012（那封密信）」）。检查结果一句白话带过，不加技术备注、不带代码块围栏。

### 路径与硬约束

- `{skill 根}` 为本 skill 目录。
- **卷纲严禁整读**：一律走 `node {skill 根}/scripts/outline_view.js --chapter {章号} {卷纲路径}`（或 `--unit`/`--contract`/`--toc`）。
- **追踪统一走事务脚本**：读写走 `node {skill 根}/scripts/tracking_commit.js` 与 `storyctl.js`，主数据在 `tracking/_tracking-state.json`，派生视图自动生成不手改（见 `references/tracking-protocol.md`）。
- **个人状态不回写主账**：`tracking/personal/<x-tag>.json` 由 `story-sim.js` 读写，`tracking/_tracking-state.json` 仍是唯一结构化权威（见 `references/story-sim.md`）。
- **新增物三级**（排纲、正文、处置共用；只看下章需不需要知道它存在过）：
  - **直接写**：微连接、路人、器物、地名细部、一次性对话、现场细节；不申报。
  - **补上并记下**：具名配角、势力、复用地点属性、能力形态、规矩、刻度、新伏笔、新关系或承诺、留给主角的物件；排纲先落档再引用，正文照写并逐条进申报表（无写 `0`；末行「本章没写成的」），主会话核对入追踪；新伏笔按本卷伏笔表顺号追加（不算改卷纲）。
  - **先问作者**：新主线事件或反转、金手指规则与力量档位、真相或伏笔结算、物价财富尺度、读者期待、提前写后续章、改细纲结果或人物决定、卷纲加主线、碰本卷主打线或后期揭秘、冲突既有规矩；正文不写，排纲挂起列候选问作者。拿不准：写时按补上记下，处置按先问作者。

## 工作區 wiki-root 集成（有 wiki-root 的工作區強制）

工作區含 `wiki-root/SCHEMA.md`（LLMWiki KB）時本節強制；無 KB 的工作區跳過本節。規則皆為 2026-11-30 製作人裁決。

- **KB-first（先查 KB 再作答）**：凡涉及本書設定、角色、制度、年表事實的回答或寫作判斷，先以 wiki-query 查詢 KB 再作答；KB 事實優先於記憶與通用假設，KB 讀不到就明說，不補細節。引用處標 `[[slug]]` 來源頁，讓下一個人能回查。
- **設定維護鉤子**：任何工單改動 raw 設定 md（`wiki-root/raw/**.md`）後，接跑 `python3 wiki-root/bin/x-tag-line.py` 與 `python3 wiki-root/bin/tags-reference.py`（merge-only 重掃 tags lines 與參考頁）；git pre-commit hook 會自動兜底並重 stage 已 staged 的 raw 檔，skill 端先跑是為了即時拿到反饋，兩層都要保險。
- **正文标记纪律**：正文叙述与正文对话中出现的登记词，凡工作区术语总录已登记（有 `<x-tag id>`）者一律带标记，不得脱标；未入录者不得自铸标记，先照术语总录第三节流程入录再使用。细则见工作区术语总录 1.5。
- **对话说话者标记**：正文对话每一段标明说话者，写法 `<x-speaker owner_id="UUID">说话者标准形</x-speaker>`，owner_id 为该角色在工作区术语总录的登记 UUID；该标记只承载说话者身份，照剔除契约还原为纯文本。正文可用代名词维持自然语感，禁用代名词的纪律只禁设定层与大纲层。
- **SSOT 指針**：深度工作區約定（術語總錄先行、x-tag inline XML、口徑裁決落檔、保真審計、五錨卷綱、禁令自檢）以工作區 `AGENTS.md` 與 `wiki-root/SCHEMA.md` 為準，本 skill 不複製內容；與 skill 預設衝突時，工作區約定優先，衝突無法調和即停手回報。

## 流程衔接

**流水线：** 长篇 ｜ **位置：** 写作（第 3/3 步）

- 写完去 AI 味：`/story-deslop` ｜ 多视角审查：`/story-review` ｜ 拆参考书：`/story-long-analyze` ｜ 扫榜选题：`/story-long-scan` ｜ 写短篇：`/story-short-write`
- 候選稿的接受／部分接受／否決與否決記憶：`/story-proposal`（提案存在書裡的 `.story/proposals/`；draft 前先讀 `context` 的否決清單，不要重提）
- 要拆人物、造型、地点、道具的外观与声线：`/story-assets`（写入 `settings/visual-assets.md`，不在正文流程内自动启动）
- 要把这些设定写成可复制的设定图／插图提示词：`/story-image-prompts`（写入 `settings/visual-prompts.md`；含书名笔名的封面仍归 `/story-cover`）
- 要排分镜（视点、揭露顺序、声音、剪接点）或作者要电影感：走 `references/flow-storyboard.md`，由 `story-director` 产出 `outline/storyboard-{NNN}.md`，细纲再按映射表投影
- 提示词写好后要真的出图：`/story-illustrate`（存到 `illustrations/`，逐条确认后调用宿主生图能力）
