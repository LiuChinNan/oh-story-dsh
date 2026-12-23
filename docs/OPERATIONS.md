# Operations

本檔收錄不屬於開發治理、但操作本 repo 時需要的外部路徑與每 session 授權。Git 硬門檻仍留在 `AGENTS.md` 的共用紀律；本檔不重複那些規則。

## Vendor projects

以下路徑都在本 repo 之外：有的是工作區相鄰的獨立 repo，有的是掛在掛載卷上的遊戲資料，都不進本 repo 的版本控管。每條都寫明它是什麼、打開來是要做什麼，讓後來沒在對話裡的 session 也能判斷該不該去讀它。本清單已於 2026-12-23 逐條以 `ls` 核對存在與否；若某條在這台機器上不存在，會照樣保留該條，改用白話標明「此機器上不存在」與它原本的用途，不刪除條目，也不自行新建一個不存在的路徑。

- 上游 repo：`../github.ai.novel.dsh.oh-story-dsh`（本專案上游 `https://github.com/zenstory-ai/oh-story-dsh.git` 的本地對應 checkout，用來比對上游的變更與版本線）
- Story Skills 的上游 repo：`../github.ai.novel.skill.oh-story-claudecode`（`packages/knowledge/oh-story/` 所收錄 Story Skills 的上游來源，比對 skill 內容與版本時讀它）
- 提案概念 repo：`../github.ai.novel.novel-studio/`（提案階段的原始概念與原型，只作參考來源，不作為依賴）
- CK3 Mod 的特質／關係／頭銜／知識（traits／relations／titles／knowledges）基礎資料：`/Volumes/GameISO_2/SteamGame/CK3/Mod/game/`（掛載在掛載卷上的 CK3 遊戲資料，設計本專案的特質、關係、頭銜與知識詞彙時查它；隨掛載卷插拔而變，用到時要先確認還掛著）
- 大部頭、仍是草稿的小說範例（純 md）：`../github.work.novel.antqueen_2029/`（實際的長篇草稿書，用來對照正文結構、追蹤條目與詞彙用法）

## Per-session authorization

本節記錄製作人在每次 session 都給予的常設授權與要求：原本每種動作都要逐次詢問，現在這些條件是常設的，不用再逐次徵求同意。以下把製作人的原話展開成可以照表操課的規則；原話保留在最前面作為依據，不壓縮成口號，因為規則的理由與界線跟規則本身一樣重要。

原始授權（製作人原話，逐字保留）：

> "you can start one and only one @fixer with `strata-win/local` model, not `strata/local` anymore to help you implement. and watch it to continue dispatch jobs after it previous job done. don't make it stop. And then you inline to implement the other task parallaly to speed up. And you should adding related new unit tests. and integrate 'ael' skill into before modify and after testing as from ./AGENTS.md for each turn modify/refactor. you run 'git -c ael.architect=true commit' always, auto, dont stop. one full subtask + unit tests + `ael check` then auto commit, dont stop"

一、fixer 的人數與模型：一個，而且只是一個。orchestrator 可以啟動一個 `@fixer` 來實作，同一時刻不得出現第二個 fixer，目的是讓寫入範圍互不相交，避免兩個 fixer 覆寫同一個檔案（AGENTS.md「平行工單的寫入範圍必須互不相交」）。使用的模型是 `strata-win/local`；`strata/local` 已明確退役，不得再用，在找不到 `strata-win/local` 時也不退回 `strata/local`，而是停下來向製作人回報。派工前照 AGENTS.md 的規定先用 models 工具查證 providerID／modelID。

二、不得讓 fixer 空下來。fixer 完成前一個 job 之後，要立即續派下一個 job，不讓它停在 idle。理由：一個 subtask 加它的單元測試與 `ael check` 就是本 repo 的最小完整單位，fixer 空等一個 turn，就白花一個 turn 的產能。

三、orchestrator 同時 inline 實作其餘 lane。fixer 一次只做一件事，等它回報的期間 orchestrator 不空等，自己把剩下、且寫入範圍與 fixer 不相交的任務並行做掉，用來把整體時間壓下來。前提是範圍互不相交：同一檔案的編輯一律串行（AGENTS.md 共用紀律）。

四、每一 turn 的改動都要附上相關的新單元測試。有測試才算一個完整 subtask：沒有測試保護的改動無法自我證明，也留不下 red 證據（AGENTS.md 對 verifier 的標準是「沒有失敗證據的測試不算 verifier」；同理，新行為也該有一個會紅的測試）。測試寫在 `scripts/tests/` 或所改套件既有的測試位置，不另外發明測試框架。

五、修改前先讀 ael、測試之後再跑 `ael check`，每一個 modify／refactor 的 turn 都要這樣做；這是 `./AGENTS.md`「AEL 架構規格」章節對每個 turn 的要求，不是只在收尾時做一次：
- 動手之前先讀 `.ael/` 裡與本次範圍相關的規格（`ael doc`、`ael contract <file>`、`ael diff --base <base>`），確認這條改動會碰到哪些 invariant、anchor 與 interface。理由：邊界是假設，不是美感；不查就改，就會把不該跨的邊界跨過去。
- 測試跑完之後跑 `ael check --strict --depth`，確認 0 divergence、0 absence、沒有 cycle。少了這一步，規格與程式碼會各說一套，後來的 session 讀到的就是錯的。

六、文字品質：寫進 repo 的文件不得把製作人在 context 對話裡的意圖壓縮成短口號。要保留成立條件、排除事項與理由，用展開但不含糊的句子寫；理由是讀這些文件的 session 不在該次的對話裡，只有條件與理由都落在文件上，它才可能照原文執行而不猜。上一輪的教訓是：過度精簡的低熵文字讓後來的 AI session 一路誤讀，等於沒有更新。遇到自己的濃縮寫法與製作人原話衝突時，以原話為準，原話逐字保留，說明另寫。

七、commit 規則：一律使用 `git -c ael.architect=true commit`，自動進行，不再逐次詢問。一個完整的 subtask 加它的單元測試加它的 `ael check` 結果就是一個 commit；湊齊就直接提交，不再拆成半成品的 commit，也不把多個不相干的 subtask 合併成一個 commit。理由：本 repo 以 git 歷史作為操作日誌（AGENTS.md 2026-12-06 裁定：檔內變更日誌節已廢除），湊齊一個完整子任務再提交，diff 才可讀、可回滾，`.ael/` 規格與程式碼也會落在同一個 commit 上保持一致。這條授權豁免的只是「每次 commit 前要問」這件事；其餘 Git 硬門檻（不得 push、PR、rebase、reset、clean、force push 等）仍以 `AGENTS.md` 為準，本檔不重述。
