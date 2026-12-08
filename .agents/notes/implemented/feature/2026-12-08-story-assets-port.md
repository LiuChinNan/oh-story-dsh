# Agent Note: 把短劇視覺設定技能移植成長篇小說的 story-assets

Status: Implemented

## Problem

`packages/knowledge/oh-story/skills/` 沒有任何一份文件描述「人物長什麼樣、穿什麼、場景怎麼擺、道具什麼形制、聲音什麼質地」。三處最接近的都不夠：`settings/characters/{名}.md` 是人設檔，欄位是身份、動機、關係，沒有骨相、聲線與跨章連戲鎖；`references/r18-male-gaze.md` 的「視覺辨識力」只是寫作手法要求；`story-cover` 產生提示詞時只讀書名與題材，不讀任何角色卡。結果是同一本書的封面、插圖與日後改編，每次都要重猜人物長相。

短劇技能包裡的 `short-drama-assets` 正好解這個問題，但它是為 `剧集/<EP>/视觉设定.md` 寫的：通篇引用場景 ID、`SHOT-...`、`IMG-...`、`MOTION-...`、`creator_markdown_check.py`、`short-drama-review` 與 `short-drama-produce`。這些在 oh-story 一個都不存在，逐字搬進來會留下一批指向不存在對象的規格。

## Decision

新增 `packages/knowledge/oh-story/skills/story-assets/`，只寫 `{書名}/settings/visual-assets.md`（zh-CN `视觉设定.md`、zh-TW `視覺設定.md`），只服務長篇。

- **兩段式移植**：可移植核心逐字保真——時代背景與器物制式、順場出場盤點與建檔邊界、固定本體／階段狀態／單章動作三層切分、字跡五選一、聲線分層與參考音控制邊界、`LOCK-...` 連戲鎖語法、`AST`／`CON` 規則表與等級。宿主耦合的下游半段改寫成 oh-story 實有的出口：封面與插圖提示詞歸 `story-cover`，分鏡／圖片提示詞／視頻提示詞／配音歸短劇工作區，本技能只交底稿。
- **詞彙替換（窮舉，便於審計）**：`剧集/<EP>/视觉设定.md` → `settings/visual-assets.md`；`剧本.md` → 正文與 `outline/chapter-{NNN}.md` 的「#### 分場」；`EP001-SC004` → `CH{三位章號}-S{場次}`；`本集状态` → `本章状态`；`本集` → `本章`；`跨集` → `跨卷`；`全集` → `全書`；`单镜` → `单章`；`当镜` → `当章`；`跨场` → `跨章`；`跨镜` → `跨章`；`全剧` → `全書`；`同剧` → `同书`；`分镜` → 正文與插圖環節；`图片提示词` → 封面與插圖提示詞；`视频提示词` → 移交改編包；`脚本`（指下游校驗程式）→ `审稿`；`short-drama-review` → `story-review`；`short-drama-produce` → 後續有聲書或改編環節；`creator_markdown_check.py` → 本技能不附腳本，校驗交 `story-review`。
- **落地位置**：本次改動只在 vendored 副本（`packages/knowledge/oh-story`）落地，上游 checkout 未動。基準是 manifest 記錄的 `0.13.0`（`848d48f`），不升級。
- **接線**：`story/SKILL.md` 路由表加一列；`story-long-write/SKILL.md` 流程銜接加一行（**不進「寫前必讀」強制清單**，寫正文不該被視覺設定綁住）；`artifact-layout.md`（含 `story-setup` 的 `agent-references` 鏡像）書目錄樹與設定檔對照表各加一列；五份 `layout.js` 的 `SPEC_FILES` 加 `visualAssets`；`skill-provider.ts` 加 DSH 覆寫與路由句；`skill-provider.test.ts` 目錄數 14 → 15。
- **硬校驗**：`scripts/check-assets.js`（Node.js 18+、零依賴、CommonJS，附 `layout.js` 第六份副本）硬攔頂部 `制作形态`／`时代背景`、條目標題格式、必填 `外观特征`、`角色声线` 空值與 `无`、`提示词名称` 拼寫、`连戏锁` 語法與編號唯一性與生效範圍，以及 `CH{三位章号}-S{场次}` 是否真在細綱「#### 分场」裡存在；軟提醒涵蓋聲線缺項、狀態未寫章號、鎖定詞帶句號。`--json` 出機器可讀報告，`--strict` 把軟提醒當失敗，退出碼 0／1／2 與其他 check 腳本一致。測試在 `scripts/tests/story-assets-check.test.mjs`（12 項），由 `pnpm test:assets` 執行並納入 `pnpm verify`。
- **同步守衛**：`scripts/knowledge-assets.ts` 新增 `ohStoryLocalSkills`，`synchronizeAssets()` 在「本地有、上游沒有」時於 `rm` 之前拒絕執行。`check-upstream-parity` 的寫死 14 改為對照 manifest，不一致時列出差異路徑。

