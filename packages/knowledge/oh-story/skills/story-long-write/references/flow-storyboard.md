# 分镜、投影与镜头纪律（flow-storyboard）

> 谁读：主会话排分镜、投影细纲时整份读；`story-director` 读「模板」「导演方法」两节。已有 `outline/storyboard-{NNN}.json` 的书，细纲一律由分镜投影，不另起一套。

## 一、为什么先排分镜

细纲现在只写到「地点、人物、戏眼」，读者站在谁的位置、先看到什么、这一刻还被藏住什么，全靠写手在正文环节临场决定。临场决定的后果是写成「概述发生了什么」，而不是「读者看见什么」。分镜把五样在动笔前钉死：**视点、揭露顺序、藏住什么、声音、剪接点**。

分镜是源，细纲是投影。两者冲突时以分镜为准；要改细纲先改分镜，否则两份对不上，写手拿到的是两套事实。

## 二、模板

一章一档，`outline/storyboard-{NNN}.json`：

```json
{
  "schema_version": 1,
  "kind": "storyboard",
  "id": "sb-001",
  "chapter": 1,
  "title": "{章名}",
  "volume_segment": "{L1-01 第一段剧情：一句话}",
  "goal": "{一句话说清这章要发生什么}",
  "word_target": 2200,
  "revision": 0,
  "scenes": [
    {
      "id": "s1",
      "name": "{场名}",
      "place_slug": "{visual-assets 的地点条目 slug}",
      "present_ids": [
        "character:{人物条目名}"
      ],
      "viewpoint_id": "character:{一个人物条目名}",
      "purpose": "{读者此刻要知道、担心或期待什么}",
      "shots": [
        {
          "order": 1,
          "looking_at": "{取景与画面里最显眼的东西}",
          "moving": "{第一拍动作或对白}",
          "hidden": "{此刻读者还看不到什么；没有就写「无」}",
          "sound": "{环境底声／对白／静默}",
          "cut_to": "{切在哪个动作或信息上}"
        }
      ]
    }
  ],
  "edit": {
    "scene_links": "{上一场收在什么画面，下一场从什么画面起；单场写「单场到底」}",
    "ends_at": "{最后一镜的画面与钩子}"
  }
}
```

## 三、导演方法

- **一场一个连续时空**：地点或时间跳切就换场，场次从 1 起连续编号，不跳号。
- **一场只跟一个人**：视点写一个人物条目名。多人在场时只写视点人物看得见、听得见、想得到的；别人的反应只能落在外部可观察处（动作、语气、停顿）。
- **一场 2–6 个镜头**：单镜 120–180 字，按字数目标反推镜数（2200 字约 12–18 镜）。超过 6 镜的场通常该拆场，不足 2 镜的场通常只是过场，考虑并进相邻场。
- **每个镜头五样齐全**：看什么、谁在动、藏住、声音、剪到。「藏住」是这个阶段最值钱的一栏——它决定读者什么时候知道什么；确实无可隐藏时写「无」，不留空。
- **剪接点落在动作或信息上**：不切在「于是」「然后」，切在刀将落、门刚推开、话没说完、东西刚露出来那一拍。
- **首场给画面，末镜给钩子**：第 1 场第 1 镜要立刻有画面与麻烦，不拿天气空景开场；本章最后一镜要停在一个具体画面或未落的一拍上，禁总结判词。
- **不越界**：字数目标、必发生事件、停笔点照卷纲与既有细纲；碰「先问作者」的项挂起列候选，不擅自加主线。

## 四、投影到细纲（映射表）

分镜定稿后按本表投影成 `outline/chapter-{NNN}.md`，细纲字段一个不少：

| 细纲字段 | 从分镜哪里取 |
|---|---|
| 核心事件 | `goal` |
| 字数目标 | `word_target` |
| 属于哪段剧情 | `volume_segment` |
| 目标情绪 | 卷纲「情绪弧线」里本章那一行；没列就按本章目标推 |
| 主角目标/关键选择 | 视点场的 `purpose` ＋主角那一镜的 `moving` |
| 章首钩子 | `scenes[0].shots[0].looking_at` ＋ `.hidden` |
| 爽点 | 卷纲段「怎么兑现、好处归谁」 |
| 这章怎么走（五段） | 按 `scenes[].shots[]` 的 `order` 压成起因／发展／转折／高潮／结尾，每段一句，不抄镜头原文 |
| 分场 | 每场一行：`place_slug`、`present_ids`、`purpose` |
| 情节安排 | 主线推进＝`goal`；辅线＝卷纲段的次要收获 |
| 人物关系和出场顺序 | 出场顺序＝各场 `present_ids` 按场序去重；关系与信息差＝各场 `viewpoint_id` 与 `hidden` 的差集 |
| 情节细化 | 每镜一行：谁做了什么＝`moving`；作用＝由 `looking_at`、`hidden` 推出的钩、阻滞、反咬或代价 |
| 结尾设定和钩子 | `edit.ends_at` |
| 这场怎么看（可选小节） | 每场取 `viewpoint_id`、`shots[0].looking_at`、`hidden`、`sound`、`cut_to` |

