# Agent Note: 封閉欄位放寬稽核（pending）

Status: Proposed

## Problem

許多欄位用封閉 `enum`、`const` 或 `additionalProperties: false` 鎖住，但其中有些只是敘事提示，程式並不分支；鎖住只會逼 writer 用我們的詞，或讓合法內容被驗證器擋下。反過來，真正被程式判讀的欄位又不能不鎖。

已見的真實不一致：同意模型在 `premise.consent_model` 是封閉 enum（negotiated／dubious／nonconsent_fiction），在 `ChapterCard.AdultConsent.model` 卻是自由字串並註明「值是例子，不是封閉清單」。同一個概念，一邊當機器值、一邊當提示。

## Proposal

沿用 `2026-12-19-json-as-hint-layers.md` 的判準：程式碼會不會拿它分支、對帳或判重？

先做唯讀盤點，不改 schema。掃描所有 domain module 與 kind 文件的 `enum`、`const`、`additionalProperties: false`，逐一標：

- machine-branch：有程式、驗證器或分流邏輯讀它（例如 `kind`、`schema_version`、`op`、`proposal_status`、`run_status`、`state_action`、`scope`、`maturity`、`Knowledge.BeliefState`、`trigger-record.where`、`beat-map.Intent.kind`）。保留封閉。
- narrative-hint：只給 AI writer 或人讀（例如 `premise.consent_model`、`prose-style.tense`／`person`、部分 `faction.form`／`law`、`character.stage`、世界法律狀態）。改成開放字串或「值為例子」的描述。
- display-only：只出現在介面或報告，不影響判斷。可放寬，但要在文件說明。

盤點口徑：enum 出現次數（含各 skill 副本）目前是 104；同一個定義會在 shared 與 story-proposal 各出現一次，所以「唯一欄位數」會小於 104，清單必須以 schema id 去重後標示。

產出格式：一行一欄位，寫 `schema 路徑 欄位 分類 理由（有沒有程式讀它）`，最後給三類計數。

## Alternatives considered

- 全部維持封閉：一致但僵硬，且與「JSON 只是提示」的立場矛盾。
- 全部開放：失去機器需要的判讀與對帳。
- 只修已知的 `consent_model` 不一致：範圍太小，其他欄位仍無分類。

## Risks

- 放寬到程式其實會讀的欄位會讓分支失效；緩解是每個放寬都要指出「沒有程式讀它」的證據（grep 與測試）。
- 開放後同一個概念可能長出多種寫法；以正名與共用片段處理，而不是重新加 enum。
- 副本造成重複計數，容易被誤讀；清單以 schema id 去重。

## Verification

- 稽核完成時：清單存在、三類計數標明口徑、沒有未分類的封閉欄位。
- 每批放寬：相關 schema 測試與 `ael check --strict --depth` 綠燈，並在提交說明引用清單片段。
- 先處理 `consent_model` 這一組，因為它已是可證實的不一致。
