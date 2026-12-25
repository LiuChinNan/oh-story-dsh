# Agent Note: religion／faith／rite schema 草圖（CK3 四層借形）

Status: Proposed

## Problem

repo 的資料契約裡完全沒有宗教概念。證據（統計口徑：word-boundary grep
`religion|faith|rite` 加中文詞「宗教／信仰／教義／神明／祭司／教堂／經典」，
不分大小寫）：

- `docs/reference/kinds.md` 共 119 個 kind，無 religion／faith／rite。
- `scripts/schema-modules.json` 十一個 module 無宗教相關 `$defs`。
- 所有 `*.schema.json` 內 grep `"faith"` 零命中；`field-glossary.json`
  內 `virtue|sin|tenet|doctrine` 零命中。
- tracking 子目錄只有 characters、foreshadow、timeline、factions、world、
  personal、records、knowledge；`tracking-transaction.js` 第 220–225 行的
  parts 列舉只有 `character`、`faction`、`world`、`personal`。
- 全 repo 命中只在書內敘事（demo fixture 蟻后教、逐出教門、香油功德）與
  `2026-12-10-story-sim-port.md` 對 CK3 鍵名的概念提及，schema 與契約層零命中。

但書內已有宗教敘事需求：fixture《蟻后視角機制指南.json》用自由文字與
世界 Norm 承載宗教域機制，無法跨檔引用、驗證與投影進 writer dump。

## Proposal

借 CK3 common/religion 的四層形狀，但依本 repo 的取捨簡化：

- 層級：religion_family → religion → faith → rite（CK3 原形）。本 repo
  把 family 層省略（理由見 Alternatives），從 religion 起頭。
- 2026-12-25 製作人裁決：kind 命名採 `tracking-religion`（追蹤 kind 前例
  全是 `tracking-*`），目錄 `tracking/religions/`；settings 側開
  `settings/religions/`（照 faction 前例：靜態定義在 settings、活狀態在
  tracking）；faith 身分用 x-tag（身分先於語意：faith 被 Character 與
  stance 序對跨檔引用，`_slug` 欄位一併改 `_id`；stance map 的鍵改用
  對方 faith 的 x-tag id）。faith 與 rite 是 religion 檔內的 catalog 疊層，
  不各開 kind。逐層 localization 繼承：rite 覆寫 faith，faith 覆寫
  religion，未覆寫處向上取。`$defs` 歸 social module（Faction／Culture
  前例；stance 詞彙與 Relation.Politics 同源）。

Schema 草圖（英文陳述）：

    "Religion.Faith": catalog entry inside the religion document;
      fields: id (x-tag, entity identity: faith is referenced across
      documents by Character.Faith and by stance pairs, so identity
      outranks semantics), name (Text, display name), stance (scalar map
      keyed by the other faith's x-tag id, value from Faith.StanceValue;
      absent pairs inherit the religion-level default_stance; per-pair
      entries override, the CK3 hostility_level_override shape).
    "Faith.StanceValue": closed enum ["unaware","astray","hostile","evil"].
      "unaware" is a novel-side addition; CK3 has no such tier.
      The stance vocabulary lives under the Relation.Politics.stance
      concept (the politics profile of a relation): a faith-to-faith
      relation is still a relation, and stance is the domain's
      representative noun for a long-term attitude toward the other side.
    "Religion.Rite": catalog entry; id (Slug), name (Text), officiates
      (prose), notes (prose). Localization slots inherited from faith.
    "Religion.Tenet": catalog entry; id (Slug), one prose projection per
      entry supplied to the writer (guide word discipline: value is a
      prose instruction, not a rule tree). Trigger and effect stay
      separated: conditions borrow the rules module grammar
      (Condition.* / Effects), validator-side only; slugs never enter
      the writer dump, they are compiled into prose at dump assembly.
    "Religion.Diction": the CK3 religion localization slots
      (HighGod, Creator, HouseOfWorship, ReligiousText, Priest, Devotee,
      DivineRealm, AfterLife) as prose guide-word fields of the religion
      document; source prose fields are not split, structured projection
      sits beside them; sample_line few-shot anchors outrank abstract
      rules.
    "Character.Faith": a new profile on Character (same container
      pattern as Character.Sexual): faith_id (x-tag reference) plus
      virtue and sin entries, each entry carrying weight (integer 20-40)
      and scale (number 1-2), the CK3 religion-traits shape. The
      effective weight (weight x scale) is derived at dump assembly and
      never stored; the writer receives named gradings and prose
      projections.

