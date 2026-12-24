<!-- Last synced with README.md: 2026-12-23 -->

<p align="center">
  <img src="https://raw.githubusercontent.com/zenstory-ai/zenstory/main/apps/web/public/brand/zenstory-ai-mark.svg" alt="ZenStory AI" width="76" height="76">
</p>

<h1 align="center">Oh Story DSH</h1>

<p align="center">
  <b>為 DeepSeek Harness 打造的小說創作工作台</b>
</p>

<p align="center">
  <a href="https://zenstory.ai/zh/dsh"><b>專案首頁</b></a>
  &nbsp;·&nbsp;
  <a href="#安裝"><b>快速安裝</b></a>
  &nbsp;·&nbsp;
  <a href="#小說工作台"><b>小說工作台</b></a>
  &nbsp;·&nbsp;
  <a href="#看看它的輸出"><b>看看它的輸出</b></a>
  &nbsp;·&nbsp;
  <a href="README.md"><b>中文</b></a>
  &nbsp;·&nbsp;
  <a href="README_EN.md"><b>English</b></a>
</p>

<p align="center">
  <a href="https://github.com/zenstory-ai/oh-story-dsh/stargazers"><img alt="Stars" src="https://img.shields.io/github/stars/zenstory-ai/oh-story-dsh?style=flat-square&color=22D3EE&logo=github&logoColor=white&label=Stars"></a>
  <a href="https://github.com/zenstory-ai/oh-story-dsh/releases/latest"><img alt="Release" src="https://img.shields.io/github/v/release/zenstory-ai/oh-story-dsh?style=flat-square&color=081431&label=Release"></a>
  <img alt="Workbenches 1" src="https://img.shields.io/badge/Workbenches-1-081431?style=flat-square">
  <a href="./LICENSE"><img alt="License MIT" src="https://img.shields.io/badge/License-MIT-1F6FEB?style=flat-square"></a>
</p>

## 這是什麼

`oh-story-dsh` 是 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness)（DSH）的開源社群外掛，為 DSH Web 加上**小說**創作工作台。Agent、工作階段、模型設定與權限審批繼續走原生 DSH，作品直接以一般檔案保存在本機工作區裡。

| 工作台 | 內建技能包（隨外掛固定版本打包） | 常用入口 |
| --- | --- | --- |
| **小說** | Oh Story 0.13.0 · 24 Skills（本儲存庫直接維護） · 17 Roles | `/story`、`/story-long-write`、`/story-proposal`、`/story-bible`、`/story-review`、`/story-publish` |

