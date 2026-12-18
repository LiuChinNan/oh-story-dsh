# Agent Note: adult 門檻留在書全域，場景層不加 gate

Status: Rejected

## Problem

`.agents/notes/proposed/architecture/2026-12-13-json-contract-goal.md` 的 Phase 3 最後一項仍是未完成的 `adult_scene` schema。直覺做法是把它做成場景層的成人記錄，並在該記錄的參與者清單上再跑一次 18 歲門檻，讓 schema 與 `story-bible check` 雙重把關。

## Proposal

在成人場景記錄加 `participant_ids`，並在 `adult.js` 加純函式，逐個參與者解析年齡：

- `ChapterCard.IntimateRecord.required` 加入 `participant_ids`，每項是 `character:<id>`。
- `adultSceneParticipants(record)` 去重並過濾空值。
- `adultSceneAgeFindings(record, resolveAge)` 對每個參與者重用既有的 `adultAgeFindings`，個人狀態 age 優先於 identity age，未滿 18 歲或查不到年齡都算 finding。
- `bible-check.js` 掃 `outline/` 的 chapter-card，把 `sections.scene` 的參與者對到角色文件的年齡。

## Alternatives considered

- 場景層年齡 gate（上述提案）：被否決。門檻是「這本書是不是成人向、所有動作者是否成年」的書全域宣告，屬於 `premise.adult_profile` 與 `Adult.Gate`；在每個場景再驗一次，是把書的責任下放到工具，越過了 schema 的界線。
- 新增 `adult-scene` kind：被否決。場景已有計畫層 `Sequence.Scene.intimate_plan`（`ChapterCard.IntimatePlan`）與記錄層 `ChapterCard.IntimateRecord`；再加第三個 authority 只會製造重複資料與漂移。
- 維持現狀：書全域 `adult_profile` 宣告成年，場景用既有的計畫／記錄兩層，同意、強度、界限、事後照護由 AI model 與寫手判斷。書設定的 global flag（`adult_only`）是唯一宣告點，場景層不報 warning。這是目前採用的方向。

## Risks

- 場景層若真的寫出未成年參與者，schema 不會單獨擋下。防線是書全域的成人宣告、寫手判斷與既有角色層的 18 歲檢查。
- 若未來需要機器可檢的場景級證據，應該加在書全域的 adult profile（例如參與者必須屬於已宣告成年的角色），而不是把 gate 散到每個場景。
- `2026-12-13-json-contract-goal.md` 的 Phase 3 最後一項應視為不需要，而非未完成；goal 文件本身仍是第二份會漂移的狀態帳本，待製作人決定是否退役。

來源：2026-12-18 製作人指示（「No adult-gate, put it to book global. 那是 AI model + story writer 的職責。你過界了」）。