- 2026-12-25 製作人裁決：神社本山、浄土真宗、真言宗、曹洞宗四個既有
  日本宗教以《蟻后的前夜》repo 的概念檔為底稿，copy 回本 repo 作共用
  背景設定，落點＝`skills/story-long-write/references/data/story-sim/
  religions.json`（story-sim 內建 catalog：skill reference 與 preinit
  story data 同一檔——既有 layering 機制把它當內建預設層，書端
  `.story/story-sim/` 自由疊改；不另建 init 注入機制）。蟻后教是
  書內專屬概念，留在書 repo 不 copy。

- 消費者分離：validator 驗人與工具；writer 收的是 dump 組裝時編譯後的
  散文投影（diction 段、tenet 散文、stance 命名分級）。schema 的消費者
  是 AI writer（整包 json key:value 直接進 prompt），照 DATA-CONTRACT
  第三節之一的既有模型，不雙寫。
- 命名照四層決策程序：faith／rite／tenet 是詞彙，id 用 slug（循
  Character.Identity.culture 的前例）；宗教檔本身是實體，id 用 x-tag、
  檔名與顯示用 slug；不引入 sim／game／modifier 引擎詞。

## Alternatives considered

- 候選一（religion 歸入既有 world component）：不新增任何 component
  邊界。宗教 schema 檔本來就落在 `story_skills` 的 `skills/**` 與
  `shared_craft_scripts` 的 `shared/**` 既有 ownership 內；`tracking/religions/`
  是書內資料，不是 source，AEL 邊界無新檔可歸屬。
- 候選二（獨立 religion component）：在 `.ael/system.k` 新增 component
  與 owns glob。提案階段 religion 專屬檔案尚未存在，reconcile 會回報
  absence，且新 glob 與 `story_skills` 的 `skills/**` 交疊。
- 兩案 ael reconcile 實測數字（divergence／absence／cycle／cross-boundary
  co-change／instability）：

      候選一：divergence=0、absence=0、cycle=無、cross_boundary=3（既有，
      與宗教無關）、instability=既有表不變、check_exit=0
      候選二：divergence=0、absence=0、cycle=無、cross_boundary=3（同上）、
      instability=既有表不變、check_exit=3（2 個 ERROR：`model/readonly-spec`——
      `.ael/` 對 HEAD 唯讀，手改 system.k 即違規；且新 component 的
      owns glob 在現有檔案樹零命中，owned 來源為 0）

  （2026-12-25 實測。判決：候選一勝——候選二在現行 guardrails 下
  `ael check --strict --depth` exit 3，需 architect 接受才可放行
  （`ael check --yes`／`git -c ael.architect=true commit`），而它
  換來的卻是一個 owns 零檔案的空邊界；候選一 0 divergence／0 absence、
  check exit 0，零新增成本。）
- family 層省略的理由：絕大多數書只有一個宗教 family；單成員層沒有
  writer 會消費，卻要驗證與繼承兩次。層次可以後加（religion 加一個
  family_slug 標籤即可），先設四層再拆反而難改。
- 為何 stance 放 Relation.politics 而非獨立 hostility 欄：
  hostility 是 CK3 的引擎詞（hostility_level_override），命名四層程序
  第 4 條禁止引擎詞進共用名稱；stance 已是 politics 域的代表詞
  （schema-name-collisions.md 裁定 stance＝政治立場 enum 概念，且
  2026-12-23 後只有同一父物件同名異義才算衝突——faith catalog 條目與
  Relation.Edge.politics 是不同父物件，不算同父衝突）；值域隨 subject
  變化的前例是追蹤 address 文件的 `sections.status`（欄位名相同，
  enum 由 kind 決定）。
