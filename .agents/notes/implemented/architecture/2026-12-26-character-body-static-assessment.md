# Agent Note: 角色靜態體表檢查表與 guide value enum

Status: Implemented

## Problem

`Character.Body` 原本把摘要文字、量測、外觀字串、`bust_cup` 與兩個成人細節容器混在同一層；`breast_detail` 與 `vulva_detail` 又把左右不對稱的器官壓成單值，並把會陰、肛門放進外陰部。另一方面，L009 禁止 guide path 宣告 `enum`，使 `japan_cup` 這類可枚舉的 guide value 無法用 schema 表達受控詞彙。`Character.Body.voice` 也與 `Character.Voice` 的說話方式欄位重疊。

## Decision

- 移除 L009 的 `enum` 禁令。`HARD_KEYWORDS` 只留下 `const`、`pattern`、`minLength`、`minItems`、`minimum`、`maximum`；guide value 可以宣告受控 enum。同步更新 `scripts/tests/oh-story-schemas.test.mjs`、`docs/DATA-CONTRACT.md`、`.ael/system.k` 的兩條決策陳述與測試。
- `Character.Body` 改成靜態體表檢查表：保留 `summary`、`height_cm`、`weight_kg`、`marks`、`bust_cm`、`waist_cm`、`hip_cm`；`skin` 拆成 `skin_tone`、`skin_texture`；`hair`、`facial_hair`、`body_hair` 與 `eyes`、`face`、`build` 改為結構化物件；刪除 `voice`、`bust_cup`、`breast_detail`、`vulva_detail`、`Character.VulvaDetail`。`bust_cm`、`waist_cm`、`hip_cm` 是所有角色都可填的三圍，不再受年齡生成器限制。
- 共用子型別：`Character.Hair`（`hair`、`facial_hair`、`body_hair`、`pelvic_region.pubic_hair` 共用）、`Character.Pigment`（六處黏膜／皮膚顏色共用）、`Character.Symmetry`（臉、大小陰唇、肛門共用）、`Character.SizeGrade`（乳頭直徑、肛門大小共用）。
- `Character.Breasts` 取代 `breast_detail`：`Left`／`right` 各自使用 `Character.BreastDetail`；`Character.Body.breasts.japan_cup` 值域為 `AA` 到 `J`；單側 `volume` 取代 `size`，另有 `shape`、`projection`、`ptosis`、`nipple`（`Character.NippleDetail`）、`areola`（`Character.AreolaDetail`）。`scales.json` 的 target 改為 `body.breasts.japan_cup`，scale id 改為 `japan-cup`。
- `Character.PelvicRegion` 取代 `vulva_detail`：含 `pubic_hair`（共用 `Character.Hair`）、`labia_majora`（`Character.LabiaMajora`）、`labia_minora`（`Character.LabiaMinora`）、`clitoris`（`Character.ClitorisDetail`）、`perineum`（單一自由文字）、`anus`（`Character.AnusDetail`）；不設 `left`／`right`。
- 所有新增 `$defs` 登記到 `scripts/schema-modules.json` 的 character ownership、`persona-map.md` 的 casting 部門、`field-glossary.json` 的完整鍵路徑，並由 `guide-word-atlas.mjs` 推導 domain／persona／realism；`Character.Hair`、`Eyes`、`Face`、`Build` 與成人細節 `$defs` 的 realism 固定為 `physical_continuity`。

## Alternatives considered

- 保留 `breast_detail`、`vulva_detail` 舊鍵並補左右欄位：會留下雙層真相與錯誤的 `vulva` 容器，因此否決。
- 把 `breast_detail` 改成 array + `side` enum：可表達左右但允許重複側別與缺側，也讓 guide word 變成列表，因此否決。
- 只給 `japan_cup` 例外、維持其他 guide path 禁用 enum：與 2026-12-26 製作人「可枚舉的 guide value 都應 enum」相反，因此否決。
- 把 `bust_cm` 一起搬進 `breasts`：三圍是所有角色的身體量測，不是成人乳房細節，因此留在 `Character.Body`。
- 保留 `Body.voice`：與 `Character.Voice` 重複，因此刪除，語域只歸 `Character.Voice`。

## Consequences

- `Character.Body` 仍是 `additionalProperties: true` 的開放形狀；新鍵必須有 glossary、schema 測試與 ownership 映射，否則只是被 validator 接受的未知鍵。
- `field-glossary.json` 的 `japan_cup`／胸部與骨盆細節列為 `r18`；皮膚、毛髮、眼、臉、身形列為 `dramaturgy`；`Character.Pigment`、`Symmetry`、`SizeGrade` 等共用純量 `$defs` 沒有自己的 property 路徑。
- `npc-generator.js` 現在為所有年齡填三圍，並生成新的結構化 body；`person-state.js` 的 `validateBody` 改為接受新物件欄位。
- 兩本 demo fixture 的 `hair`／`eyes` 字串已改為新物件形狀；`scales.json` 的 `bust-cup` target 與 `story-sim.md` 同步改名。

## Verification

- `node --test scripts/tests/character-body-schema.test.mjs scripts/tests/story-sim-model.test.mjs scripts/tests/story-sim-npc.test.mjs scripts/tests/demo-fixture-sub-module-character.test.mjs`：177 pass / 0 fail。
- `node --test --test-concurrency=2 scripts/tests/ scripts/release.test.mjs scripts/upstream-updates.test.mjs`：1755 pass / 0 fail。
- `node scripts/guide-word-atlas.mjs --check`、`node scripts/annotate-oh-story-schemas.mjs --check`、`node scripts/check-oh-story-schemas.mjs packages/knowledge/oh-story`、`pnpm check:modules`、`pnpm docs:check`、`pnpm assets:check:shared` 全數通過。
- `ael lock`：50 entities（35 signatures、29 verifiers），delta no changes；`.ael/system.k` 的決策修訂需以 `git -c ael.architect=true commit` 接受，工作樹尚未提交。

來源：`2026-12-25-static-body-profile-guide-words.md`、`2026-12-25-guide-word-domain-persona-realism.md`、`2026-12-24-full-path-glossary-guide-words.md`，以及 2026-12-26 製作人裁定。
