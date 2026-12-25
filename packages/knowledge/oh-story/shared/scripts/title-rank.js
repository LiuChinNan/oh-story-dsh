#!/usr/bin/env node
/**
 * title-rank.js — 由持有的稱號推導地位，而不是把地位存成角色欄位。
 *
 * 對照 CK3：`highest_held_title_tier` 是 trigger，從持有的 title x-tag 算出
 * 最高 tier，腳本只做比較。每個 title（職稱／虛構／宗教）都是 settings/titles
 * 的 x-tag 實體，帶全域有序 `tier` 與 `default_register`；不再有派系內嵌的
 * level／scope 平行系統。
 */

"use strict";

/** 一個 x-tag title 對社會格差貢獻的全域位階。 */
function titleLevel(title) {
  if (!title || !Number.isInteger(title.tier) || title.tier < 1) return null;
  return title.tier;
}

/** 一組 title 裡的最高位階；沒有稱號時為 null。 */
function highestTitleLevel(titles) {
  let best = null;
  for (const title of titles || []) {
    const level = titleLevel(title);
    if (level !== null && (best === null || level > best)) best = level;
  }
  return best;
}

/** 兩人最高位階的差；任一方沒有稱號時為 null，不假裝是 0。 */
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
