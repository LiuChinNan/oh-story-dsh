#!/usr/bin/env node
/**
 * title-rank.js — 由持有的稱號推導地位，而不是把地位存成角色欄位。
 *
 * 對照 CK3：`highest_held_title_tier` 是 trigger，從持有的 landed title 算出最高
 * tier，腳本只做比較。這裡的 `level` 就是 tier，`scope: "global"` 的稱號才計入
 * 跨派系的社會格差；`scope: "faction"` 只在派系內有效。
 */

"use strict";

/** 一個稱號對社會格差貢獻的位階；只在 global scope 時可比。 */
function titleLevel(title) {
  if (!title || typeof title.level !== "number") return null;
  if (title.scope !== "global") return null;
  return title.level;
}

/** 一組稱號裡的最高可比較位階；沒有稱號或都不可比時為 null。 */
function highestTitleLevel(titles) {
  let best = null;
  for (const title of titles || []) {
    const level = titleLevel(title);
    if (level !== null && (best === null || level > best)) best = level;
  }
  return best;
}

/** 兩人最高位階的差；任一方沒有可比較稱號時為 null，不假裝是 0。 */
function rankGap(a, b) {
  const left = highestTitleLevel(a);
  const right = highestTitleLevel(b);
  if (left === null || right === null) return null;
  return left - right;
}

/** 是否至少達到某個位階；給 trigger 風格的判斷用。 */
function rankAtLeast(titles, level) {
  const best = highestTitleLevel(titles);
  return best !== null && best >= level;
}

module.exports = { titleLevel, highestTitleLevel, rankGap, rankAtLeast };
