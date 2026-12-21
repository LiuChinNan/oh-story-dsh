# Design

## Source of truth

Status: Active
Date: 2026-12-19
Surface: Oh Story 小说工作台（长篇与短篇）、它的创作流程总览，以及工作台显隐与欢迎引导设置。

本文件只描述当前打包的那一个工作台。插件曾打包短剧、游戏、视频三个工作台与它们的画布交互；那条路线的决策与截图留在 git 历史与 `.agents/notes/`（见 `implemented/architecture/2026-12-10-oh-story-only-plugin.md`）。本文件不再为已移除的界面保留说明。

代码是唯一的行为权威。本文件说的每个界面事实都指向一个源文件，读者可以打开核对（路径相对 `packages/dsh-plugin/`）：

- 只有一个工作台页卡：`src/client/file-activity.ts` 的 `WORKBENCH_MODES`。
- 只在含创作文件的工作区展开、可收起：`src/client/workbench-presence.ts`。
- 页卡显隐设置：`src/client/workbench-settings.ts` 与 `src/client/workbench-settings-panel.tsx`。
- 空白会话欢迎引导与开关：`src/client/welcome-guide.tsx` 与 `src/index.ts` 的 `welcomeGuide`。
- 三层创作流程与步骤门槛：`src/story-flow.ts`。
- 流程预设与聊天指令：`src/client/story-flow-preset.ts`。
- 总览界面：`src/client/story-overview.tsx`。
- 窄屏单面板：`src/client/index.tsx` 的 `compactLayout` 分支。
- 工作台样式只用 DSH 主题变量：`src/client/plugin.css` 取用的 `--dsw-*`。

## Brand

Oh Story 以 DSH 内置工作台的形式出现，直接复用 DSH 的主题、字体、按钮与会话导航。作品画面是视觉重心，操作栏保持熟悉、克制，不另做独立品牌外壳、强制阶段向导或第二套对话界面。

## Product goals

让作者在同一空间里看完设定、大纲、正文与追踪状态，随时回到对话继续打磨：打开就能看清这本书走到哪一步、下一步该做什么；切去文稿或原生 Chat 顺手；正在手写的未保存草稿不会被 Agent 覆盖。

不新增后台数据库、第二套 Agent Runtime、供应商配置表单或重型剪辑器。工作台的记忆、布局与偏好都是可丢的界面状态，作品本身只在文件里。

## Personas and jobs

长篇网文作者：定方向、排卷纲与章纲、逐章写完并去 AI 味、审查后采用、在卷末回看追踪与设定缺口。
短篇作者：用三份根文件（`manuscript.md`、`settings.md`、`sections.md`）完成一篇，不做卷级流程。
改稿者：把已有稿件导入，读追踪，规划下一段。

## Information architecture

一个会话只有一个工作台页卡（「小说」）。页卡打开时，工作台 portal 进 DSH 的 `conversation.session`，与原生 Chat 并列：左侧文稿目录、中间编辑器与预览、右侧原生 Chat。

- 打开书的第一屏是「工作台总览」：三层流程的进度、下一步动作，以及流程预设选择。
- 文稿目录按书的目录族分组（正文、大纲、设定、追踪在前；拆文、扫榜、封面、插图、对标、参考资料为辅），可收起。
- 「工作台设置」按钮在页卡旁。它只控制页卡显隐：隐藏不删文件、不停用 Skills、不清草稿、不打断进行中的任务。当前只有一个页卡时，它的取消勾选与「显示全部」都是停用状态，至少要保留一个页卡；选择在当前浏览器按工作区记住（`workbench-settings.ts`）。
- 收起整个工作台用顶栏 `×`；收起后留一个角落启动按钮。该选择按工作区记住，跨重新加载与重启保留（`workbench-presence.ts`）。
- 空白会话且工作区没有创作文件时，只渲染欢迎引导：说明已有创作目录会开启工作台、新书要用支持技能的会话模式（`Standard` 或 `PTC`；`Minimal` 不加载技能），并提供「写小说」卡片。卡片优先把 `/story` 填入原生输入框；输入框已有内容时保留草稿，只提示作者自行输入该指令。没有原生输入框时，才改走剪贴板复制（`welcome-guide.tsx`）。引导可在当场关闭，也可在「插件 → `@oh-story/dsh`」开关，或用 `cordis.patch.yml` 的 `welcomeGuide: false` 固定。

