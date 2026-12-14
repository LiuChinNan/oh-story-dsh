---
name: story-image-prompts
version: 1.0.0
description: "为长篇书稿的角色/场景/道具设定图、换装与状态图、局部改图及视觉定调图编写可直接复制的静态图片提示词，写入 settings/visual-prompts.md。不负责封面（含书名笔名归 story-cover）、不拆视觉设定、也不直接调用外部模型出图。"
license: MIT
---

<!-- story-io-contract begin -->
## JSON 輸入與輸出契約

1. 先把作者的需求整理成 `story-image-prompts-input` JSON（schema 在 `references/data/story-image-prompts-input.schema.json`）。
2. 缺欄位、型別不對，或值不在 enum 裡時，逐項問作者；不要猜，也不要先做再補。
3. 用 `json-schema.js` 驗證輸入；不通過就停，回報缺什麼。
4. 完成後只輸出 `story-image-prompts-output` JSON（schema 在 `references/data/story-image-prompts-output.schema.json`）；需要更多資訊時用 `run_status: needs_input` 並列 `questions`。
5. 會改到書的結果（正文或任何 schema state）先寫成 `story-proposal` 提案，`output.proposal_id` 指向它，`run_status: pending_accept`；只有作者 accept（全部或部分）後才套用，reject 的理由永久保留。state 變更至少包含：角色成長、死亡、轉學或遠行；派閥被消滅或合併；場景或道具被永久破壞或換持有者；秘密被公開或新增知情者。
6. 不要自己逐字判斷是否改到書：先跑 `node scripts/classify-change.mjs --input <change.json>`，`proposal_required: true` 就一定走提案。
7. 純查詢或分析（不改書）可以直接輸出，不必提案。
<!-- story-io-contract end -->

# 长篇美术设定图提示词

把 `settings/visual-assets.md` 已定性的外观写成可直接复制的角色设定图、场景空镜设定图、道具设定图、换装与状态图、局部改图或视觉定调图（Lookdev）提示词，落盘 `{书名}/settings/visual-prompts.md`（旧名 `图片提示词.md`／`圖片提示詞.md`）。

只做**无字图**：含书名与笔名的封面归 `story-cover`，本技能不写封面提示词、不改封面模板。

## 快速开始

```text
使用 story-image-prompts 技能，为本书已确定的人物、地点和道具写可直接复制的图片提示词
```

## 模式选择（正式项目 vs 轻量起草）

- **轻量 / 草稿模式**：作者只要为单个角色、场景、道具或测试画面快速起草几条静态提示词（没有书目录、或明确说只要看看）时，直接输出简短用途说明与可直接复制的提示词正文，**不套用 `IMG-...`／`REF-...` 槽位语法、不落盘**。
- **正式项目模式**：落盘 `settings/visual-prompts.md`、要跑 `check-prompts.js`、要让连戏锁的 `插画项：` 指向本文件条目时，完整遵循 [图片提示词格式规范](references/format-spec.md)。

## 工作流

1. **核对设定与板式**：对照 `settings/visual-assets.md` 确认本项属于角色设定图、换装/状态图、场景空镜图、道具设定图、分栏对照设定板、视觉定调图还是局部改图；条目名与 `外观特征` 照抄，**待创作者拍板项不写提示词**。场景锚点用细纲分场的 `CH{三位章号}-S{场次}`（如 `CH004-S2`）。
2. **核心特征优先落笔**：按「设定图类型与主体 → 固定核心外观 → 本张造型/视角/状态 → 构图版式与尺寸参照 → 材质色彩与布光 → 背景清场与字迹排除项」组织正文（见 [美术设定图与视觉定调指南](references/sheet-prompt-guide.md)）。单图默认画单一共存状态，同板展示开合或多分区对照须明确声明分栏；多视图并排时补无视图标签/尺寸标注约束。
3. **落实连戏锁与字迹规则**：被 `visual-assets.md` 的 `- 连戏锁：` 在 `插画项：` 点名的 `IMG-...` 条目，须把 `锁定词` 原字带入 `### 可复制提示词`；画面字迹严格遵循设定规则，要求生成可读文字时绝不同时挂全局禁字词（详见 [阶段规则](references/stage-contract.md)）。
4. **干净正文与直接改稿**：`### 可复制提示词` 内不夹条目编号、文件路径或流程备注；收到明确的改词或局部改图要求时，先读磁盘最新文件再更新对应 `IMG-...`（见 [换装状态图与局部改图指南](references/variants-and-edits.md)）。整批请求一次写完所有指定条目。
5. **落盘后自检**：跑 `node {skill 根}/scripts/check-prompts.js --project {书目录}`；硬拦项补齐再交，软提醒按需处理。

## 站内衔接

- **上游**：`settings/visual-assets.md` 由 `story-assets` 产出，是本技能唯一取材来源；缺条目先回去拆设定，不在这里凭空编外观。
- **下游**：要真的出图时交 `story-illustrate`（逐条确认后调用宿主生图能力，存到 `{书名}/illustrations/`）；本技能只交提示词，不调用模型、不写图片文件。
- **封面边界**：书名、笔名、平台比例、字体与安全区一律归 `story-cover`；本书封面提示词由它产出，本技能只负责无字设定图与插图，两边用同一套 `锁定词` 对齐。
- **写正文或细纲**回 `story-long-write`；本书要改编成短剧时，本文件与 `visual-assets.md` 一起作为移交底稿。

## 按需查阅

- 条目字段与 `- 参考：` 槽位语法：[图片提示词格式规范](references/format-spec.md)
- 阶段边界与规则分级：[阶段规则](references/stage-contract.md)
- 通用编写顺序、角色/场景/道具板式、字迹规则、视觉定调图与英文正例：[美术设定图与视觉定调指南](references/sheet-prompt-guide.md)
- 换装与分视角状态图、局部改图精简写法与自然语言修订：[换装状态图与局部改图指南](references/variants-and-edits.md)

## 完成标准

所有指定条目具备唯一 `IMG-...`、合规 `- 参考：` 与干净可复制的 `### 可复制提示词` 即完成；被连戏锁点名者已原字带入 `锁定词`，`check-prompts.js` 无硬拦项。规则表里 `reviewed_invariant` 的语义判断仍由作者或审稿人逐条核对。生图、封面、审查与改编不自动启动。
