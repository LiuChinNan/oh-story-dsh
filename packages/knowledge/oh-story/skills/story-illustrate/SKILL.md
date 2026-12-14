---
name: story-illustrate
version: 1.0.0
description: "把 settings/visual-prompts.md 已定稿的 IMG- 提示词逐条交给宿主可见的生图能力，产物存到 {书名}/illustrations/。用于“出插图”“跑图”“把提示词生成图片”；不写提示词、不改视觉设定、不碰封面，也不做扣费任务台账。"
license: MIT
---

<!-- story-io-contract begin -->
## JSON 輸入與輸出契約

1. 先把作者的需求整理成 `story-illustrate-input` JSON（schema 在 `references/data/story-illustrate-input.schema.json`）。
2. 缺欄位、型別不對，或值不在 enum 裡時，逐項問作者；不要猜，也不要先做再補。
3. 用 `json-schema.js` 驗證輸入；不通過就停，回報缺什麼。
4. 完成後只輸出 `story-illustrate-output` JSON（schema 在 `references/data/story-illustrate-output.schema.json`）；需要更多資訊時用 `run_status: needs_input` 並列 `questions`。
5. 會改到書的結果（正文或任何 schema state）先寫成 `story-proposal` 提案，`output.proposal_id` 指向它，`run_status: pending_accept`；只有作者 accept（全部或部分）後才套用，reject 的理由永久保留。state 變更至少包含：角色成長、死亡、轉學或遠行；派閥被消滅或合併；場景或道具被永久破壞或換持有者；秘密被公開或新增知情者。
6. 不要自己逐字判斷是否改到書：先跑 `node scripts/classify-change.mjs --input <change.json>`，`proposal_required: true` 就一定走提案。
7. 純查詢或分析（不改書）可以直接輸出，不必提案。
<!-- story-io-contract end -->

# 插图生成（薄壳）

把 `settings/visual-prompts.md` 里已经写好的 `IMG-...` 条目跑成图，存进 `{书名}/illustrations/`（旧名 `插画/`、`插圖/`）。

本技能只做「把定稿提示词变成图片文件」这一件事：不写提示词、不改视觉设定、不碰封面、不建任务台账、不做断点续跑。

## 生成通路

- **只用宿主当前可见的生图能力**（如 Codex 的 `image_gen`、Antigravity 的 `generate_image`）。没有可见的生图工具就停下，用白话说明「这个环境里没有生图工具，可以把提示词复制到有生图功能的地方跑」，**不擅自切到付费接口**。
- 作者明确要求走 API 时，先确认他已自行配好 key，再按 `story-cover` 的 `references/api-fallback.md` 那套变量与命令执行；变量名、命令与报错不贴给作者。
- 一次调用只跑一条条目。多条属于同一批时逐条跑，不做并行轰炸。

## 工作流

1. **列清单**：跑 `node {skill 根}/scripts/list-pending.js --project {书目录}`，拿到每条 `IMG-...` 的名称、用途、状态与下一版存档路径；没有 Node.js 时直接读 `visual-prompts.md` 与 `illustrations/` 目录手工核对。
2. **定画幅**：比例取自 `settings/visual-assets.md` 顶部的 `- 制作形态：`（如「2:3 直幅」）；写的是「待创作者拍板」或读不出时，一次问清，不猜。
3. **报清单等确认**：把本批要跑的条数、每条的用途与存档路径一次列给作者，然后停下等明确答复（「跑」「开始」「出这几张」算确认；「好」「继续」「应该可以」不算）。**未确认不发起任何一次调用。**
4. **逐条生成**：按清单顺序跑；单条失败记下原因继续下一条，不无限重试，也不擅自换模型或改提示词。
5. **存档**：图片存为 `illustrations/IMG-<编号>_v<N>.png`，`N` 自增、绝不覆盖旧版；旁边存同名 `.prompt.txt`，内容是本次实际送出的提示词原文（与 `visual-prompts.md` 不一致时以实际送出为准，并在回报里说明）。
6. **回报**：出了哪几张、各自路径、哪几条没成与原因、下一版从哪个编号接。

## 边界

- **提示词有问题就回去改**：缺条目、`- 参考：` 不对、被连戏锁点名却没带锁定词，一律回 `story-image-prompts` 改完再跑；不在生图环节临时改词，否则 `visual-prompts.md` 与成图就对不上。
- **视觉设定不在这里改**：人物长相、造型、场景布局要调整，回 `story-assets`。
- **封面不归本技能**：含书名与笔名的封面走 `story-cover`，它自己负责平台比例、安全区与上传尺寸。
- **不建台账**：不写 job JSON、不建确认码、不记扣费流水；本技能只认「这一次清单、这一次确认」。

## 按需查阅

- 清单格式、存档命名与版本递增、失败与重跑、成本纪律：[批量出图与存档规则](references/batch-and-archive.md)

## 完成标准

本批每一条都落到 `illustrations/` 下唯一的 `IMG-<编号>_v<N>.png` 与同名 `.prompt.txt`，或明确报告失败原因；没有未经确认就发出的调用。`visual-prompts.md` 与 `visual-assets.md` 一字未改。
