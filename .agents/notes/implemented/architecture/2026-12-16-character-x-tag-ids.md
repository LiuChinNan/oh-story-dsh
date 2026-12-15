# Agent Note: 角色文件 id 一律 x-tag

Status: Implemented

## Problem

`Character.Profile.id` 是泛用字串，角色文件、個人狀態與引用端因此無法確定它是不是 x-tag。同一份文件可能有 slug id、中文 id 或 x-tag id。

## Decision

- `Character.Profile.id` 是 `XTagId`。可讀 handle 放在 `identity.slug`；沒有 slug 時用檔名。
- mint 的 key path 一律是 `characters.id`：`mintXTag("characters.id", slug)`。
- 顯示名取自 `identity.name`，其次檔名。x-tag 不當檔名、不當顯示名。
- `story-bible` 與 `story-proposal` 寫入角色文件時用同一條規則。
- `identity.slug` 受 Slug 模式限制；中文 target id 不寫入，可讀代稱留給檔名。

## Alternatives considered

- 讓 `id` 保留 slug：無法區分實體身分與可讀代稱。
- 另開 `identity.handle` 欄位：同一概念多一個欄位。

## Consequences

- 角色檔的 `id` 不再是可讀字串；閱讀要用 `identity.slug` 或 `identity.name`。
- `story-proposal` 現在也是 `x-tag.js` 的 consumer。
- 既有 fixture 與測試的 id 都改成 x-tag。

## Verification

```bash
pnpm test:story-sim
pnpm test:bible
pnpm test:proposal
pnpm verify
```
