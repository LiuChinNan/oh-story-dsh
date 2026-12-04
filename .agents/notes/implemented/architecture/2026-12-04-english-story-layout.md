# Agent Note: 英文目录树与 spec_language 契约

Status: proposed

## Problem

14 个 story-* skill 的目录形状被编码了两次：散文里的路径字面（49 份 md、335 处）与脚本里的字符串（约 555 处命中、约 20 份脚本有真实路径构造），两处没有共同权威，只靠零散的 `['大纲','大綱']` 补丁式 fallback 兜底。结果是：目录名写死 zh-CN，繁体项目要另打补丁；设定档内容语言也只能写死。DSH 外挂侧另有 `creative-paths.ts` 的 `STORY_DIRECTORIES` 常量，形成第三份形状定义。

## Proposal

1. 新增 `skills/story-long-write/references/artifact-layout.md` 作为唯一契约：结构名（settings/outline/chapters/tracking/benchmarks/deconstructions）固定英文，书名目录例外；设定档名默认英文，可由 `spec_file_names` 切到 zh-CN／zh-TW；内容语言由 `{书}/.story/config.json` 的 `spec_language` 决定（缺省 zh-CN，繁体用 zh-TW）。
2. 新增 `scripts/layout.js`：读英文优先、繁中次之、简中再次；写入只写英文；提供 spec 档、卷纲／细纲、逐章记录、work 目录的解析。
3. 新增 `scripts/migrate-layout.js`：默认乾跑，`--apply` 才改名；symlink 层只报告不改；目标冲突即报错。
4. 分批把 49 份 md 与约 20 份脚本改走契约；story-setup 的 agent-references 是镜像，改源档同步。

第一批落契约、解析器、迁移器与 story-long-write 的入口说明，同时镜像到 story-setup。第二批把 long-write、review、import、short-write、deslop 的脚本接上解析器：`tracking_commit`、`wordcount_core`、`check-outline-contract`、`check-outline-copy`、`build_writer_prompt`、`build_architect_brief`、`build_outline_brief`、`author_memory_commit`、`check-phase2-contract`、`check-delivery-contract`、`slice-genre-pack`、四个 `check-ai-patterns` 副本；三个 `tracking_commit` 与三个 `wordcount_core` 副本哈希统一。第三批把 56 份 md 的路径字面改到英文树（含 story-setup 的 agent-references 镜像与 deslop 共享副本，哈希复核一致），并把 DSH 外挂的目录判定改为新旧并认：`creative-paths.ts` 的 `STORY_DIRECTORIES`／`SHORT_STORY_FILES`、`workspace-route.ts` 的书籍识别与 tracking 路径、`native-hooks.ts` 的正文字段解析／细纲定位／追踪状态与导入标记／短篇硬门禁、工作台的分组与时序标记、`file-activity.ts` 的目录标签。拆文產物樹（`章節/劇情/角色/設定`）維持中文，只在工作區層改用 `deconstructions/`。仍待办：`manifest.json` 哈希刷新、外挂单测（本机无 node_modules 未跑）。

## Alternatives considered

- 只改文档、不改脚本：新英文树会被脚本找不到，等于半断链。
- 只改脚本、不改文档：agent 照旧写中文树，英文树没人建。
- 一次性全部改完：改动面 500+ 处且无脚本测试网，风险高于分批。
- 用 config 决定目录名（而非固定英文）：目录形状多态会让每支脚本都要读 config，且工作台扫描成本上升；不采纳。

## Verification

- `node --check` 过 8 个 skill 的 scripts 全量。
- 长篇：英文树与旧中文树两本 fixture 各跑 `tracking_commit check`、`storyctl chapter check`、`build_writer_prompt`、`check-outline-copy`、`check-outline-contract`、`build_architect_brief world/volume`，退出码与改前一致。
- 短篇：`manuscript.md/settings.md/sections.md` 与旧名 `正文.md/設定.md/小節大綱.md` 两套各跑 `check-phase2-contract`、`check-delivery-contract --counts`、`check-ai-patterns`。
- 迁移器：合成旧书 24 项改名一次到位、重跑乾跑为 0；真实书乾跑 0 改名、3 个 symlink 层只警告。
- 文档：改 56 份，旧路径 token 残留扫描为 0（契约的别名为对照表本身）；`story-long-write/references` 与 `story-setup/references/agent-references` 同名档哈希一致，deslop 共享副本三份哈希一致。
- 新增 `scripts/tests/creative-layout.test.mjs`（`pnpm test:layout`，node:test）：解析、别号、config、短篇档名、迁移干跑／套用／幂等、symlink 跳过，7 项全过。
- 外挂新增 `tests/creative-paths.test.ts` 与 `tests/native-hooks.test.ts` 的「English story layout」段；全套 `vitest run` 41 个测试档、378 项全过；`tsc --noEmit` 与 `eslint`（改动的 7 个档）均无错。
- 拆文树（第三批）：`layout.js` 加 `resolveDeconstructionLayout`／`resolveBenchmarkLayout`；`inspect_existing_assets.js`、`manage_analysis_run.js`、`render_relation_chart.py` 接上；新增 `scripts/tests/deconstruction-layout.test.mjs`（7 项：英文树解析、旧树可读不写、benchmark 映射、inspect 识别、两棵树的 plan、脚本零中文目录 join）；skill 文档改写改为只动代码围篱与行内代码，散文里的「剧情/角色」不再被误切，五份 `layout.js` 副本哈希一致。

## Risks

- 转换期间新旧并存：靠“读旧名、写新名”与迁移器收敛；并存时新名优先并报冲突。
- symlink 层（`蟻后的前夜/設定 -> wiki-root/raw/...`）不能直接改名，迁移器已跳过；要搬需搬实体目标再重连。
- `manifest.json` 的逐文件哈希会因改动失配，`pnpm assets:check` 会红；需在第二批统一刷新清单，或接受该项为已知红。
- DSH 外挂未同步前，工作台只认中文目录；新英文树的书在工作台会缺页。