投影后照常跑 `check-outline-contract.js`；细纲段落契约不因分镜放宽。`#### 这场怎么看` 属可选小节，写了就照上面五行齐；不写不影响契约，但写手会少一层画面依据。

投影后再跑 `node {skill 根}/scripts/check-storyboard-projection.js --book {书} --chapter {N}`：它比对分镜（`outline/storyboard-{NNN}.json`）的 `id` 与 `revision` 和切点表（`outline/chapter-cuts.json`）那一列的 `storyboard` 戳记。它报 id 或 revision 不符，就是细纲比它的分镜旧：回分镜改，再按新分镜重新投影，不直接改细纲；改完再跑一次，清零才交下去。要一次核整本书就不带 `--chapter`（只带 `--book {书}`），它扫出所有有分镜或有切点的章。它也比对切点那一列的 `cast` 与各场 `present_ids`：少一个或多一个都阻挡，只有顺序不同则列提醒，不改结束码。

投影本身可重跑：`node {skill 根}/scripts/project-storyboard.js --book {书} --chapter {N} [--write]` 只写正本的场景与切点那一列的 `storyboard` 戳记、`cast`，不新增其他文件；不加 `--write` 是试算，同一份分镜重跑不会改动位元组。

`--write` 走提案优先：落盘前它在书的 `.story/proposals/accepted/` 里找已接受、且会写 `sequence:{N}` 与 `chapter-cuts` 这两个 target 的提案条目（`op` 是 create/replace/append 才算写入；id 按 `targets.js` 的数字规范比对，`sequence:001` 与 `sequence:1` 同一个）。没有已接受提案就什么都不写，打印试算结果与下一步并返回非零。接着照 story-proposal 的流程做：把两列的目标写成一份提案（node 用 `volume.chapter-outlines`，items 的 `target` 用 `sequence:{N}` 与 `chapter-cuts`，`op` 用 `replace`），作者接受后才落盘：

```text
node {story-proposal 根}/scripts/proposal.js create --book {书} --input {提案.json}
node {story-proposal 根}/scripts/proposal.js accept --book {书} --id {id} --all
node {skill 根}/scripts/project-storyboard.js --book {书} --chapter {N} --write
```

`project_layers.js --write` 同一道门：它的输入除 `sequence_path`、`cuts_path` 外还要带 `book`（书根），缺已接受提案时打印试算结果与下一步、不写文件、返回 1。

## 五、镜头纪律（正文阶段）

**镜头思维可以用，镜头术语不能写。**

- 可以带进正文的是三样抽象面：**视点**（读者跟着谁）、**揭露顺序**（先看到什么后看到什么）、**声音**（环境底声、对白、静默）。
- 不能带进正文的是镜头表里的取景词与工种词：特写、近景、中景、全景、推轨、摇镜、拉镜、景别、切镜、机位、画外。这些出现在叙述里，读者会以为在读剧本。
- 把「看什么」翻译成「人物看见了什么」：不写「镜头特写她攥紧的手」，写「她把手攥进袖口，指节顶起一层布」。
- 分镜里「藏住」的东西，正文里就不写；不要用「她不知道的是」提前透底。

`story-deslop` 的「长篇干硬镜头叙述」分支会抓纯叙述段偏长又缺口语连接词的写法；分镜投影出来的细纲如果被写成了镜头流水账，那一段会被判缺陷，回细纲重排，不是在正文里补救。

## 六、何时排分镜

- **新书、新卷**：排细纲前先排分镜，一章一档，不跳章。
- **既有书**：没有 `outline/storyboard-*.json` 的照原流程直接写细纲，不强迫补历史章。
- **大修**：重排某一章的场面与信息顺序时，先改该章分镜再投影细纲，不直接改细纲。
- **只有作者明确说「不用分镜」时**才跳过，并在细纲的排纲笔记里记一句原因。
