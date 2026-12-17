# Agent Note: 以 MD5 取代 SHA-256

Status: Implemented

## Problem

系統目前用 SHA-256 當唯一的內容摘要：checkpoint manifest 的條目 digest、提案 item 的 `before_sha256`／`after_sha256`、逐章字數紀錄的 `body_sha256`，以及快照與 adopt journal 的比對。SHA-256 的十六進位字串是 64 字元，檔案與提案裡到處都是長字串；作者要求只保留一種演算法，改成 MD5（32 字元）。

## Decision

把所有內容摘要改成 MD5，並把欄位名改成 `md5`（或 `before_md5`／`after_md5`）：

- `tracking/_tracking-state.json` 的 `manifest[].sha256` → `md5`。
- `proposal.schema.json` 的 `before_sha256`／`after_sha256` → `before_md5`／`after_md5`。
- 逐章字數紀錄的 `body_sha256` → `body_md5`。
- adopt journal 與任何以摘要判斷「已完成」的步驟。
- 文件與測試中的 `sha256` 字樣一併移除。

因為 repo 不留向後相容，舊書必須跑一次遷移：重新計算每個條目檔的 MD5 並改寫 checkpoint，提案帳本也要重算。舊的 SHA-256 值不能自動對應，必須重讀原檔。

## Alternatives considered

- 維持 SHA-256：不需要遷移，安全性不變。
- 只用截短的 SHA-256 當顯示 id，完整性仍用完整 SHA-256：字串變短，但驗證不被削弱。
- 用 MD5 當顯示用短 id，SHA-256 留在 manifest 與提案比對：同時滿足短字串與可驗證性。
- BLAKE3 或其他現代雜湊：更快，但仍要換演算法與遷移。

## Consequences

- MD5 的碰撞已被實際製造，不能用來做竄改偵測。manifest 的整個信任模型建立在「內容改了，digest 一定不同」之上；換成 MD5 後，這個保證消失。刻意构造的條目可以與舊 digest 相同，讓未提交或被改寫的狀態通過。
- 提案的 `before_sha256` 是用來阻止覆蓋別人已改過的檔案；MD5 讓衝突偵測變弱。
- 字數漂移偵測（`body_sha256`）同理。
- 既有書、提案、快照快取都帶 SHA-256，全部需要一次性遷移；遷移期間若有人同時寫入，會產生兩套 digest 的混合狀態。
- 若目的是縮短字串，換成 MD5 是把「可驗證性」換掉，而不是把「長度」最佳化，代價與收益不對等。

建議：若只是嫌字串長，保留 SHA-256 作驗證，另加一個短的顯示用 id（截短雜湊或既有 x-tag）。若確定要全域換成 MD5，請明確接受上述信任模型的降級，並把遷移與測試一起排。

來源：`packages/knowledge/oh-story/shared/scripts/tracking_commit.js`、`packages/knowledge/oh-story/skills/story-proposal/references/data/proposal.schema.json`、`packages/knowledge/oh-story/skills/story-proposal/references/data/tracking-state.schema.json`、`scripts/tests/tracking-manifest.test.mjs`、`scripts/tests/proposal.test.mjs`。

## Verification

2026-12-17 落地：manifest、提案、字數紀錄、adopt journal 與 author-memory digest 全部改成 MD5，欄位同名為 `md5`、`before_md5`、`after_md5`、`body_md5`，沒有別名；`story-long-analyze` 的 chapter／source／range digest 也一併切換；`AGENTS.md` 已寫入契約。既有 fixture 以一次性腳本重算 digest，執行期不保留 SHA-256 讀取。

- `pnpm test:scripts`：1061 pass、0 fail。
- `grep -rn "sha256\|SHA-256" packages/knowledge/oh-story/skills scripts/demo-fixtures scripts/tests`：無命中。
- `ael check --depth`：0 errors、0 warnings（verifier baseline 已由 `ael lock` 更新）。
