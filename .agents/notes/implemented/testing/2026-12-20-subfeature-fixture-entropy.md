# Agent Note: sub-* fixture 群改以小而有界的完整書加熵擴張

Status: implemented

## Problem

`antqueen-sub-*` 三個既有 fixture 各帶一層孤兒切片（只大綱、只追蹤層），
既不是一具能被四項檢查器驗過的书，也無法支撐高熵斷言；只有單章或单层切片
對 tracking 與 knowledge 對账沒有意義。製作人裁定（2026-12-20）：
「you should make all sub-features have fixture and full long context but trimmed to
complete small limited but sound fixture; only one chapter is not long enough for
tracking and makes no sense; try adding fixture with high entropy」，並補充
「the source book is pre-alpha and only tests feature level, so strict trimming is
not required. Add information to raise entropy... at least one multi-chapter arc」。

## Decision

五個 `antqueen-sub-*`（arc-trim、checkpoint-load、knowledge-demo、knowledge-typed、
adult-template）共用同一具小型完整書底册：

- 保留範圍第 9–13 章（來源底账參與者最多、緊接底账末尾的五章）；正文逐字，
  大綱兩檔只留該五章的列。
- `tracking/` 取第 13 章整份底账：主帳要求第 1 到結尾章每章都有 delta
  （實測刪 1–8 章後 `check --strict` 以 `chapter delta 1 is missing` 失敗），
  這是最小健全超集；N008/X003 warning 清單正好等於被裁掉的章號。
- 設定層與 Review 帳本從遷移副本 `蟻后的前夜` 逐字複製；該副本的設定層
  （六角色、兩派系、兩世界觀、兩帳本）是由第 13 章追蹤條目推導的正本，
  與本決定同批落盤。
- 為熵新增一條連貫的多章弧與三本體：角色霧崎千夏、派系放送部、世界觀
  都市伝説、事件 E023@9→E024@11→E025@13（E025 revealed）、伏筆 F018（已埋）
  /F019（已回收）；所有 id 由 `mintXTag` 配發；派生視圖與 F018 的 status
  正規化交給 `sync-views --apply`；chronicle 交給 `settings-compile compile`。
- knowledge-typed 只從保留範圍事件衍生 19 fact／37 邊；adult-template 只加
  書籍級 premise（唯一 adult_only gate）、五張成年角色卡的 sexual 段落與
  校園場域的 legality/norms。
- README 一律分「裁入／工具衍生／為熵新增」三類，新增資料不宣稱是裁入；
  計數斷言集中在 `scripts/tests/helpers/sub-book.mjs`（7 角色、19 事件、
  14 伏筆、1 revealed、1 paid、manifest 40），退回單章必然斷言失敗。
- 主帳移除 `trigger_position`：`book_lint` J001 不接受該根鍵，遷移副本一併移除。
- 同一底册的用法從「五個子特性」延伸到「十一個 schema 模組」：每個未覆蓋的模組各有一具
  `antqueen-sub-module-<module>` 與其 `scripts/tests/demo-fixture-sub-module-<module>.test.mjs`，
  斷言綁在该模組自己的片段（`oh-story/module/<module>/v1`；kernel 綁 `oh-story/core/v1` 的
  kernel 片段），不只要求 exit 0。第一批為 kernel、registry、character、social、world、
  rules、simulation、intimacy、review；narrative 與 tracking 由既有 `sub-arc-trim`
  （大綱三層對齐）與 `sub-checkpoint-load`（底账加載與零漂移）充分覆蓋，不再重做。
- review 模組的 fixture（`antqueen-sub-module-review`）不新增檔案層，而是把底册兩本空帳本
  填成真實歷史：原話→`from_raw_input_ids`→候選→`candidate_slug` 認領的接受／附理由的否決，
  外加留待決的候選與 `volume` 欄位；條目一律經 `review.js appendReview` 驗證後落盤，
  測試實跑 `review.js check／decide／project／pool／context／summary`，寫入路徑與反例
  （第二次決定被拒、悬空 `candidate_slug`）只在暫存副本，並斷言拒寫後帳本位元組不變。

## Alternatives considered

- 只把既有切片縮到更小（原方向）：被否決，孤立層無法通過 book_lint／
  settings-compile，單章也撐不起 tracking。
- 把 tracking 條目逐條裁到範圍內的事件：被否決，主帳的 delta 與 manifest 是
  完整性單位，工具沒有回退章號的路徑；保留整層並標明超集代價是唯一健全做法。
- 每檔 fixture 選不同章段：被否決，同一底册讓五組測試共用計數斷言，
  熵擴張只需維護一份。

## Consequences

- 五具 fixture 各自通過 `tracking_commit.js check --strict`、`book_lint --strict`
  （0 error，warning 僅 N008×1、X003×8）、`settings-compile.js check`、
  `review.js check`。
- 遷移副本 `蟻后的前夜` 現在也是四項檢查全綠（含新增設定層）。
- `sources.json` 登記五個 sub-* 條目並更新遷移副本的 trim 說明。
- 熵資料是作者撰寫的連貫資料，不是來源書事實；引用这些 fixture 的報告
  必須注意 E023–E025／F018–F019／霧崎千夏為 fixture 自訂。

來源：本決定與實作在同一提交落盤（fixture-subfeature-trims 分支）。
