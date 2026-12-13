# Agent Note: 種族與派閥特質的繼承

Status: Implemented

## Problem

作者要像 DnD 一樣定義種族，種族自帶特質；派閥也該有特質。角色加入時繼承、離開時失去。如果把繼承的特質複製進角色檔，離開後就會留下幽靈特質，也會出現兩份真相。

## Decision

- 種族叫 `species`（不是 spice；spice 是香料）。catalog `species.json`：`{id, name, description?, traits}`，`grants_traits` 必須存在於 `traits.json`。
- 派閥 `Faction` 增加 `grants_traits`；同樣只能引用既有特質。
- 角色 `PersonState.species` 指向種族；派閥關係仍用 `dynamic_traits` 的 `faction-role`。
- 繼承是推導，不是複製：`effectiveTraits(person, catalog)` 依序合併 static traits、species traits、目前 faction-role 的派閥 traits，並保留來源。離開派閥只需移除 `faction-role`，特質自然消失。
- `story-sim.js effective --states <dir>` 顯示每個角色的有效特質與來源；`plan brief` 也會列出繼承行。

## Alternatives considered

- 把繼承的特質寫進 `static_traits`：不採，離開派閥時要記得刪，且無法區分天生與繼承。
- 只放在派閥文件：不採，角色無法一次看到自己現在的完整特質。

## Consequences

- 舊角色若已有複製的特質，不會自動移除；需要人工收斂。
- 有效特質是讀時計算，沒有快取，成本與角色數乘以特質數成正比，對一本書足夠。

## Verification

- `pnpm test:story-sim`：102 項（含繼承來源、離開派閥後失去、同名特質合併來源、未知種族／派閥特質）。
- `pnpm verify` exit 0。
