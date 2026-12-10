# Agent Note: 插件只保留 oh-story 知識集

Status: Implemented

## Problem

`@oh-story/dsh` 同時打包 oh-story、drama、novel-to-game、video-recap 四套知識資產與四個工作台，維護面、測試面與 UI 面積都被攤薄；製作人要把 focus 收到 oh-story 單一創作工作台。

## Decision

插件只打包 `packages/knowledge/oh-story`。drama、novel-to-game、video-recap 三套知識資產與其同步／校驗工具鏈移除；`assets:check` 只跑 oh-story 索引，`demo` 只跑 story。client／server 的其他工作台程式碼另段移除，不與本段混用。

## Alternatives considered

- 只停止打包、保留 UI 與程式碼：改動小，但留下沒有技能的空工作台。
- 一次同時刪知識資產與 UI：範圍最大，難以在單一提交驗證。

## Consequences

- `pnpm test:unit` 由 380 項降為 350 項，少掉的是已移除工作台的測試；oh-story 的 describe 全部保留。
- `pnpm test:dsh` 的原生煙霧測試仍期待三個已移除的知識目錄，下一段要一起修。
- README、CHANGELOG、docs 與插件 package 描述仍提到舊工作台，待文件段更新。

## Verification

- `pnpm assets:check`、`pnpm build`、`pnpm test:unit` 通過。
