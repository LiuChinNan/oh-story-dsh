# Agent Note: 取消 Oh Story 的上游同步，改成本倉第一方維護

Status: Implemented

## Problem

前一則筆記（[把短劇視覺設定技能移植成長篇小說的 story-assets](../feature/2026-12-08-story-assets-port.md)）把 `story-assets` 放進 vendored 副本，靠 `ohStoryLocalSkills` 守衛擋同步誤刪，代價是留下一句「根治要等上游收下」。這個前提本身是錯的：`oh-story-claudecode` 是製作人自己的分叉，本倉才是唯一維護點。於是整套同步機制都變成摩擦——每次改一份 reference 就要重算 251 個雜湊、每次同步都要 fetch 另一個 repo 並對 commit、`assets:check` 會因為「上游還沒收」而紅。

## Decision

Oh Story 不再是上游固定副本，改成第一方維護。

- 刪除 `scripts/sync-oh-story-assets.ts` 與 `scripts/check-upstream-parity.ts`；`scripts/knowledge-assets.ts` 只留 `ohStoryRoot` 與 `ohStoryPlatformGlue`（打包排除清單），不再有 `upstreamRoot`、`buildManifest`、`synchronizeAssets`、`ohStoryLocalSkills`。
- `packages/knowledge/oh-story/manifest.json` 改為登記表：`schemaVersion: 3`、`source: "first-party"`、`bundleVersion`、`agentsVersion`、`skills`、`roles`，不含逐檔哈希。`pnpm assets:index:story` 從磁碟重寫，`scripts/check-oh-story-index.ts` 核對登記與目錄、`skills/story/VERSION`、`agents_version`，並確認打包排除項（登入/CDP 掃榜腳本、`story-setup` 宿主部署檔）沒有回流。
- `assets:sync` 只剩 drama、game、video 三套；`scripts/upstream-updates.mjs` 的監看清單移除 oh-story。
- 文件同步：`AGENTS.md` 的「固定上游資產」改為「知識資產」並分開陳述；`CONTRIBUTING.md` 的「上游知識資產」改為「知識資產」；`docs/ARCHITECTURE.md` 的 upstream assets 段與 provider 描述改寫；`README.md`／`README_EN.md` 拿掉指向外部 release 的連結。

## Alternatives considered

- **保留哈希 manifest，但驗證時不比對**：檔案會靜默過期，一份「看起來在鎖、其實沒鎖」的清單比沒有更誤導。
- **整份刪掉 manifest**：打包煙霧測試要求 `package/lib/oh-story/manifest.json` 存在，且失去「新增技能目錄卻忘了登記」這個守門——那正是目錄數寫死 14 那次踩到的坑。
- **保留同步但改成可選**：留著就會有人跑，跑一次就把本地改動洗掉，風險大於便利。

## Risks

- **失去逐檔完整性**：改壞 reference 不會被雜湊擋下，只剩 lint、測試與人工審閱。取捨是「改得動」優先於「鎖得死」。
- **日後若要抽回獨立上游**：同步腳本要重建，registry 的 `skills`／`roles` 清單可作重建對照，但哈希基線已不存在。
- **`scripts/demo-fixtures/sources.json` 仍記 `zenstory-ai/oh-story-claudecode` 的來源 commit**：那是示範樣本的出處紀錄，不是同步依賴，刻意不改，避免偽造樣本來源。

## Verification

- `pnpm assets:check`：`check-oh-story-index` 通過（0.13.0、15 skills、7 roles、`agents_version` 47），另三套 parity 不變。
- `pnpm test:upstream-updates` 3 項通過（監看清單剩三套）；`pnpm test:assets` 12 項通過。
- `pnpm verify` 退出 0。

來源：本次提交。
