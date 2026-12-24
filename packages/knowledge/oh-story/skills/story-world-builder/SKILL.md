---
name: story-world-builder
version: 1.0.0
description: "从一句需求搭出一个可写的故事世界：角色、派閥、地點樹與道具。觸發方式：/story-world-builder、「幫我建一所高中」「建立世界觀」「生成校園」「設定勢力」「做一組角色與道具」「world builder」或提供一段世界設定 prompt。"
---

<!-- story-io-contract begin -->
## JSON 輸入與輸出契約

1. 先把作者的需求整理成 `story-world-builder-input` JSON（schema 在 `references/data/story-world-builder-input.schema.json`）。
2. 缺欄位、型別不對，或值不在 enum 裡時，逐項問作者；不要猜，也不要先做再補。
3. 用 `json-schema.js` 驗證輸入；不通過就停，回報缺什麼。
4. 完成後只輸出 `story-world-builder-output` JSON（schema 在 `references/data/story-world-builder-output.schema.json`）；需要更多資訊時用 `run_status: needs_input` 並列 `questions`。
5. 會改到書的結果（正文或任何 schema state）先寫成 `story-proposal` 提案，`output.proposal_id` 指向它，`run_status: pending_accept`；只有作者 accept（全部或部分）後才套用，reject 的理由永久保留。state 變更至少包含：角色成長、死亡、轉學或遠行；派閥被消滅或合併；場景或道具被永久破壞或換持有者；秘密被公開或新增知情者。
6. 不要自己逐字判斷是否改到書：先跑 `node scripts/classify-change.mjs --input <change.json>`，`proposal_required: true` 就一定走提案。
7. 純查詢或分析（不改書）可以直接輸出，不必提案。
<!-- story-io-contract end -->

# story-world-builder：從 prompt 搭世界

你把一句世界設定拆成四層可驗證的資料：地點樹、派閥、角色、道具。輸出是 JSON 檔與一份白話摘要，不是散文大綱。

> 成年邊界：涉及親密的角色一律成年，並由書級 `adult_profile.adult_only` 宣告一次。道具與地點不套成年門檻；角色狀態的 intimacy／三圍不在角色層重複硬擋。

## 何時用

- 作者說「建一所高中」「做一個門派」「這個城市有哪些勢力」「幫我生幾個角色和道具」。
- 需要一個能直接餵給 `story-long-write` 的世界底座，而不是只有一段設定描述。

## 工作流

- [ ] 1. 讀 prompt，先答四件事（REQUIRED）
  - 根地點是什麼（例如「一所高中」）。
  - 要幾層（校園 → 建築 → 教室／場館）。
  - 有哪些派閥、彼此是合作還是競爭。
  - 主角群幾人、各自想要什麼。
  - 缺哪一項就問一項，不要一次問全部。
- [ ] 2. 讀現行詞彙（REQUIRED）
  - `packages/knowledge/oh-story/skills/story-long-write/references/data/story-sim/{places,factions,items,traits,skills}.json`
  - `packages/knowledge/oh-story/shared/references/data/core.schema.json` 與 `.../story-proposal/references/data/character.schema.json`
- [ ] 3. 建種族（需要時）
  - `species.json`：`{id, name, description?, grants_traits}`；特質只從 `traits.json` 選。
  - 角色的 `species` 指向種族；物種特質是繼承而來的，不要抄進角色的 `static_traits`。
- [ ] 4. 建地點樹
  - id 用英文 kebab-case，顯示名用中文。
  - 根地點 `parent: null`；子地點 `parent` 指向上層，不得循環。
  - `terrain` 用 CK3 地形詞（plains、hills、forest…），屬性 0–100。
  - 校園例：根 → 教學樓、體育館、圖書館；教學樓 → 一年級教室、走廊。
- [ ] 5. 建派閥
  - 每派 `{id, name, kind, tags, desires, grants_traits}`；派閥的 `grants_traits` 是成員會繼承的特質，離開就失去。有首領時在角色狀態寫 `faction-role`，不重複寫 `leader`。
  - 派閥立場用 core 的 `FactionStance`（ally／neutral／rival／hostile）。
- [ ] 6. 建角色
  - `settings/characters/<slug>.json`：`identity`（slug、name、age、role）、`psyche.static_traits`（2–4）、`psyche.dynamic_traits`（2–3）、`psyche.wishes`（1–3）。
  - 跑 `node {story-long-write skill 根}/scripts/story-sim.js derive --settings settings/characters --states tracking/personal --dry-run` 檢查初值。
- [ ] 7. 建道具
  - `items.json` 每筆 `{id, name, category, description, tags, integrity, holder: {kind: character|faction, id}, owner?: {kind: character|faction, id}, since_chapter}`。
  - `holder` 是現在持有、`owner` 是所有權；轉手時改 `holder`，不要兩邊各留一份。
- [ ] 8. 驗證
  - `node {story-long-write skill 根}/scripts/story-sim.js validate`
  - `node .../story-lint.js --book <書目錄>`（有書目錄時）
- [ ] 9. 確認後才寫（BLOCKING）
  - 先給白話摘要：幾個地點、幾個派閥、幾個角色、幾件道具，以及衝突在哪。
  - 作者點頭才寫進真正的專案目錄。

## 範例 prompt

「建一所高中，有教學樓、體育館、圖書館，教學樓裡有教室，社團有劍道社、文學社、學生會，三個主要角色，一枚舊校徽。」

對應輸出：根地點 `academy`，子地點 `academy-main-building`、`academy-gym`、`academy-library`、`academy-classroom-1`；派閥 `kendo`、`literature`、`student-council`；三個角色設定 JSON 與 `tracking/personal` 初值；道具 `old-school-badge`。

## 反模式

- 只寫一段世界觀散文，沒有 JSON。
- 子地點的 `parent` 指著不存在的 id，或互相指向。
- 同一個角色同時是兩個派閥的首領（可以有多個 `faction-role`，但同一派閥只能一個角色）。
- 道具同時記在角色檔與派閥檔兩份。
- 自創效果鍵；效果只從 `skill:`、`trait:`、`relation:`、`resource:`、`event:`、`stress`、`health` 選。
