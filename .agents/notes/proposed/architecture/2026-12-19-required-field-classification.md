# Agent Note: required 欄位分類（pending 稽核）

Status: Proposed

## Problem

schema 裡的 `required` 沒有分類。有些是機器真的需要的帳，有些只是給 writer 的提示卻被強制填寫，還有些是純裝飾。沒有清單就無法判斷哪些該留、哪些該降成選填、哪些該刪。

## Proposal

先做唯讀稽核，不改任何 schema。

方法：走訪所有 `$defs` 與 kind 文件的 `required` 陣列，逐一標三類。

- machine-ledger：工具會分支、對帳或判重（身分、信封、跨檔引用、digest、追蹤）。保留 required。
- writer-hint：AI writer 讀了有幫助，但缺了不影響機器（戲劇欄位、措辭、描述）。改成選填。
- decoration：不讀也不驗的欄位。刪除。

產出格式：一行一欄位，寫 `schema $defs.名稱 欄位 分類 理由`，最後給三類計數（口徑：required 欄位實例數）。

決策規則沿用 `2026-12-19-json-as-hint-layers.md`：程式會不會拿它分支？會就是帳，不會就是提示。

## Alternatives considered

- 直接改 schema 再靠測試抓錯：少了清單，無法討論分類，也難以分批回滾。
- 全部保留 required：等於承認現狀，但沒處理「逼 writer 填提示」的問題。

## Risks

- 分類可能出錯，把機器需要的欄位誤降級；必須先有清單供製作人確認，再分批改。
- 某些欄位同時是帳與提示（例如 `id`），以較嚴格的一類為準。
- 稽核若一次改太多，會與其他進行中的 schema 工作衝突；分批並以測試守住。

## Verification

- 稽核完成時：清單檔存在，三類計數標明口徑，且沒有未分類的 required 欄位。
- 每批修改：相關 schema 測試通過，`ael check --strict --depth` 綠燈，並在提交說明引用該批清單片段。
