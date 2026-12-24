# Agent Note: 設定模型的四個來源與欄位提案

Status: Implemented

## Problem

OH Story 的設定 schema 已經有 envelope、kind 與 core `$defs`，但許多段落只有空殼或無法定義：角色 `identity`／`dramaturgy`／`relations`／`arc`、世界觀的 `laws`／`reveal`／`dramatic_role`、`premise.benchmarks`、`prose-style.rhythm`／`taboos`。Oh Story 上游本身沒有這些欄位的固定來源，硬猜會製造錯誤資料。

## Sources

我實際查過的四個來源：

- `github.work.novel.antqueen_2029` 的設定庫（`wiki-root/raw/蟻后的前夜/設定`，經 `settings` symlink 進入）：角色卡、氏族、世界概念、`關係.md`、`文風.md`、`題材定位.md`、`概念檔規格.md`、`術語總錄.md`、`年月日.md`。
- `github.ai.novel.novel-studio`：`_templates/` 的 character、faction、world、relations、state-card、chapter-card、volume-outline，以及 `bible_index.py` 的索引／合併模型。
- `github.ai.novel.*` 其他專案：以框架與寫作流程參考為主（結構、beat、設定管理），不取特定作品的內容。
- CK3 `common/`：traits、skills、council positions、court positions、character memory、decisions、events 的資料語法。
- `github.work.wenyi/state`：一本日文 R-18 長篇的翻譯狀態（1.8 GB、11817 份 JSON）。頂層是 `manifest`、`analysis`、`canonical`、`character`、`term`、`voice_rules`、`context`、`report`、`usage`，加上 `chapters/chN.json` 與 `reviews/`。

## Decision

來源盤點已採納，original 欄位提案（逐字存於 git 歷史）已被下列 implemented 裁定取代：

- 角色與元素的歸屬由 `.agents/notes/implemented/architecture/2026-12-22-domain-profile-ownership.md` 決定；欄位的最終名字與位置見 `.agents/notes/implemented/architecture/2026-12-13-setting-field-naming.md`。
- 同名不同形逐組裁定見 `.agents/notes/implemented/architecture/2026-12-22-remaining-schema-name-collisions.md` 與 `docs/reference/schema-name-collisions.md`（122 組同父衝突 0，全部 keep）。
- 漢語與英文欄位名的對照由 `field-glossary.json` 與 `migration-map.json` 承載，`pnpm audit:naming` 提供報告；`.ael/system.k` 的 `decision.domain_representative_names_and_profile_ownership` 已記入四層命名優先序與外部來源借用邊界。

## Adversarial review

- 不把蟻后專案的成人內容帶進通用 schema；只取欄位形狀與驗證方式。
- 不把 x-tag 標記系統硬塞進 OH Story；它是該工作區的受控詞彙機制。可借的是「術語表＋產生節」的概念，不是它的 id。
- 不複製 CK3 的遊戲資料；只借 catalog、scalar map、trigger／effect 分離。
- 不是每份文件都需要所有段落。`required` 只放真正必要的，其餘是 optional 或 undecided。
- 角色關係只在 `relationship-map` 存一次；角色卡的 `relations` 存 id 參照，避免兩份真相。

## Risks

- 欄位變多會讓 schema 肥大；已由 domain profile 歸屬與同父衝突判準收斂。
- 遷移 parser 只能做保守抽取；未對應內容留 `body` 或 `notes`。
- 跨專案借形狀時，詞彙會混用（例如 `rank`、`title`、`degree`）；以 `field-glossary.json` 與 `pnpm audit:naming` 控管。

來源：`github.work.novel.antqueen_2029` 的 `設定/`；`github.ai.novel.novel-studio` 的 `_templates/` 與 `studio/bible_index.py`；CK3 `common/` 的資料結構；本 repo 的 `migration-map.json` 與 kind schemas。
