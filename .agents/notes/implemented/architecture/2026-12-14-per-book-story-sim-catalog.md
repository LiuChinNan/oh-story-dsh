# Agent Note: 每本書自己的 story-sim catalog

Status: Implemented

## Problem

story-sim 的 catalog（traits、skills、events、factions、places、items、species、desires、calendar、intimacy、decisions）原本只有一份，放在 skill 的 `references/data/story-sim/`，所有書共用。`--data` 可以換掉整份，但那是全有或全無：一本書只想加幾個自己的特質、技能或 adult terms，就得複製整份目錄，之後與內建版本漂移。作者要的是「每本書有不同的 trait、skill、adult_terms」，而且是動態外掛，不是把預設抄進書裡。

adult terms 目前是 traits 裡 `group` 為 `adult:<category>` 的條目，所以只要 traits 可以按書覆蓋，adult terms 就一起解決；不需要另一個 kind 或第二份詞彙表。

## Decision

每本書的 catalog 覆蓋層放在 `.story/story-sim/`，檔名與內建 catalog 相同；只建要改的檔。

- `loadCatalog(dataDir, layers)` 先讀內建文件，再依序把每個 layer 的同名文件疊上去。
- 合併以 id 為鍵：同 id 的項目逐欄位深合併，書內值優先；巢狀物件遞迴合併，陣列整個取代；新 id 追加。文件層級的非陣列欄位由書內版本覆蓋。
- `--data <dir>` 仍是整份取代，不做疊加，保留給測試與另一套完整 catalog。
- 書的位置由 `--book`、`--states`、`--file`、`--out`、`--settings`、`--changes` 或 `--path` 往上找，遇到含 `tracking`、`settings`、`chapters` 或 `outline` 的資料夾就是書根；找不到就用內建預設。
- 目錄由 `layout.js` 的 `SUB_DIRS['story.storySim']` 登記，`findBookRoot` 也放在 `layout.js`，讓其他 skill 可以共用同一套判定。

## Alternatives considered

- 整份 catalog 複製進每本書：最直覺，但每本書從此釘在複製當時的版本，內建修正不會進來，正是要避免的漂移。
- 每個檔案整份取代：書只改一個 trait 就要重寫整個 traits.json，容易漏掉其他預設。
- 另建 `adult-terms` kind：與 traits 的 `adult:` group 形成第二份詞彙表，兩邊會漂移；現有 fetish 驗證也已經從 trait catalog 查詢。
- 用 `.story/config.json` 指向外部 catalog 路徑：多一層間接，且書一搬動就斷；固定位置比較可預測。
- 只在 CLI 加 `--data`：已經存在，但無法「只加一點」。

## Consequences

- 每本書可以有各自的 trait、skill 與 adult terms，內建預設仍然可用。
- 覆蓋是部分的：書內項目沒寫的欄位沿用預設，因此改名不會意外刪掉 `opposite` 這類關聯。
- 移除用明確的 `remove_id_list` 欄位：`{ "remove_id_list": ["craven"] }`。id 對 catalog 內所有帶 id 的項目生效；只在合併時使用，不寫回文件。指向不存在的 id、重複 id、同時出現在多個清單的 id，或同檔同時覆蓋與移除同一個 id，都會失敗，不用空值猜。
- `remove_id_list` 已登記在 `CatalogEnvelope`，書內文件本身也受 catalog schema 驗證。
- 書內檔案仍要通過同一份 catalog schema；同一個檔案內 id 重複仍然失敗。
- 合併結果取決於 layer 順序；目前只有一層書級目錄，順序是內建在前、書在後。

## Verification

- `story-sim per-book catalog`：同 id 深合併與新 id 追加；`remove_id_list` 移除預設項目且不寫回文件，並拒絕不存在的 id、重複 id、跨清單歧義與同檔覆蓋衝突；書內文件帶 `remove_id_list` 仍通過 catalog schema；從巢狀 `tracking/personal` 找到書級目錄；顯式 `--data` 時不加書層；書內 trait 覆蓋、adult term 被 fetish 接受但被 static trait 拒絕、書內 skill 可通過驗證。
- `pnpm test:story-sim`：125 項全過。
- `pnpm verify`：退出 0。
