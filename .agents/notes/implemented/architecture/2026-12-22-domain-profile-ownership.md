# Agent Note: 四領域屬性 profile 與元素歸屬

Status: Implemented

## Problem

命名清單把四個領域（narration、戲劇、R-18／AV、CK3／詭計）當成四組新欄位，但實際 schema 已經各有元素：`narrative.Beat`／`Beat.RevealMove`、`core.Dramatic`、`Intimacy.Consent`／`Intimacy.Layers`、`Faction.Title`／`Relation.Kind`／`Knowledge.Belief`。再加欄位會讓同一個事實有兩個 owner，而且 `secret`、`stance`、`role`、`turn` 都已是同名不同義。沒有歸屬準則時，每一批新欄位都要重開一次討論。

## Proposal

元素維持具名且封閉，屬性分層組合，不做 `{tag, attrs}` 萬用袋。

- 全域屬性（core）：`id`、`ref`、`period`、`known_by`、`source`（extracted／authored／derived）、`note`。
- 領域 profile：`Narration`、`Dramatic`、`Intimate`、`Political`，各自是封閉屬性集，掛在需要它的元素上。
- 一個屬性名只有一個概念。`Relation.Intimacy` 已是既有範例：關係邊持有 R-18 profile，而不是另開一個 R-18 關係元素。

歸屬裁定：

- `secret` 由 `Knowledge` 擁有；`Dramatic.secret` 改為指向 Fact 的 reference。
- `turn`、`reveal`、`climax` 由 `Beat` 擁有；收斂成一個 `beat_kind`。
- 政治 `stance` 由 `Faction.StanceValue` 擁有；voice 的說話態度改 `attitude`。
- 角色敘事 `cast_role` 與派閥 `Faction.Role` 不得同名。
- `格差` 是 `rank_tier` 的差值，計算而不儲存。
- `clan_id`、`rank_id`、`school_status` 不進 identity：`FactionRoleEntry` 與 `StudentEntry` 已經擁有。

Enum 只在驗證器或寫作流程會分支時封閉；作者可擴充的詞彙用 slug 加 catalog。

## Alternatives considered

- 領域各自成節再於邊界映射：`secret`、`beat`、`stance` 會各存兩份，映射表隨領域數平方成長。
- 全部塞進 identity／voice：`tenor`、`deixis` 依對象而變，單值會失真；`clan_id` 等則與 dynamic trait 衝突。
- 一次改完 122 組同名欄位：會動到持久化契約、腳本、測試與各 skill 副本，且多數只是情境差異；`docs/reference/schema-name-collisions.md` 已逐組分類（keep 87、unify 18、rename 11、split 6）。

## Risks

- 改名會破壞已存的書稿；每一批要有讀取端正規化與遷移別名。
- profile 組合過多會讓單一元素的可填欄位膨胀；required 只放真的要有的。
- enum 與 catalog 的分界若鬆動，驗證器會開始接受自由字串。

## Verification

- `pnpm audit:naming` 的每組都在 `docs/reference/schema-name-collisions.md` 有裁定。
- 每批改名：相關 schema 測試、`pnpm assets:check:shared` 與 `ael check --strict --depth` 綠燈。

來源：`pnpm audit:naming`（2026-12-22）；`.agents/notes/implemented/architecture/2026-12-13-setting-field-naming.md`；`.agents/notes/implemented/architecture/2026-12-22-remaining-schema-name-collisions.md`；`packages/knowledge/oh-story/shared/references/data/` 的 character、social、intimacy、knowledge、narrative schema。