> 目前版本 **v0.1.29**，預設搭配 DeepSeek Harness `0.2.2-rc.5`（需 Node.js 24.9+），並已適配 `0.2.3-alpha.3`。版本紀錄與遷移說明見 [CHANGELOG.md](CHANGELOG.md)、[Releases](https://github.com/zenstory-ai/oh-story-dsh/releases) 與[升級問答](#升級到新版本後要做什麼)。

## 安裝

預設搭配 DSH `0.2.2-rc.5`，需要 **Node.js 24.9+**（指令已自帶臨時 `pnpm`，無需事先安裝）：

```bash
npx -y --package pnpm@11.7.0 --package @deepseek-ai/dsh@0.2.2-rc.5 dsh plugin --profile web add @oh-story/dsh@0.1.29 &&
npx -y @deepseek-ai/dsh@0.2.2-rc.5 web
```

保持終端機開啟；瀏覽器若未自動彈出，複製終端機印出的完整 `http://127.0.0.1:3080/?token=...` 連結開啟（首次登入靠連結裡的 `token` 驗證）。進入後在「設定 → 模型」填入 Provider 與 API Key，或在啟動前設定環境變數 `DEEPSEEK_API_KEY`；只看本機既有工程可在首次引導點「稍後設定 / Configure later」。

安裝和啟動請保持同一個 DSH 版本（支援 `>=0.2.2-rc.5 <0.2.3-0` 與 `>=0.2.3-alpha.3 <0.2.4-0`；試用 `0.2.3-alpha.3` 時把兩條指令裡的版本號一起替換；舊版 DSH `<0.2.2-rc.5` 請使用外掛 `0.1.28` 或升級 DSH）。

<details>
<summary>從 GitHub Release 安裝預先建置的套件</summary>

```bash
npx -y --package pnpm@11.7.0 --package @deepseek-ai/dsh@0.2.2-rc.5 dsh plugin --profile web add https://github.com/zenstory-ai/oh-story-dsh/releases/download/v0.1.29/oh-story-dsh-0.1.29.tgz &&
npx -y @deepseek-ai/dsh@0.2.2-rc.5 web
```

</details>

<details>
<summary>裝進獨立 profile，與日常程式環境分開</summary>

在裝有本外掛的 profile 下，只要工作階段模式啟用了技能工具（如 `Standard`、`PTC`；`Minimal` 不載入技能），就能呼叫內建創作技能。想讓預設 `web` 環境保持原樣，可裝進獨立的 `story` profile：

```bash
npx -y --package pnpm@11.7.0 --package @deepseek-ai/dsh@0.2.2-rc.5 dsh plugin --profile story add @oh-story/dsh@0.1.29
```

再編輯 `~/.dsh/profiles/story/package.json`，把 Web 介面套件排在外掛前面：

```json
"bundles": [
  "@deepseek-ai/dsh-base",
  "@deepseek-ai/dsh-web-app",
  "@oh-story/dsh"
]
```

之後兩個環境可用不同連接埠同時執行，模型設定、工作區與工作階段紀錄由 DSH 共用：

```bash
npx -y @deepseek-ai/dsh@0.2.2-rc.5 web                          # 原版 DSH
npx -y @deepseek-ai/dsh@0.2.2-rc.5 --profile story --port 3081  # 創作工作台
```

</details>

## 小說工作台

工作台跑在官方 DSH Web 工作階段裡，右側對話、模型切換、Token 統計與權限審批均為原生 DSH 介面。

![小說工作台](docs/images/story-workbench-demo.gif)

檔案樹、Markdown 編輯器與右側對話同畫面連動：Agent 寫設定、大綱或正文時編輯器即時跟進，點對話裡的檔案路徑就能開啟對應文稿，你正在手動改寫的未儲存草稿也不會被 Agent 覆蓋。打開一本書先看到**工作台總覽**：這本書走到哪一步、下一步做什麼（開書訪談 → 大綱 → 章綱 → 逐章寫·去 AI 味·審稿·修訂·採用 → 卷末體檢），可依照完整／快速／渦輪流程預設調整每一步，被否決的提案會先擋住對應步驟。涵蓋選題、掃榜、拆文、長短篇連載、審稿、去 AI 味、番茄建書資料與封面提示詞。

### 共同原則

- **作品全在本機檔案裡**：介面內容直接讀取工作區裡的 Markdown、JSON 與媒體檔案，不另建封閉資料庫，改檔案就是改作品。
- **程式碼儲存庫零打擾**：只有目錄裡存在創作檔案時才展開工作台，隨時可一鍵收起回原版 DSH；職責邊界見 [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md)。

## 開始創作

點擊左側 **Workspaces** 旁的 **新增工作區 / Add workspace**，選定作品目錄並新建工作階段：

- **已有工程目錄**：自動識別並展示小說頁籤，不挑工作階段模式。
- **全新空目錄**：選用支援技能的工作階段模式（預設的 `Standard` 或 `PTC`），在對話裡發 `/story`，寫出第一份專案檔案後工作台自動展開。空白工作階段的入門引導可當場關閉，也可在「外掛 → `@oh-story/dsh`」隨時開關（或透過 `cordis.patch.yml` 的 `welcomeGuide: false` 控制）。

可直接複製下面的開局提示詞（替換方括號內容）：

**開一本新書**

> 我想寫一部 [都市腦洞 / 歷史古代] 長篇，主角開局處境是 [一句話核心設定]。先幫我梳理核心衝突、敘事視角限制和前三章的局面變化，列出還需要我拍板的問題；這一輪先定方向，暫不寫正文。

**已有稿件討論續寫**

> 先讀《tracking/_tracking-state.json》、[chapters/第020章.md] 和相關角色設定，幫我規劃下一章的劇情推進。給兩個不同的衝突切入方案，分別說明人物動機、阻力以及這場戲打完後的局面變化；先在對話裡敲定細綱方向，暫不改檔案。

## 看看它的輸出

以下片段節選自儲存庫內建的示範工程（同步自 [oh-story-claudecode 範例](https://github.com/zenstory-ai/oh-story-claudecode/tree/abe96630d115afbd528f2329e2d8d604d5d5673c/demo/%E9%95%BF%E7%AF%87)）。

### 劇情追蹤與細綱攔截

動筆寫第 21 章前，劇情位置、下一章承諾與連貫性風險記在 [`tracking/_tracking-state.json`](scripts/demo-fixtures/story/让你管账号，你高燃混剪炸全网/tracking/_tracking-state.json) 的 `context` 段，未回收的伏筆在 `tracking/foreshadow/` 的條目裡。主帳是 checkpoint，條目檔疊在它上面：舊的 `context.md`、`foreshadow.md` 視圖已退役（`tracking_commit.js` 遇到就刪），人要讀就跑 `tracking_query.js context`。下面摘出其中的關鍵行，按可讀形式排版（以下引文為譯文，原檔為簡體）：

```markdown
## 當前位置
- 當前章：第20章
- 場景：火箭軍文工團，鍾嘉嘉送來老兵書法禮後
……
## 活躍伏筆
- F016｜鍾嘉嘉並非普通軍報實習生，她的軍方家庭背景仍未完全公開｜埋第7章｜回收章未定｜高
……
## 連貫性風險
- 第21章尚無細綱，不能直接寫正文。
```

若 Agent 跳過細綱直接寫正文，外掛會在寫入前由 pre-execute hook 當場攔截（訊息原文為簡體，這裡譯成繁體）：

```text
Oh Story 阻止寫入第 21 章：未找到對應的 outline/chapter-021.md（舊名 細綱_第021章*.md）。先按 story-long-write 單章流程補建細綱再寫正文。
```

## 常見問題

### 我已經在用 Claude Code 或 Codex，還需要裝這個外掛嗎？

不需要，這套技能本身是獨立的開源儲存庫（[oh-story-claudecode](https://github.com/zenstory-ai/oh-story-claudecode)），可直接裝進常用程式設計 Agent；偏好免設定的線上小說工作台也可用 [ZenStory](https://app.zenstory.ai)。本外掛把這套技能打包進 DeepSeek Harness，並加上 DSH Web 的小說圖形工作台。若本機 `~/.agents/skills` 裝過同名 Skill，啟動前設 `DSH_AGENTS_HOME=~/.dsh-agents` 即可強制使用外掛內建版本。

### 裝上外掛後，平時用 DSH 寫程式會被影響嗎？

不會，工作台只在包含創作檔案的目錄裡出現，一般程式碼儲存庫保持原版介面。你也可以隨時在頂欄收起工作台，或按[安裝](#安裝)中的折疊說明裝進獨立的 `story` profile。

### 安裝報錯、要求驗證，或進入後看不到工作台頁籤？

報 `pnpm not found on PATH` 時，使用[安裝](#安裝)中帶 `--package pnpm@11.7.0` 的完整指令即可。提示需要驗證或 `3080` 連接埠被占用時，開啟終端機印出的完整 `?token=...` 連結，或改用 `web --port 3081` 重新啟動。看不到工作台頁籤時，確認 `plugin add` 與 `web` 用了同一 DSH 版本和同一 profile（自訂 profile 的 `bundles` 需含 `@deepseek-ai/dsh-web-app`），空目錄先在對話裡執行 `/story` 等指令寫出首個檔案後工作台就會展開。

### 支援 Windows、macOS 和 Linux 嗎？

支援，每次提交都會在 macOS、Windows 與 Linux CI 上跑完型別、內建技能校驗、單元測試與建置檢查。小說拆文與追蹤需 Python 3 和 Node.js 24+（DeepSeek Harness `0.2.2-rc.5` 本身需 24.9+）。

### 升級到新版本後要做什麼？

把[安裝](#安裝)指令裡 `@oh-story/dsh@` 後的版本號改成最新版，重新執行 `plugin add` 並重啟 DSH 即可，內建 Skills 與 Roles 會隨外掛自動更新。舊版工程的欄位與參數遷移說明見 [CHANGELOG.md](CHANGELOG.md)。

## 致謝

- <https://github.com/deepseek-ai/deepseek-harness>
- <https://linux.do>

## ZenStory AI 專案

本儲存庫由 [ZenStory AI](https://zenstory.ai/zh)（GitHub：[@zenstory-ai](https://github.com/zenstory-ai)）維護，同系列開源專案：

| 專案 | 用途 |
| --- | --- |
| [oh-story-claudecode](https://github.com/zenstory-ai/oh-story-claudecode) | 網文寫作技能包：掃榜、拆文、大綱細綱、長短篇寫作、伏筆追蹤、去 AI 味與封面生成 |
| [oh-story-dsh](https://github.com/zenstory-ai/oh-story-dsh) | DeepSeek Harness 社群外掛：整合網文寫作的可視化工作台（本儲存庫） |
| [zenstory](https://github.com/zenstory-ai/zenstory) | 對話即創作的 AI 小說網頁工作台（[app.zenstory.ai](https://app.zenstory.ai)） |

<sub>本專案為獨立開源社群外掛，與 DeepSeek 官方無隸屬、合作或背書關係；DeepSeek Harness 名稱與相關品牌標識歸其權利人所有。</sub>
