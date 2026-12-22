# Agent Note: fixture 工具歸屬與 AEL baseline 更新

Status: Implemented

## Problem

`ael check --strict --depth` 在乾淨的 HEAD 上有 6 個錯誤，與任何新功能無關：

- `scripts/fixture-tools/` 的四個 `.mjs`（`copyback`、`gen-outlines`、`native-commit`、`repair-state`）沒有 component ownership glob，報 `bind/unowned-file`。
- `invariant.review_memory_single_appender` 綁的 `scripts/tests/tracking-propose.test.mjs`、`invariant.tracking_views_script_owned` 綁的 `scripts/tests/tracking-commit-views.test.mjs` 與 `.ael/ael.lock` 的 hash 不一致，報 `drift/verifier-modified`。lock 最後寫在 `283c0104`，那兩個測試檔分別在 `8d48100b`、`c317a704` 之後才改過。

## Decision

1. `scripts/fixture-tools/**` 歸給既有的 `knowledge_tooling` component，不新增 component，也不加 `[ael] ignore`。
2. 跑 `ael lock` 更新 baseline，delta 只有兩條 verifier hash，沒有 signature 或 label 變動。
3. 依架構者身分用 `ael check --yes` 接受 `.ael/` 變更。

## Alternatives considered

- 歸給 `product_harness`：`ael reconcile` 顯示該 component 9 → 13 檔，cohesion 0.57，fan-out 2，instability 1。fixture 工具是作者端的書稿操作，不是 DSH build／整合，放進去會拉低內聚。
- 新開一個 component：只為 4 個檔案增加邊界，沒有 owner 差異可觀察，不划算。
- 加 `[ael] ignore`：這些是本專案原始碼，不是 vendored 或 generated，AGENTS 明說 ignore 不收這種檔案。

## Consequences

- `knowledge_tooling` 17 → 21 檔，cohesion 1，fan-out 0，instability 0，沒有 cycle；unowned 從 4 變 0。
- `.ael/ael.lock` 與現行 verifier 內容一致，之後的 `ael check` 不再因過期 hash 誤報。
- `.ael/` 相對 HEAD 是唯讀的，所以未提交時每次 check 都要帶 `--yes`；要讓接受持久化，仍需一次架構者 commit（`git -c ael.architect=true commit`）。

## Verification

- `ael reconcile`：216 owned，0 unowned，0 multi-owned。
- `ael check --yes --strict --depth`：82 entities，0 active changes，0 errors，0 warnings，exit 0。
- `ael lock` delta：`scripts/tests/tracking-propose.test.mjs`、`scripts/tests/tracking-commit-views.test.mjs` 兩個 verifier hash updated。