## Alternatives considered

- **上游優先（在相鄰 checkout 建 commit 再 sync）**：紀律上最乾淨，但那個 checkout 是 fork，且 vendored 版本已跑在它前面（本地 HEAD 落後到 `v0.12.1`），要先 fetch 再 checkout `848d48f` 才不會降級；這會在本任務外多開一條跨 repo 提交鏈。製作人選擇直接在 vendored 落地，代價由同步守衛吸收。
- **做成外掛側獨立技能**：不動 vendored，但 `story-long-write` 讀不到它，也失去與 `settings/` 契約同源的好處。
- **`settings/assets/` 分檔目錄**：查閱更乾淨，但要同時新增一棵目錄樹到 `layout.js`、`artifact-layout.md` 與 `creative-paths.ts`，改動面是單檔的三倍。
- **併進既有 `characters/*.md` 與 `world/*.md`**：不新增檔案，但連戲鎖與道具條目沒有地方放，且會把「人設」與「外觀」兩種事實混進同一份檔案。

## Risks

- **可追溯性缺口**：`manifest.json` 的 `upstream` 區塊仍記 `848d48f`，但其中五個檔案來自本地。讀 manifest 的人無法分辨哪些檔案不是上游內容。緩解：`ohStoryLocalSkills` 常數、`docs/ARCHITECTURE.md` 明文、本筆記；根治要等上游收下 `story-assets` 後改回「上游優先」。
- **同步仍會覆蓋既有檔案的本地修改**：守衛只擋「整份技能被刪」，擋不了「上游版本覆蓋本地改過的 SKILL.md」。本次同時改到的 `story/SKILL.md`、`story-long-write/SKILL.md` 與 `artifact-layout.md` 屬於此類，下次 sync 會連同上游新版一起覆蓋，接線要重做。
- **腳本只管結構，不管語意**：`check-assets.js` 驗格式、必填、編號唯一性與場景存在性，驗不了「外觀特徵寫得夠不夠具體」「聲線配得對不對」「這個人到底有沒有發聲台詞」。`角色声线` 缺項只作軟提醒，因為判斷誰該填需要讀正文對話，硬判會誤殺純動作角色。
- **第六份 `layout.js` 副本**：`story-assets/scripts/layout.js` 與 `story-long-write` 那份逐字相同，是既有五份副本的第六份。改目錄契約時六份要一起改，漏一份就解析不一致。
- **短篇不支援**：短篇只有 `manuscript.md`、`settings.md`、`sections.md`，沒有 `settings/` 目錄。作者若對短篇要求視覺設定，本技能直接說明不適用，不做薄版替代。

## Verification

- 移植保真：四份 references 與原文逐行比對，128 條長行中 65 條逐字保留、63 條改寫，改寫行全部落在上列已登記替換詞（含 `跨场`／`跨镜`／`当镜`／`全剧`／`跨多场` 這一族），無未登記的改寫。
- `node --check` 五份 `layout.js` 全過；`SPEC_FILES.visualAssets` 於五份副本一致，`settings/visual-assets.md`／`视觉设定.md`／`視覺設定.md` 三語對照可取。
- 同步守衛實測：以缺 `story-assets` 的假上游執行 `scripts/sync-oh-story-assets.ts`，在 `rm` 之前拋出 `Refusing to sync: skills/story-assets …`，vendored 目錄與新技能四個 reference 檔均未受損。
- `npx tsx scripts/check-upstream-parity.ts` 只報工作區既有的十個差異檔（`roles/*` 五份與 `flow-*.md` 五份，皆為本次任務之外的未提交改動）；本次新增與修改的十五個檔案全部對得上 manifest。
- `pnpm lint`、`pnpm typecheck`、`pnpm build`、`pnpm test:layout`（7 項）、`pnpm test:release`（15 項）、`pnpm test:upstream-updates`（3 項）、`pnpm dsh:boundary`（105 個非外掛檔）全過；`pnpm test:unit` 41 檔 380 項全過，含目錄數 14 → 15 的斷言。
- `pnpm test:assets` 12 項全過：合格文件通過並核對場次、缺頂部欄位／錯標題／缺外觀／聲線為 `无`／提示詞名稱過短／連戲鎖重複與造型範圍錯／章不存在／場次超出／無 `--project` 時跳過場次／軟提醒與 `--strict`／檔案讀不到。
- `pnpm assets:check` 全綠：十個既有差異檔依製作人裁定一併納入 manifest 重算。

來源：`bed3675` feat(story-assets): 從短劇 short-drama-assets 移植長篇視覺設定技能。
