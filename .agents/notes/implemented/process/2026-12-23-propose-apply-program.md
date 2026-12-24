# Agent Note: story-* 全面走 propose→decide→apply 的分階段計畫

Status: Implemented

## Problem

製作人 2026-12-23 裁定：`story-*` 技能的工作流預設改成 propose→decide→apply。tracking 與章節已改完，但其他技能仍有直接寫入 canonical 產物的路徑，而且每個技能的語意不同：有的是作者選擇（設定、大綱），有的是可重算的機械轉換（標點正規化、索引、遷移）。一次全改會讓沒有判斷空間的條目淹沒帳本。

## Proposal

先做方案 A 的篩選，再視稽核需要走向 B。判準：輸出能從輸入確定重算的（機械）不需要決定；輸出代表作者選擇的才需要提案。

- 已完成：tracking 交易、章節 propose／apply、adopt 兩步（見 `2026-12-23-propose-apply-default.md`、`2026-12-23-adopt-two-step.md`）。
- 第一階段（進行中）：大綱寫入。`outline/sequence-NNN.json` 已是 proposal target（`apply: 'external'`）；`project_layers.js`、`project-storyboard.js` 的 `--write` 必須先有已接受的提案才落盤；`chapter-cuts.json` 新增 target。
- 第二階段：story-bible 的設定寫入（`bible-index.js`、`bible-sections.js --apply`、`build-world.js`）。先判定那些檔案是權威還是派生，是派生就改成重生，不進帳本。已判定為派生／遷移工具，不需要提案。同階段的第一個真正設定寫入者是 story-long-write 的 `reverse-settings.js`：drafts 要成為 Review 候選，apply 只投影已接受與未決候選（reject 是否決），手改 drafts 不能繞過。
- 第三階段：story-import 的大綱摘要與章節匯入。製作人 2026-12-23 裁定：粒度以章為單位，每章一筆交易、可逐章審。正文每章一筆提案（`chapter:{N}`），作者逐章接受或 `accept --all`。tracking 的 baseline 仍是截至第 N 章的一筆（反推得到的是合併後狀態，沒有每章快照），逐章的 tracking 交易從 baseline 之後的續寫開始。
- 並行車道（2026-12-24）：`tracking/personal/` 歸 tracking 所有（方案 A）。story-sim 與 knowledge_migrate 都不再直接寫個人狀態，改走 `personal propose` → `apply`（自動投影）；全 skills 重掃後，除 tracking_commit／tracking-transaction 外無任何直接寫入。把 personal 併進章節交易是之後的階段。
- 第四階段（B）：機械寫入（四個 `normalize-punctuation.js`、migration、scrapers）。只有在稽核要求「每個 canonical 寫入都有記錄」時，才替它們留下自動接受的提案或 journal；否則保持直接寫，但必須可逆並有 diff。
- 標點規則的專案（2026-12-24 裁定）：薄克隆共用核心。抽 `normalize-punctuation-core.js`，`normalize-punctuation.js` 與新 `normalize-punctuation-json.js` 共用；正文候選在形成時正規化，apply 前只做唯讀守門，候選仍是唯一權威。

## Alternatives considered

- 字面全面帳本化（B 一次到位）：拒絕作為第一步。機械條目會淹沒作者要看的候選，而且現有工具會失去可重算的保證。
- 只改文件、不改工具：拒絕。工具仍會繞過提案直接寫。

## Risks

- 跨技能依賴（story-long-write 讀 story-proposal 的帳本）會讓部署閉包變大；shared-consumers 測試要看。
- 每個階段的「權威或派生」判定若不先做，會把派生檔寫成需要審查的真相。
- 既有測試若把 `--write` 當成寫入端，改動會暴露測試缺口；這正是要看的。

## 現況（2026-12-24 收尾）

已走 propose→apply／Review 的 canonical 寫入：tracking 章節交易、adopt、章工作目錄的 propose／apply、personal state（tracking、story-sim 三處、npc、knowledge_migrate）、大綱投影（sequence、chapter-cuts）、卷綱（`volume-plan`）、設定結構改寫（`bible-sections`）、反向設定（`reverse-settings`）、正文候選標點正規化（形成時正規化＋apply 唯讀守門）。

其餘寫入端刻意不進帳本（A 的判準：輸出可從輸入確定重算）：派生索引 `_index.json` 與 chronicle、migration／import 工具的其他區塊、scrapers、prompt／brief 產生器；`candidate.js` 與 `proposal.js` 本身已是各自格式的候選→接受→套用管線。`tracking/personal/` 全 skills 重掃後，除 tracking_commit／tracking-transaction 外無任何直接寫入。

已完成（2026-12-24）：把 personal 併進章節交易（`personal_snapshots`，`bbee71ab`）。製作人裁定維持 A、不啟用第四階段 B：機械寫入（派生索引、格式遷移、標點修復、brief／scraper）直接寫並以 drift 檢查與備份守護，已記入 AEL 決策 `mechanical_writes_exempt_from_proposals`。匯入 tracking 每章一筆已完成（`import_chapter_tracking.js`，逐章 propose→apply 並與 baseline 逐位元組等價）；尚未做的只剩 SQLite 狀態庫方向（提案留在 proposed/，程式已回滾，WIP 在 stash@{0}）。

## Verification

每階段：聚焦測試 + `ael check --strict --depth` + 一份決策筆記；機械寫入另加紅綠證據（沒有提案時拒絕、有提案時落盤且逐位元組相同）。
