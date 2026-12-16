# Agent Note: shared 只保留多消費者資產

Status: implemented

## Problem

`packages/knowledge/oh-story/shared/manifest.json` 登記了三個只有一個消費者的資產：`references/data/storyboard.schema.json`（story-long-write）、`scripts/adult.js`（story-bible）、`scripts/grant-condition.js`（story-long-write）。shared 的用途是避免多 skill 重複維護同一份檔案；單消費者資產放在 shared 只是多一层複制與同步成本。

## Decision

shared 收錄規則是消費者數 ≥ 2。單消費者資產以 skill 內的副本為正本：删除 shared 三份檔案與 manifest 三個條目，skill 副本（`skills/story-long-write/references/data/storyboard.schema.json`、`skills/story-bible/scripts/adult.js`、`skills/story-long-write/scripts/grant-condition.js`）不動，即成唯一來源。

## Alternatives considered

- 保留 shared 副本以便未來出現第二個消費者：被否決，規則是不為「以後可能用得上」預留結構，真有第二個消費者時再搬回 shared 即可。
- 只改 manifest 不刪檔案：會造成未登記的孤檔，`assets:check:shared` 的目錄一致性無從保證。

## Consequences

- `shared/manifest.json` 資產由 19 個降為 16 個。
- `docs/reference/kinds.md` 的 `storyboard` 條目由「2 份副本」改為單一路徑。
- `scripts/sync-shared-assets.mjs`、`scripts/knowledge-assets.ts`、`scripts/build-dsh-plugin.ts`、`package.json`、`.gitignore` 由平行工單同步處理，本筆記不涵蓋其改動。

来源：本次工作區變更（未 commit，由製作人控制 commit 時機）。

## Verification

- `pnpm assets:check:shared`：通過。
- `pnpm test:scripts`：通過。
- `pnpm lint`：通過。
