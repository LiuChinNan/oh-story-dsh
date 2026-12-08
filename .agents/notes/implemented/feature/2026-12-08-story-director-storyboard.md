# Agent Note: 分鏡先行、細綱投影，新增 story-director

Status: Implemented

## Problem

細綱目前只寫到「地點、人物、戲眼」與「情節細化：誰做了什麼／作用」。誰在看、先看到什麼後看到什麼、這一刻還被藏住什麼、有什麼聲音、剪在哪一拍，這五樣沒有欄位，全靠寫手在正文環節臨場決定。臨場決定的結果是寫成「概述發生了什麼」，而不是「讀者站在誰的位置看見什麼」——作者要的電影感就是卡在這裡。

## Decision

在卷綱與細綱之間插入分鏡階段，分鏡為源、細綱為投影。

- **新助手 `roles/story-director.md`**：讀卷綱劇情段（`outline_view.js --unit` 取段）、`settings/` 與 `settings/visual-assets.md`，寫 `outline/storyboard-{NNN}.md`，一章一檔。不寫正文、不寫細綱、不改設定。`agents_version` 47 → 48，助手數 7 → 8，`role-provider.ts` 與 `role-tool.ts` 的白名單同步。
- **格式與投影表**：`story-long-write/references/flow-storyboard.md` 定義模板（章號／卷綱段／本章目標／字數目標；`## 场 N` 四欄；`### 镜 N` 五欄；`## 本章剪接` 兩欄）與十三列投影映射。細綱字段一個不少，`check-outline-contract.js` 的硬契約不放寬。
- **新校驗**：`scripts/check-storyboard-contract.js` 硬擋章號與檔名／`--chapter` 不符、場次與鏡號跳號、視點寫成多人、每鏡五樣缺項、本章剪接缺欄；軟提醒涵蓋單鏡過碎或過長、單鏡場、鏡頭過多、整章「藏住」全為「無」。
- **正文紀律**：`flow-drafting.md` 新增「鏡頭紀律」一節——鏡頭思維可用、鏡頭術語（特寫、推軌、景別、切鏡、機位、畫外）不可寫；正文只吃視點、揭露順序與聲音。
- **細綱可選小節**：`flow-outline.md` 的細綱模板加 `#### 这场怎么看`（每場一行，五欄用 `；` 分隔），有分鏡時投影填寫；不寫不影響細綱契約。
- **遷移友善**：新書新卷預設先排分鏡；既有書沒有 `outline/storyboard-*` 的照原流程直接寫細綱，不強迫補歷史章；作者明確說不用分鏡時在排綱筆記記一句原因。

## Alternatives considered

- **卷級分鏡、只覆蓋重點章**：成本低，但作者要求逐章全覆蓋，且重點章的判斷本身需要先逐章看過一遍，省不了多少。
- **不落盤、只做中間稿**：沒有跨章可核對的鏡頭節奏，也無法機器校驗；分鏡的價值有一半在「下一章能看到上一章怎麼收」。
- **把導演做成技能而非 Role**：不必動 `agents_version`，但導演要吃整卷脈絡，Role 的獨立 context 比主會話更合適；且排綱本來就是 `story-architect` 這類 Role 的活。
- **讓導演連細綱一起寫**：角色會同時持有兩份互相投影的文件，漂移風險更高。改成角色只寫分鏡、主會話按映射表投影，責任單一。

## Risks

- **規劃成本上升**：每章多一份文件與一道工序，日更三章時排綱階段明顯變重。緩解是分鏡模板只要求五欄短句，不寫描寫。
- **投影走樣**：細綱由主會話手動投影，映射表再細也可能漏。目前只靠 `check-outline-contract.js` 驗細綱自身契約，**沒有腳本核對「細綱是否真的來自這份分鏡」**；要補就得比對場次數與事件關鍵詞，屬下一步。
- **版本號連動**：`agents_version` 47 → 48 散在八份 SKILL.md、sentinel 與 DSH 覆寫；既有專案會收到「助手是舊版」提示，需重跑 `/story-setup` 才拿到 `story-director`。
- **鏡頭術語外洩**：只靠 `flow-drafting.md` 一條文字紀律，沒有機器攔截。要不要把「特寫、推軌、景別」放進 deslop 詞表，本次未做。
- **第九份 `layout.js` 副本**：`storyboard` 是新的編號類 spec kind，八份副本同步改；漏一份就解析不一致。

## Verification

- `pnpm test:storyboard` 9 項全過：合格分鏡通過並由 layout 解析、缺頂部欄位、章號與檔名／`--chapter` 不符、字數非數字、場次跳號與多人視點、每鏡缺欄、本章剪接缺欄、軟提醒與 `--strict`、檔案讀不到。
- `npx tsx scripts/check-oh-story-index.ts`：0.13.0、17 skills、8 roles、`agents_version` 48。
- `pnpm verify` 退出 0（含 role-provider／role-tool 的 8 助手斷言）。

來源：本次提交。
