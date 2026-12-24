# Agent Note: JSON 只是提示：硬層與軟層

Status: Implemented

## Problem

目前 schema 常被當成 writer 必須遵守的契約。但 AI writer 有時根本不照 JSON 寫，這是常態而不是 bug；把 schema 的完整度當成故事品質，會製造沒人吃的欄位與假的 gate。另一方面，工具、下一個 agent 與人確實需要可驗的身分與帳，不能全部放鬆。

## Proposal

把每個欄位先問一句：程式碼會不會拿它分支、對帳或判重？

- 硬層：會。身分（x-tag、Ref、Slug）、信封（kind、schema_version）、跨檔引用、digest、追蹤狀態。這一層保留 required、封閉 enum、pattern、`additionalProperties: false`。它跟 writer 吃不吃無關，是工具的事。
- 軟層：不會。戲劇欄位、規範措辭、親密場景描述、給寫手的回看提示。這一層選填、詞彙開放，值是例子而不是封閉清單，缺了不報錯。AI 模型與寫手讀它，機器不拿它判對錯。
- 不可以 schema 的完整度假裝故事品質：形狀壞了是一種錯，故事偏了是另一種，驗證器要分開講。

HTML5 的類比只用一半：tag 是語意容器，attribute 是只有那個容器才懂的欄位，global attribute 對應 core 的共用片段（XTagId、Ref、Notes、Period、Dramatic）。但 HTML5 的寬容來自瀏覽器的錯誤恢復；這裡的讀者是 LLM，沒有可重現的恢復行為，所以硬層仍要精確。也不要造萬用 `core.Scene` 當 div，容器要有語意名。

判準：`Norm.scope` 要分流世界與派閥，是硬層；`Norm.maturity` 要被介面過濾，是硬層；`Norm.cost` 的措辭是軟層。

## Alternatives considered

- 全部嚴格（現狀偏此）：可驗，但逼 writer 填無關提示，且把不服從的常態當失敗。
- 全部開放：提示變自由，但失去跨檔引用與帳的可驗性。
- 只靠散文說明、不建 schema：無法給工具穩定的鍵。

## Risks

- 分類靠判斷，可能把機器其實需要的欄位誤降成提示。緩解：每次降級先寫清單與理由，並用既有測試守住硬層。
- 軟層放太開會讓同一個概念長出多個寫法；以正名與共用片段限制，而不是靠封閉 enum。
- 讀者可能誤以為「只是提示」等於「可以亂寫」；文件要同時說清楚硬層在哪。

## Verification

- 先產出 required 欄位分類清單（見 `2026-12-19-required-field-classification.md`）。
- 每批調整都要有 schema 測試與 `ael check --strict --depth` 綠燈，並保留紅綠證據。

## Landing

判準「程式碼會不會拿它分支、對帳或判重」已生效：`implemented/architecture/2026-12-19-paragraph-span-and-chapter-cut.md`、`2026-12-19-chapter-card-migration.md` 引用本判準；`e507e319` 把 `premise.adult_profile.consent_model` 由封閉 enum 放寬為開放字串（無程式讀它，屬 writer 提示層，43 tests 全綠）；`.ael/system.k` 的 `decision.domain_representative_names_and_profile_ownership` 明定「Enum 只在驗證器或寫作流程會分支時封閉」，並新增 `decision.json_is_a_hint_hard_and_soft_layers` 承接本原則。

上方 Verification 的兩份清單移交獨立 pending 車道：`proposed/architecture/2026-12-19-required-field-classification.md`（現行 shared schema 283 個 required 實例）與 `proposed/architecture/2026-12-19-closed-field-relaxation.md`（52 個 enum 定義與 `additionalProperties: false`），不構成本原則的阻塞。

來源：`e507e319`、`implemented/architecture/2026-12-19-paragraph-span-and-chapter-cut.md`、`implemented/architecture/2026-12-19-chapter-card-migration.md`。