- 否決的替代：faith／rite 各開 kind（三個新 kind 加三個 tracking 子目錄，
  writer dump 與驗證面積三倍，疊層繼承要跨檔解析）；把宗教塞進現有
  world Norm 自由文字（現狀，無法跨檔引用與驗證，問題原樣）。

## Risks

- 本提案未綁任何 verifier：新 invariant（faith stance map 的鍵必須指向
  同檔 faith、weight 20–40、scale 1–2 的界線）在實作期補 red-green
  證據，先故意破壞受保護行為確認測試會紅，再恢復。
- 實作面積：`tracking-transaction.js` 的 parts 列舉與
  `joinFragments`／`requireProjectableFragments`、`layout-shape.js` 的
  tracking 目錄、`tracking_commit.js` 的 checkpoint manifest、book-lint、
  `tracking_query.js`、`scripts/schema-modules.json`、
  `field-glossary.json` 完整路徑條目、`kinds.md`（由
  `build-kind-inventory.mjs` 重生，實作期同步）、
  `schema-contexts.md`（module 歸屬或 context 成員有變才同步）、
  `repo-map.md` 資料流節（實作期同步）。提案階段所有文件零改動。
- relation 圖與 stance map 有兩份表示的風險：stance map 是正本，
  Relation.Edge 端不重複儲存（與 attitude／stance 分離同一條
  derived-not-stored 紀律），投影只在 dump 組裝時發生。

## Decisions（2026-12-25 製作人裁決，留檔備查）

1. kind 命名：`tracking-religion`（目錄 `tracking/religions/`，照
   tracking-* 前例）。
2. settings 側：開 `settings/religions/`（靜態 diction／tenet 詞表；
   faction 前例：靜態在 settings、活狀態在 tracking）。
3. `$defs` module 歸屬：social（Faction／Culture 前例、stance 詞彙與
   Relation.Politics 同源；`schema-contexts.md` 的 context 成員在
   實作期同步）。
4. faith 身分：x-tag（`_slug` 欄位全部改 `_id`；stance map 鍵用
   對方 faith 的 x-tag id；Character.Faith 用 `faith_id` 引用）。
5. 四宗教 copy 回本 repo：神社本山、浄土真宗、真言宗、曹洞宗以
   《蟻后的前夜》repo 概念檔為底稿，落點＝`skills/story-long-write/
   references/data/story-sim/religions.json`——skill reference 與
   preinit story data 是同一檔：story-sim 的既有 layering 機制把
   `references/data/story-sim/` 當內建預設層、書端 `.story/story-sim/`
   疊改其上，不另建 init 注入機制；不參照宗教條目的書零負擔。
   蟻后教是書內專屬概念，留在書 repo 不 copy。

## Verification

- 零命中證據：見 ## Problem 的 grep 口徑與逐項結果（2026-12-25 執行）。
- ael 兩案對比（2026-12-25 實測）：system.k／ael.lock 先 cp 備份；
  `ael scan`／`ael map`／`ael reconcile`（兩案）／`ael diff --base HEAD`
  （兩案）／`ael check --strict --depth`（每案與終檢）照劇本執行，
  實測數字已回填 ## Alternatives；敗者（候選二）以 cp 備份回復，
  終檢 `ael check --strict --depth` exit 0、0 errors／0 warnings、
  coverage 100%、`ael diff --base HEAD` 無 semantic AEL changes；
  未跑 `ael lock`；採納時需 `ael lock` 並逐條解釋 delta。
- 修改前證據：`node scripts/joern-key-evidence.mjs`（含 `--literals`）在
  本環境執行失敗（`ERR_INVALID_ARG_TYPE`，Joern CPG／LIT dump 不在）；
  既有已 commit 的掃描證據 `scripts/joern-key-evidence.json`（94431c28）
  與 `scripts/md-key-aliases.json` 照用，本次 schema 提案不觸碰
  json key 命名既有證據面。

來源：2026-12-25 設計對話（CK3 common/religion 實測結構）；
本 repo 現況證據見 ## Problem 與 ## Verification。
