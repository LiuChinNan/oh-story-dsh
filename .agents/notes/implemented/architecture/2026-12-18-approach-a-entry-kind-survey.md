# Agent Note: approach A 的 entry kind 盤點

Status: implemented

## Problem

Approach A（external id 是 x-tag、檔名是 x-tag、主帳 key 用 slug）要套用到所有 entry kind。文件上常被點名的 `record`、`secrets`、`knowledge`、`open-thread` 是否真的存在 entry 檔，需要以樹上的檔案回答，而不是以 schema 清單回答。

## Decision

demo fixture 的 `tracking/` 子目錄實測為：`personal`、`records`、`timeline`、`foreshadow`、`characters`、`world`、`factions`。

- 已遷移並以測試看守：`faction`、`world`、`characters`、`promise`（`foreshadow/`）、`timeline`（`timeline/`）。
- `personal`：檔名已是 16-hex `character_id`，`character_slug` 是可讀 handle；`personal-entry-identity.test.mjs` 釘住這條規則。
- `records`：整棵 fixture 只有 `ch-001.triggers.json`，其 `kind` 是 `trigger-log`，不是 `tracking-record`。沒有任何以章號為 id 的 record entry 檔。
- `secrets`、`knowledge`、`open-thread`：沒有 entry 目錄。`tracking-secret` 只出現在 `classify-change.mjs` 的變更分類表。

因此，對 repo 能證明的 entry kind，approach A 已覆蓋完畢。2026-12-18 製作人批准：`tracking-record` 的 external id 保留章號（`ch-001.json`、`id: "1"`），因為它是穩定、可讀、全域唯一的座標。這是 approach A 的單一已批准例外；不鑄造 `chapters` x-tag。身份 ledger 的 `tracking-record#$.id` 條目記錄了這個批准。

## Alternatives considered

- 現在就為章節鑄造 x-tag：需要 `mintXTag("chapters.id", String(number))`、改 commit 路徑、ledger key、所有以章號查詢的程式與測試。目前沒有 `chapters.id` 的鑄造點，也沒有 entry 檔可驗證。
- 雙欄位（`id` x-tag、`chapter` 章號）：可以保留可讀座標，但會多一個要同步的地址，且沒有 fixture 可驅動。
- 把 `trigger-log` 當成 record 遷移：拒絕。它是不同的 kind 與 envelope。

## Risks

- 真實書若有 `tracking-record` entry，現在的決策只涵蓋 repo fixture，不能宣稱已遷移那些書。
- `trigger-log` 的檔名 `ch-001.triggers.json` 也是章號格式；若日後要 x-tag，會與 record 同一個決策。
- 若之後引入 chapter x-tag，本章的記錄、trigger log 與所有章號查詢都要一起遷移，不能只改一半。

## Verification

```
pnpm test:scripts
# 1248 pass, 0 fail
pnpm lint
# exit 0
ael check --strict --depth
# 0 errors, 0 warnings
```

來源：2026-12-18 的 approach A 遷移討論；`57f0c0a`、`ee899ee`、`ef60e84`、`aad6444`。
