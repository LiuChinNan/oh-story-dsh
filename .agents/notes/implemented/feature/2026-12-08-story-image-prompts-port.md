# Agent Note: 把短劇圖片提示詞技能移植成長篇的 story-image-prompts

Status: Implemented

## Problem

`story-assets`（[移植筆記](../feature/2026-12-08-story-assets-port.md)）把人物、造型、地點、道具、聲線與連戲鎖寫進 `settings/visual-assets.md`，並在 `CON-07` 宣告「連戲鎖點名的封面、插圖與宣發圖提示詞，要在正文原字帶入鎖定詞」。但當時**沒有任何技能產出這些提示詞**，那句規則是懸空的，`插画项：` 欄位也沒有可引用的目標。短劇管線裡負責這一段的是 `short-drama-image-prompts`，把它移植過來正好補上這個缺口。

## Decision

新增 `packages/knowledge/oh-story/skills/story-image-prompts/`，只寫 `{書名}/settings/visual-prompts.md`（zh-CN `图片提示词.md`、zh-TW `圖片提示詞.md`），只服務長篇，只做無字圖。

- **與 `story-assets` 分家**：一個階段一個技能。`story-assets` 管設定事實，`story-image-prompts` 管衍生提示詞；兩者靠 `visual-assets.md` 的條目名與 `- 连戏锁：` 的 `插画项：` 對接，不共用文件、不共用規則表（`AST`／`CON` 對 `IMG`）。
- **與 `story-cover` 分工**：含書名、筆名、平台比例與安全區的封面提示詞仍歸 `story-cover`；本技能只做無字設定圖、插圖、宣發圖與定調圖。封面圖可以反向當參考圖掛入（`用途：风格`／`构图`），但本技能不產封面提示詞、不改封面模板。
- **語種**：`### 可复制提示词` 正文固定英文，人名地名保留原文或照 `visual-assets.md` 的 `- 提示词名称：` 拼寫；`- 用途：` 等說明文字跟 `spec_language`。不新增 `prompt_language` 設定鍵。
- **可移植核心逐字保真**：編寫順序六步、角色／場景／道具三種設定圖要點、道具字跡五種落地寫法、參考圖控制邊界與未核驗聲明、換裝與狀態圖寫法重心、局部改圖三件事、`IMG-01`～`IMG-13` 規則表。
- **詞彙替換（窮舉）**：`剧集/<EP>/图片提示词.md` → `settings/visual-prompts.md`；`视觉设定.md` → `visual-assets.md`；`剧本`／`分镜`／`跨多镜`／場次 ID → 正文與 `CH{三位章號}-S{場次}`／跨多章；`prompt_language` → 固定英文；`完整项目模式` → `正式项目模式`（與 SKILL.md 的模式名一致）；`short-drama-assets` → `story-assets`；`short-drama` 的格式校驗 → `check-prompts.js`；`short-drama-produce` 出圖 → 作者在宿主生圖工具執行。另有兩處屬追加而非改寫：`- 用途：` 欄位補「點明所依據的 `visual-assets.md` 條目名」，以及格式規範的用途示例改成點名人物與造型條目。
- **硬校驗**：`scripts/check-prompts.js`（Node.js 18+、零依賴、CommonJS，附 `layout.js` 第七份副本）硬擋標題與編號、`- 参考：` 缺漏與 REF 槽位（順序連續、十項用途詞表、控制與不得控制齊全、有 `--project` 時路徑須存在）、`### 可复制提示词` 混入非引用行、正文夾 `IMG-`／`REF-`／`LOCK-` 或檔案路徑，以及被 `插画项：` 點名卻漏掉鎖定詞的條目。軟提醒涵蓋過短、空泛畫質詞、中文佔比過高、缺 `- 用途：`。測試 11 項在 `scripts/tests/story-image-prompts-check.test.mjs`，由 `pnpm test:prompts` 執行並納入 `pnpm verify`。
- **接線**：`story/SKILL.md` 路由表加一列；`story-long-write/SKILL.md` 流程銜接拆成設定與提示詞兩行；`artifact-layout.md`（含 story-setup 鏡像）書目錄樹與設定檔對照表各加一列；七份 `layout.js` 的 `SPEC_FILES` 加 `visualPrompts`；`story-setup` 的部署計數 15 → 16；DSH 覆寫與路由句；`skill-provider.test.ts` 目錄數 15 → 16。

## Alternatives considered

- **併入 `story-assets` 當第二階段**：一個技能管兩份文件、兩套不變量，`check-assets.js` 要同時驗兩種格式，且路由層「視覺設定」會同時指拆設定與寫提示詞。分家後每個階段的完成標準仍然單一。
- **連封面一起接手**：`story-cover` 的文字層（書名、筆名、字體、安全區）與平台比例是另一套學問，接手等於重寫它並改 `story-publish` 的呼叫；而且作者要的是「封面」，不是「一張圖」。
- **不落盤、只做輕量輸出**：連戲鎖的 `插画项：` 就沒有穩定引用目標，也無法機器校驗。保留 `IMG-` 編號才讓跨檔規則成立。
- **新增 `prompt_language` 設定鍵**：多一個契約面、多三份 layout 與文件同步，換來的只是「可以寫中文提示詞」，而生圖模型對中文提示詞的穩定度本來就差。

## Risks

- **兩個技能爭同一個上游**：作者若先跑 `story-image-prompts` 才發現設定沒拆，會拿到空條目。已在 SKILL.md 寫明「缺條目先回去拆設定，不在這裡憑空編外觀」，但流程順序仍靠作者自律。
- **鎖定詞要求原字（含大小寫）**：`check-prompts.js` 是字面比對，句首大寫會硬擋。這是「原字保留」規則的直接後果，代價是偶爾要改寫句子開頭；不改成忽略大小寫，否則鎖詞約束會鬆掉。
- **語種軟提醒靠比例**：CJK ≥ 8 字且佔比 > 5% 才提醒，短專名不會誤報，但一句中文夾在長英文裡可能漏報。這是取捨，不追求完美偵測。
- **第七份 `layout.js` 副本**：目錄契約改動時要同步七份，漏一份就解析不一致。

## Verification

- `pnpm test:prompts` 11 項全過：合格文件通過並核對鎖定詞與參考圖路徑、壞標題仍驗該段欄位、缺 `- 参考：`、REF 順序與用途錯、參考圖不存在（僅 `--project` 時）、引用塊混行、正文夾編號與路徑、編號重複、漏鎖定詞、軟提醒與 `--strict`、檔案讀不到。
- `npx tsx scripts/check-oh-story-index.ts`：0.13.0、16 skills、7 roles、`agents_version` 47。
- `pnpm verify` 退出 0。

來源：本次提交。
