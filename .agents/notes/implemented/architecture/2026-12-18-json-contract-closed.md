# Agent Note: JSON 設定契約收尾完成

Status: Implemented

## Problem

`.agents/notes/proposed/architecture/2026-12-13-json-contract-goal.md` 是一份 Goal Document，Phase 1 到 5 幾乎全數完成，只剩 Phase 3 的 `adult_scene` schema 未勾選。該項直覺上會長成場景層的成人記錄與參與者年齡檢查，但成人邊界已由書級 `premise.adult_profile.adult_only` 宣告，場景層不需要第二個 gate。

## Decision

書內 JSON 設定契約視為收尾。`adult_scene` 不新增 kind，也不在場景層或角色層重設成人 gate；場景的同意、強度、界限、事後照護與警告仍由 `ChapterCard.IntimateRecord` 與 `Sequence.Scene.intimate_plan` 描述。原 goal 文件退役，內容留在 git 歷史。

## Consequences

- 單一權威：成人宣告只在書級 adult profile；AEL invariant `adult_characters_only` 也如此描述。
- 角色層的年齡錯誤（`adult-minor`、`adult-age-mismatch`）不再產生；`adult-contract` 以 tripwire 防止它們回來。
- 事件的 `ageMin` 仍是一般事件條件，不是成人 gate。
- 未滿角色的三圍不由 NPC 生成器產生，這是內容選擇，不是 gate。

## Verification

- `node scripts/check-oh-story-schemas.mjs packages/knowledge/oh-story`：schema lint OK。
- `migration_audit --book scripts/demo-fixtures/story/antqueen-proposal`：missing 0, unstructured 0, unresolved 0, body_unaccounted 0。
- `pnpm verify`：通過，含 `ael check --strict --depth` 0 errors、0 warnings。
- `node --test scripts/tests/adult-contract.test.mjs`：通過。

來源：2026-12-18 製作人裁定；`.agents/notes/rejected/architecture/2026-12-18-adult-scene-ownership.md`。
