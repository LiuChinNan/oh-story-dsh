# Agent Note: 細綱三段式管線（beat → shot → merge）

Status: Implemented

相關：`2026-12-19-json-as-hint-layers.md`（硬層／軟層判準）、`2026-12-19-closed-field-relaxation.md`（封閉欄位稽核）。2026-12-19 製作人選 B。

## Problem

「細綱」目前沒有單一來源。小說家的 idea beats 散在卷綱事件池與章卡 beats，導演的鏡頭表在 `storyboard-{NNN}.json`，投影到 `Sequence.Scene`／`ScenePlan.Scene` 靠主會話手動做，版本戳記容易漂移。卷級事件也可能橫跨多章，而 `Volume.Slot.chapter` 只記單一章號。

## Proposal

採用方案 B 的 merge，但上游維持 A。

- beat sheet 與 shot sheet 都由 AI 產出、人審：小說家先給跨章事件與章內 beat，導演再依它給視角、鏡頭、藏什麼、聲音與剪接。
- merge 是純程式的單一投影入口，不是第三個 AI：由 storyboard 與 beat sheet 投影出 `Sequence.Scene`，並寫入 `storyboard` 的 slug 與 revision 戳記。重跑要冪等，版本不符要報錯而不是手改。
- 章是單位。一章可以多地點，不需要標理由；不新增章級 `place`，也不加「所有場同一地點」的不變量。
- R-0 與 R-18 交錯沿用現況：`Sequence.Scene.intimate_plan` 是計畫、`chapter-card.sections.intimate` 是記錄，書級 `adult_profile.adult_only` 仍是唯一 gate。不新增 adult root，也不建第二個 gate。
- 先不做 UI。

判準沿用硬層／軟層：merge 會被程式重跑與比對，屬硬層；beat 與 shot 是提示，屬軟層，保持選填與開放詞彙。

## Alternatives considered

- 方案 A：只補 schema、流程靠人守。小但漂移無人擋，已被否決。
- 一章一地點的硬不變量：製作人否決，一章可多地點且不需理由。
- 另立 adult root 或第二個 gate：已多次否決。
- 先做 UI：製作人指示先不做。

## Risks

- 投影若與人工版本不一致，會產生看似合法卻錯的細綱；必須用既有 fixture 對帳。
- storyboard revision 與 Sequence.Scene 戳記不同步時，writer 會吃到過期鏡頭。
- writer 可能忽略 brief；JSON 只是提示，不能把投影成功當成正文品質。
- 跨章事件的容器仍未定；`Volume.Slot.chapter` 只有單章。

## Verification

- 第一個證明點：拿第 8 章 storyboard fixture 跑 beat → shot → merge，與人工投影比對 `beat_ids`、`viewpoint_id`、`place_slug`、`intimate_plan` 與 `storyboard` 戳記，必須完全一致。
- 冪等：同輸入重跑兩次結果相同；改 revision 後重跑要報版本不符。
- 每批都要有單元測試與 `ael check --strict --depth` 綠燈。
- 停止規則：投影不一致就修投影，不加欄位；writer brief 盲測沒有讓正文更接近電影感，就不再投資更多 JSON。
