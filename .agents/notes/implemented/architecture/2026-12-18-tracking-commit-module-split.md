# Agent Note: tracking_commit 的 module 拆分

Status: implemented

## Problem

`packages/knowledge/oh-story/shared/scripts/tracking_commit.js` 目前是 3296 行、119 個 function/class、18 個 export 的單檔。一個檔案同時承担六種關注點：

- 常數與詞表（`FORESHADOW_STATUSES`、`FORESHADOW_IMPORTANCE`、`REVIEW_STATUSES`、`CONTEXT_HEADINGS`）。
- 狀態載入與 entry 檔疊加（`loadState`、`overlayEntryFiles`）。
- delta／transaction 的合併與套用的核心寫帳邏輯（`applyTransaction`）。
- 視圖渲染（`planViews`、`renderViews`、`renderSnapshotDocument`、`syncViews`）。
- manifest 與 checkpoint（`entryManifest`、`ledgerPayload`）。
- CLI 進入點（`main`）與工具掛勾（`_hooks`）。

三個 skill 共用同一份腳本：`story-import`、`story-long-write`、`story-review`（見 `shared/manifest.json` 的 `scripts/tracking_commit.js` 條目）。任何一处改動都要在三個 skill 的副本同步，檔案越大、关注点越多，同步與 review 的成本越高；要在渲染段修一個顯示問題，得先在同一檔裡捲動越過寫帳與 CLI 的程式碼。

## Proposal

按關注點切成四個模組，用一次一個切片、每切片都跑既有 tracking 測試的方式推進。順序如下：

1. `tracking-commit-utils.js`：常數（`FORESHADOW_STATUSES`、`FORESHADOW_IMPORTANCE`、`REVIEW_STATUSES`、`CONTEXT_HEADINGS`）、`TrackingError`，以及不碰檔案系統、不碰全域狀態的純資料輔助函式。這一層沒有 I/O，先搬最安全的邊界。
2. `tracking-state.js`：`loadState`、entry 檔疊加（`overlayEntryFiles`）、主帳本（ledger）與 manifest（`entryManifest`、`ledgerPayload`）。這一層負責「讀到正確的狀態」。
3. `tracking-views.js`：`planViews`、`renderViews`、`renderSnapshotDocument`、`syncViews`。這一層只消费狀態、產出檔案，不改變狀態。
4. 剩下的留在 `tracking_commit.js`：`applyTransaction`、`checkProject`、`draftTransaction` 與 CLI（`main`、`_hooks`）。也就是只剩「一次交易的寫入順序」與命令列。

硬性收束條件：每一個切片完成後，`tracking_commit.js` 的匯出面必須原樣重新匯出（`module.exports` 的成员清单不变），既有的 tracking 測試套件全部通過。測試只透過 `tracking_commit.js` 的公開面呼叫，不直接 require 新檔，所以consumer（三個 skill 與測試）不需要跟著改。

## Alternatives considered

- 只按檔案大小切（例如前 1000 行、中間 1000 行）：被否決。切出來的邊界剛好跨在狀態載入與渲染之間，函式要互相引用，反而必須加一堆跨檔跳板，等於把耦合從一檔變成三檔。
- 先搬 CLI（`main`）：被否決。CLI 同時呼叫 `applyTransaction`、`checkProject`、`syncViews`，是最宽的表面；先搬它要在每層都留臨時出口，等於先做最大的一次重構，風險最高且沒有先縮小核心。
- 維持單檔：被否決。它現在是三個 skill 的共同依賴，任何渲染類的小修改都要動到同一個 3296 行檔案，三份副本同步的風險與 review 成本會一直累積；常數與純輔助函式也沒有理由和 I/O 寫在同一檔。

## Risks

- 副本一致性：`tracking_commit.js` 在 `story-import`、`story-long-write`、`story-review` 三個 skill 各有一份副本，必須維持 byte-identical。新增三個檔後變成九份，任何一份漏同步就會出現「這個 skill 行為不一樣」。退出條件：照 `shared/manifest.json` 逐檔登記新模組，同步與校驗由 manifest 驱动的機制覆蓋，不留手工步驟。
- 半搬的匯出：某個 export 只在原檔留一個再匯出殼、但實際實已被移走或改名時，consumer 會拿到 `undefined` 並在執行期才爆。收束條件是把 `module.exports` 成员清单当作契約，每切片逐條核對，且測試必須經過 `tracking_commit.js` 的公開面。
- 純輔助的邊界是判斷：哪些 function 算「不碰檔案系統、不碰全域狀態」需要人工判定。搬錯方向（純函式反向 require 了 I/O 層）會讓 utils 層被污染，下一切片就搬不动了。處理方式：每切片開始前先確認该模組不 import 上层的檔案，發現反向依賴就放回上一輪未搬的清單，不硬搬。

2026-12-18 完成：utils、io、model、state、views、transaction 六個模組已抽出，`tracking_commit.js` 只留初始化與 CLI composition root。

CLI 決策：`parseCliArgs` 與 `main` 不搬進 `cli.js`。它們的工作是解析參數、組裝模組與輸出，這個知識只屬於入口；再拆一層只會得到一個 pass-through。若某個命令開始有自己的狀態機或規則，再把那個命令抽成 use-case 模組，而不是把整個 CLI 搬走。

來源：2026-12-18 的 tracking_commit 拆分討論。
