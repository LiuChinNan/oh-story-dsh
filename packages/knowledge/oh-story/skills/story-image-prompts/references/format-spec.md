# 图片提示词格式规范（正式项目模式）

撰写并落盘 `{书名}/settings/visual-prompts.md`（旧名 `图片提示词.md`／`圖片提示詞.md`），用于机器校验与连戏锁引用时，按本规范组织条目与字段。若只是轻量起草几条独立生图提示词，按 `SKILL.md` 的轻量模式直接输出即可，不必强套完整槽位语法。

## 一、条目结构与编号

- **二级标题**：每项设定图使用 `## IMG-... · <名称>`。`IMG-` 与 `REF-` 编号后缀仅使用大写英文字母、数字与连字符 `A-Z0-9-`；`IMG-...` 只标识提示词条目，不代表磁盘上已存在成图。
- **字段清单**（字段顺序不限，使用标准字段名即可）：

| 字段 | 类别 | 写法要求 |
|---|---|---|
| `- 参考：` | 脚本必需 | 填写 `无`、`无外部参考`（支持括号说明，如 `无（纯文生图）`）或真实 `REF-...` 槽位，见下文第二节 |
| `- 用途：` | 展示推荐 | 简明交代本张设定图用来固定什么外观、视角、状态或定调意图；点明所依据的 `visual-assets.md` 条目名 |
| `### 可复制提示词` | 脚本必需 | 小节内**只放顶格以 `>` 开头的引用块**，不混入普通列表、分隔线、条目编号、文件路径或流程备注 |

- **语种约定**：`- 用途：` 等说明文字跟随书稿语言（`spec_language`）；`### 可复制提示词` 正文**固定用英文**写，人名、地名、专名保留原文或按 `visual-assets.md` 的 `- 提示词名称：` 拼写，不逐字音译。

## 二、`- 参考：` 槽位语法

- **无外部参考图**：写 `- 参考：无` 或 `- 参考：无外部参考`（支持后接括号或分号补充说明，如 `- 参考：无（纯文生图）`、`- 参考：无外部参考；三视图保持同一脸型与服装细节`）。
- **绑定项目内真实图片**（支持 `.png` / `.jpg` / `.jpeg` / `.webp`）：

```text
REF-<slot>（顺序：<n>）· <项目相对路径>《<名称>》（用途：<用途>；控制：<范围>；不得控制：<范围>）
```

- 多张参考图之间用中文全角分号 `；` 连接，顺序从 `1` 连续编号；同一张图片在单条内只占一个 `REF-...` 图位。
- `用途` 从固定十项词表中选填**唯一**主作用（一图兼顾两事时把次要作用写入 `控制：`）：
  `外貌` / `主体` / `造型状态` / `空间布局` / `构图` / `尺度` / `效果` / `起始帧` / `结束帧` / `风格`
- 标点使用全角冒号 `：`、全角括号 `（）` 与中点 `·`，不得用 `/` 代替字段分隔符。
- **`story-cover` 产出的封面图**可以直接当参考图挂入（`用途：风格` 或 `构图`），路径写 `{书名}/封面/封面_vN.png`；本技能不反向产出封面提示词。

## 三、连戏锁与条目的对应

`visual-assets.md` 的 `- 连戏锁：` 可在 `插画项：` 里点名本文件的 `IMG-...`：

```markdown
- 连戏锁：LOCK-JIANGCHEN-DRESS《江晨松枝绿常服》（章：入画；插画项：IMG-JIANGCHEN-SHEET）· 锁定词：pine-green lapel service jacket
```

被点名者的 `### 可复制提示词` 必须原字包含该 `锁定词`；`check-prompts.js` 会跨文件核对，缺词即硬拦。反向不需登记：本文件不抄 `LOCK-...` 编号，也不列它覆盖了哪些章次。

## 四、完整条目示例

```markdown
## IMG-XUTANG-SHEET · 许棠角色板

- 用途：固定人物「许棠」五官脸型与造型「许棠—夜班工装」。
- 参考：无（纯文生图）

### 可复制提示词
> Full-body character sheet of a woman in her late twenties, front view alongside a head-and-shoulders profile inset on one shared ground line. Narrow oval face, a short gap at the outer tail of her left eyebrow, black hair tied low at the nape. Dark forest-green work overshirt over a washed off-white crew-neck tee, charcoal straight-leg trousers, scuffed black ankle boots. Soft even studio key light from upper front-left, plain neutral light-grey background, consistent facial identity across both views, no view labels, no callout lines, no dimension marks, no text, no watermark.
```
