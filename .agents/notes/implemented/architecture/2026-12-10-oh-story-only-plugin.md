# Agent Note: 插件只保留 oh-story 知識集

Status: Implemented

## Problem

`@oh-story/dsh` 同時打包 oh-story、drama、novel-to-game、video-recap 四套知識資產與四個工作台，維護面、測試面與 UI 面積都被攤薄；製作人要把 focus 收到 oh-story 單一創作工作台。

## Decision

插件只打包 `packages/knowledge/oh-story`。drama、novel-to-game、video-recap 三套知識資產與其同步／校驗工具鏈移除；`assets:check` 只跑 oh-story 索引，`demo` 只跑 story。同一輪也移除 client／server 的其他工作台程式碼、路由、工具、測試與文件，只保留通用工作台外殼與 oh-story 路徑。

## Alternatives considered

- 只停止打包、保留 UI 與程式碼：改動小，但留下沒有技能的空工作台。
- 一次同時刪知識資產與 UI：範圍最大，難以在單一提交驗證。

## Consequences

- `pnpm test:unit` 由 380 項降為 161 項，少掉的是已移除工作台的測試；oh-story 的 describe 全部保留。
- `plugin.css` 由 136 KB 降到 42 KB；原生煙霧測試由 3,233 行降到約 1,290 行。
- README、ARCHITECTURE、VALIDATION、CHANGELOG 與 package 描述已同步為 oh-story-only。
- `docs/images/` 的舊工作台截圖、`AGENTS.md` 與 `CONTRIBUTING.md` 的四工作台說明尚未清理。

## Verification

- `pnpm assets:check`、`pnpm build`、`pnpm test:unit`、`pnpm verify` 通過。
- `pnpm test:dsh` 在 DSH `0.2.2-rc.5` 通過（單一 oh-story 工作台、17 Skills、local fixture provider）。