## 创作流程模型

总览读的是声明式步骤表，不是界面分支：所有步骤在 `src/story-flow.ts` 的 `STORY_FLOW_STEPS`，`nextStep` 与 `tierProgress` 只遍历这个列表。增删或重排步骤是改数据，不改分支。

- 书级（一书一次）：开书访谈 → 故事核心 → 全书大纲 → 第一卷卷纲 → 前 10 章章纲 → 初始设定门槛（正式角色至少 3，势力或世界观至少 1；草稿不算）。
- 卷级（每卷重复）：排 10–12 章章纲 → 逐章五动作（写 → 去 AI 味 → 审查 → 修订 → 采用，每章照序）→ 卷末体检 → 从正文反推设定 → 下一卷。
- 收尾：目前只有占位步骤，还没有完整流程。

流程预设只关闭步骤，不改变解析器：`完整`（全开）、`快速`（跳过去 AI 味）、`涡轮`（只写正文）、`自定义`（作者自选）。预设是数据，新增一个预设不用改解析器或视图（`story-flow-preset.ts`）。

提案门槛：被否决或部分接受的提案会挡住它所属的步骤，总览显示原因，作者先处理提案再推进（`ProposalGate`）。

总览的主按钮把该步骤的完整指令送进原生 Chat 的输入框，作者用的是 DSH 自己的 composer、草稿与附件；工作台不自建第二套对话，也不自己调用模型。

## Design principles

- 工作区里的本地文稿就是作品本身。界面直接读取与写回这些文件，不建 sidecar 数据库。
- 写入一律走带版本条件的原子替换（`replaceIfVersion`）。人工编辑中的草稿优先于 Agent 或磁盘更新；版本不符时按文件提出冲突确认，不覆盖未保存的内容。
- 界面状态（页卡显隐、收起与否、欢迎引导、流程预设）都可丢弃；删掉它们不改变作品。
- 原生 Chat 与输入框始终保持挂载。收起只改布局宽度，带上下文进对话时绝不覆盖已有输入草稿与附件。
- 主按钮说创作动作，不说内部 ID、字段名或状态名。技术标识收在按需展开的细节里。
- 成人门槛只在一处宣告：书级 `premise.adult_profile.adult_only`。界面不在场景或角色层重复年龄挡门。

## Visual language

只沿用 DSH 的 `--dsw-*` 主题变量，浅色与深色随 DSH 同步切换：DSH 底色、原生边框与标签色、系统字体、轻边框。工作台不打包原型演示剧情或占位图；预览只显示工作区里真实存在的文件与媒体。

## Components

页卡栏与单一「小说」页卡、工作台设置对话框、总览（进度、下一步、流程预设）、文稿目录树、文本编辑器、Markdown 与 JSONL 预览、冲突确认按钮、欢迎引导、`oh_story_role` 调用的紧凑工具卡片、窄屏的面板切换与角落启动按钮。

## Accessibility

页卡栏是 `tablist`，方向键与 `Home` / `End` 只在可见页卡间移动，焦点清晰可见。

「工作台设置」用原生模态 `<dialog>`、带标签复选框与关闭按钮（`workbench-settings-panel.tsx`，行为由 `tests/workbench-settings.test.tsx` 看守）：

