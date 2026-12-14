# 升級指南（UPGRADING）

寫給作者，不是寫給開發者。這份文件回答三件事：什麼時候要重跑部署、哪些舊資料要遷移、怎麼確認遷移完成。

## 一、先判斷你的專案是哪一種

- 只有 Markdown（`settings/*.md`、`outline/*.md`、`tracking/*.md`）：舊版專案。讀取仍然可用，但新流程只寫 JSON。
- 同時有 `.md` 與 `.json`：已遷移。`.md` 是只讀遺產，工具不刪也不改。
- 只有 `tracking/_tracking-state.json` 與 `tracking/*.md`：追蹤層還是舊模型，先跑遷移。

判斷方法很簡單：看 `settings/`、`outline/`、`tracking/` 底下有沒有一或多個 `.md` 檔案旁邊沒有同名的 `.json`。

## 二、需不需要重跑部署

- 升級外掛版本後，若專案指令檔裡的 Oh Story 區塊是舊版，重跑一次 `/story-setup`。
- 部署只更新 skill 與專案指令，不會覆蓋 `{書名}/` 裡的稿件。
- 文件與 schema 衝突時，以 schema 為準。

## 三、遷移舊資料

前置：先備份整個書目錄，例如複製成 `{書名}.backup`。遷移工具是刻意保守的，但它改的是你的書。

以下指令在 `story-long-write` skill 目錄執行；`{書目錄}` 換成你的書。

1. 乾跑總入口：

```text
node {story-long-write}/scripts/artifact_migrate.js --book {書目錄}
```

輸出每一步的結果：

- `ok`：可以繼續。
- `conflicts N`：目標 JSON 已存在且內容不同。工具不覆蓋，這是保護，不是失敗。
- `failed`：先讀錯誤訊息，修好再跑。

2. 只跑一層（可選）：

```text
node {story-long-write}/scripts/artifact_migrate.js --book {書目錄} --only settings
```

可用 id：`layout`、`settings`、`outline`、`tracking`。

3. 確定要寫入時：

```text
node {story-long-write}/scripts/artifact_migrate.js --book {書目錄} --apply
```

工具沒有 `--force`。遇到衝突就跳過那個檔案，留下原檔給你判斷。

4. 修正追蹤視圖：

`tracking/context.md`、`tracking/foreshadow.md`、`tracking/characters/`、`tracking/timeline/` 是 `_tracking-state.json` 的投影，由追蹤主帳擁有，不是遷移來源。視圖過期時用：

```text
node {story-long-write}/scripts/tracking_commit.js sync-views --project {書目錄}
node {story-long-write}/scripts/tracking_commit.js sync-views --project {書目錄} --apply
```

第一步只列出會改哪些檔案，第二步才寫入。舊視圖檔名（例如 `作者真相.md`）仍可讀，但新寫入一律用英文名（`author-truth.md`）。

## 四、驗收

```text
node {story-long-write}/scripts/migration_audit.js --book {書目錄} --json
node {story-long-write}/scripts/book_lint.js --project {書目錄} --json
```

- `migration_audit`：`missing`、`unstructured`、`unresolved`、`body_unaccounted` 都必須是 0。
- `book_lint`：`errors` 必須是 0。
- 兩個工具都用非零退出碼表示未通過。

兩項都通過，就不需要再重跑；其中一項沒過，回到第三節。

## 五、教學示範

用 repo 內的示範書，先複製到暫存目錄，不動原檔：

```text
cp -R scripts/demo-fixtures/story/让你管账号，你高燃混剪炸全网 /tmp/book-demo
cd packages/knowledge/oh-story/skills/story-long-write
node scripts/artifact_migrate.js --book /tmp/book-demo
```

預期輸出（路徑會不同）：

```text
artifact-migrate /tmp/book-demo (dry-run)
  layout    ok
  settings  ok
  outline   ok  planned 0, conflicts 22
  tracking  ok
  migration_audit ok {"markdown":33,"migrated":33,"missing":0,...}
  book_lint ok {"errors":0,"warnings":0,...}
```

怎麼讀：

- `conflicts 22` 是大綱層的舊 Markdown 與已結構化的 JSON 不同步。工具不覆寫舊檔，所以乾跑仍然成功。
- `tracking` 沒有列出計畫或衝突，因為追蹤視圖已由追蹤主帳接手。
- `migration_audit` 的 `missing` 是 0，代表每個遷移來源都有 JSON 兄弟。

製造一個過期視圖，觀察 `sync-views` 的修復：

```text
printf 'stale\n' > /tmp/book-demo/tracking/foreshadow.md
node scripts/tracking_commit.js sync-views --project /tmp/book-demo
```

```json
{"apply":false,"last_committed_chapter":20,"state_revision":0,"changed":1,"rows":[{"path":"foreshadow.md","action":"update"}]}
```

```text
node scripts/tracking_commit.js sync-views --project /tmp/book-demo --apply
node scripts/tracking_commit.js sync-views --project /tmp/book-demo
```

第二次乾跑應該回 `"changed":0,"rows":[]`，代表冪等。

## 六、常見問題

- 為什麼 `.md` 還在？它是只讀遺產；遷移不刪檔，寫入只寫 JSON。
- 為什麼衝突不自動解決？兩個版本都可能含人工內容，由你決定留哪個。
- 為什麼追蹤視圖不算遷移來源？它們是主帳的投影，重跑會覆蓋；要修就用 `sync-views`。
- 可以只遷移一本書嗎？可以，`--book` 就是單書入口。
- 遷移後舊工具還能讀嗎？可以；讀取端新舊並認，寫入端只寫新格式。
