# Agent Note: 設定集索引與一致性檢查（story-bible）

Status: Implemented

## Problem

OH Story 的設定集散在 `settings/characters/`、`settings/factions/`、`settings/world/`，沒有索引，也沒有重複名稱的檢查。作者要查一個角色得自己翻目錄；同一個名字用不同標點或加了一個地名後綴時，兩份設定會同時存在而沒有人發現。novel-studio 的 `studio/bible_index.py` 已有 build／rebuild／merge，其中 build 與 rebuild 不呼叫 AI，只讀檔案。

## Proposal

新增 `story-bible` skill（純 skill 與 CLI，沒有專屬 UI）：

- `bible.js list --book`：列出角色、勢力、世界觀的正式條目與草稿數。草稿來源目前是 `.story/candidates/`。
- `bible.js check --book`：報 `name-mismatch`（frontmatter 名稱與檔名不一致，error）、`duplicate-name`（嚴格或近似重複，warning）、`index-missing`、`index-stale`。
- `bible.js index --book [--apply]`：產生 `settings/_index.json`（`kind: "setting-index"`，schema 在 `references/data/setting-index.schema.json`）；預設乾跑。索引確定性輸出，不含日期，重跑位元組相同。
- 重複判定：嚴格＝去空白與標點後相同；近似＝只差 `星系`、`星域`、`星區`、`市`、`家`。只列出，不合併。
- 合併刻意不做：它會刪內容、改引用，必須是作者決定，走 `story-proposal` 的提案與接受流程。
- 要改設定一律走 `/story-proposal`；要從正文反推設定走既有的 `reverse-settings.js`。

## Alternatives considered

- 直接移植 `merge`：風險高，且沒有提案與備份流程時不該自動合併。
- 把索引放進 `_tracking-state.json`：那不是追蹤進度，會污染主帳語意。
- 每次即時掃描、不寫索引：可以，但查詢與衝突檢查每次都要重掃全部檔案；索引是給人與 AI 先讀的投影。
- 用日期戳記索引：重跑就不相同，不能當冪等產物。

## Consequences

- frontmatter 只是 YAML 子集；複雜的 YAML（多行字串、巢狀物件）只會取到空值或字串，不會爆錯。
- 近似後綴清單可能漏掉其他層級詞；誤判成近似只是 warning，不會自動合併。
- 草稿只算 `.story/candidates/`；若之後設定草稿改放 `.story/proposals/`，要再更新。
- 索引會隨每次設定變動而過時；`check` 會報 stale，但沒有 hook 自動重建。

來源：本次工作區變更；`packages/knowledge/oh-story/skills/story-bible/`、`scripts/tests/bible.test.mjs`，以及 novel-studio 的 `studio/bible_index.py`。