- `Escape` 关闭对话框，并把焦点退回当前可见的设置按钮。
- 只有真正的背板点击才关闭：按下与释放都落在对话框矩形之外才算；在对话框内按下再拖到外面、或选中文字后拖到背板，都不关闭。
- 只剩一个可见页卡时，它的复选框与「显示全部」都被禁用，避免把最后的入口关掉。
- 焦点环用 `:focus-visible`，颜色取 DSH 主题变量。
- 弹窗宽度与高度都按视口收敛：宽 `min(440px, 100vw - 32px)`、高不超过 `100dvh - 32px`，内容超出时对话框自身滚动。

窄屏的两个面板用 `tab` / `tabpanel` 关联，`aria-labelledby` 与 `aria-controls` 成对。图片与媒体预览用浏览器原生控件。错误状态用边界组件接住，显示可读的中文提示而不是堆栈。

## Responsive behavior

桌面以文稿与对话并排为主，目录与 Chat 按需展开。窄屏改为同会话内可切换的两块面板：「文稿」与「对话」，两块都保持挂载不重新加载，输入框与流程动作随时可点。

## Interaction states

覆盖：工作区没有创作文件（只出欢迎引导）、已有书但尚无大纲、尚无正文、章纲已就绪、逐章五动作进行、提案待决或被否决、设定门槛未满足、只有短篇根文件（`manuscript.md`、`settings.md`、`sections.md`、`characters.md` 任一；明确说明不走长篇流程）、媒体不可预览、未保存草稿冲突、工作台出错并被边界接住。

只有真正落盘的文件才算完成。界面不把「已准备提示词」或「已填入输入框」说成已送出或已完成。

## Content voice

主界面使用「设定、大纲、正文、章节、追踪、伏笔、去 AI 味、审查、采用、卷末体检」等创作词汇，不在主按钮上堆供应商参数、Python 路径或任务 ID。付费的生成（封面、插图）由技能在作者确认后调用，界面只说清它用什么配置，不假装已生成。

模型与 API 的归属要说清：对话模型与 Key 在 DSH 设置里管理；生图与配音等走各工具的环境变量，不会复用对话模型。设置面板本身不存密钥，也不改 DSH 配置。

作者可见的文字只用一种写法：简体中文，与本文、README 和模型提示一致（2026-12-19 制作人裁定；见 `.agents/notes/implemented/feature/2026-12-19-workbench-copy-simplified-only.md`）。同一个面板不得同时出现「工作台总览」与「显示的页卡」。书内文件的繁体拼法是数据，留在 `creative-paths.ts` 的别名表与文件名正则里，不放进界面文案；一本书正文与设定档的语言仍由该书 `.story/config.json` 的 `spec_language` 决定。`scripts/tests/ui-copy-script-consistency.test.mjs` 检查这件事。

## Implementation constraints

基于 React 18 与 React 19 的 DSH 官方 Browser 插槽实现，复用 Session Store、原生会话与既有媒体路由；不加第三方运行时依赖，不改固定上游知识资产。写入只走 DSH 的 `FileSystem` 与沙箱策略，与原生工具行为一致；媒体预览只读、扩展名白名单，本地文件用 HTTP 字节区间，非本地后端用 DSH 的受限字节 API（256 MiB 上限）。

验证顺序固定：定向单测、`pnpm verify`、`pnpm test:dsh`（打包进隔离的官方 DSH Web，由 Playwright 驱动浏览器验证；默认 Chrome，Windows 走 Edge，可用 `DSH_SMOKE_BROWSER_CHANNEL` 覆写）。界面事实变更要在同一次改动里补对应单测；只改文件、没有测试证据的界面说明不算完成。

## Open questions

- [ ] 总览主按钮目前把完整指令填进原生 Chat 输入框。待 DSH 开放正式的「简短界面摘要 / 完整指令」双通道后，再评估缩短界面文案；在那之前不绕过官方会话 API。
- [ ] 流程的「收尾」层只有占位步骤。完结卷的结构（收尾节奏、伏笔清算、完结体检）要不要进入总览，留待需求明确时单独评审。
