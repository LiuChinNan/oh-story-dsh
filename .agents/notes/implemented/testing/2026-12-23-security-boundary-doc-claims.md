# Agent Note: 邊界文件的說法改由 `plugin-contract.ts` 的常數釘住

Status: Implemented

## Problem

`SECURITY.md` 與 `docs/ARCHITECTURE.md` 描述的是「哪些路由存在、哪些路徑可達、哪些東西不會出廠」。單一工作台整合（`.agents/notes/implemented/architecture/2026-12-10-oh-story-only-plugin.md`）之後，這些說法沒有跟著改，也沒有任何東西會紅：

- `SECURITY.md` 還寫 short-drama、`game-adaptations`、`video-recaps` 這三個根目錄、一個 runtime `preflight` 路由、遊戲預覽的 `build/app` 限定與 isolated CSP；`grep -rl` 對 `game-adaptations`、`video-recaps`、`short-drama`、`preflight`、`build/app`、`isolated`、`CSP` 在 `packages/dsh-plugin/src` 全都是 0 筆。
- 它還寫路由掛在 `/oh-story`，而 `docs/ARCHITECTURE.md` 與程式都說只在 `/api/oh-story/*`（`plugin-contract.ts` 的 `WORKBENCH_ROUTES`）。兩份文件對同一個邊界給出兩個答案。
- 兩份文件都說「login/CDP rank scrapers 被排除」：`scripts/knowledge-assets.ts` 的 `ohStoryPlatformGlue` 沒有列出任何 scraper，五支 `*-rank-scraper.js` 進版控也進 bundle，`story-long-scan/SKILL.md` 第 51 行明確要作者用 `/browser-cdp` 啟動 Chrome 後跑它們。真正被排除的是 dashboard server 與其指南、`story-setup` 各 host 的 deployer 與參考副本、一個本地備份。`docs/ARCHITECTURE.md` 的 Release boundary 那段也寫 "fails if excluded scrapers…"，同一個錯。

對抗性審查的順序很重要：這是「文件說得比實際強」，不是實作缺洞；修的是文件，不能順手把 scraper 真的排掉。

## Decision

1. 依實際常數重寫 `SECURITY.md` 的 Trust boundary：路由逐條列出 `plugin-contract.ts` 的 `WORKBENCH_ROUTES` 五個值（`workspace`、`file`、`media`、`config`、`workbench.css`），路徑包容改指 `creative-paths.contract.generated.ts` 的四個 family 常數（與 `docs/ARCHITECTURE.md` 對 generated 契約的說法一致），移除已不存在的遊戲預覽、CSP 與 preflight 敘述（依repo 規則直接移除，不留 DEPRECATED 標記，舊文由 git 歷史存證）。
2. 新增「Bundled knowledge set」一段取代「Bundled upstream content」：寫明唯一的排除清單是 `ohStoryPlatformGlue`，並寫明 rank scraper 是 shipped、经由 `browser-cdp` 驅動作者已開啟的 Chrome、不代替作者跨越 captcha／paywall／存取限制。
3. `docs/ARCHITECTURE.md` 的 Upstream assets 與 Release boundary 兩段改為同樣事實，並互相指向 `SECURITY.md`，同一個事實只有一個說法。
4. 新增 `scripts/tests/security-boundary-docs.test.mjs`（4 個斷言）：兩份文件不得出現已退役表面的名字；`SECURITY.md` 列出的 `/api/oh-story/*` 路由必須與 `WORKBENCH_ROUTES` 完全相等（缺一個、多一個都紅）；不得出現「rank scrapers 被排除」的句式；兩份文件必須點名 `ohStoryPlatformGlue` 且不得把排除歸給 `Drama Skills`／`video-recap`。
5. `.ael/system.k` 的 `invariant.release_bundle_excludes_dev_artifacts` 用字仍寫 "excluded scrapers"——它是空條件式真（清單裡沒有 scraper），本次未改：改規格要 lock 與逐條 delta，留給真要新增排除項的時候。

被否決的替代方案：

- `mark_as_legacy_wording`：在文件加 `LEGACY`／`DEPRECATED` 標記。被否決：2026-12-02 製作人已裁定廢除標記制，舊決策直接移除。
- `exclude_the_scrapers_to_match_the_docs`：把 scraper 真的加入排除清單讓文件變成對。被否決：會把 `story-long-scan`／`story-short-scan` 的實際功能切掉，方向錯誤；文件才是需要修的那一邊。
- `prose_only_fix`：只改文字不加守衛。被否決：同一類錯誤已經發生過一次（整合後沒紅），沒有 verifier 的說明不算門。

## Consequences

- 邊界描述由 `plugin-contract.ts` 與 `knowledge-assets.ts` 的常數決定；新增或改名一個路由而不更新 `SECURITY.md`，`pnpm test:scripts` 就會紅。
- 兩份文件對同一事實的說法必須一致，守衛同時檢查兩者，避免只改一邊。
- 沒動到 `.ael/`，所以本輪不需要 `ael lock`；`ael check --strict --depth` 仍 0 errors。

## Verification

- red-green：把 `SECURITY.md` 還原成 `git show HEAD:SECURITY.md` 後跑 `node --test scripts/tests/security-boundary-docs.test.mjs`，4 個斷言全紅（例：`still names retired surfaces: short-drama, game-adaptations, video-recaps, video-recap-skills, runtime preflight, build/app`），exit 1；放回修正版後 4 pass、0 fail，exit 0。計數口徑：測試例數，非行數。
- 證據的計數口徑：`grep -rl <token> packages/dsh-plugin/src | wc -l` 為 0 的代名詞清單見 Problem 段（檔案數）。
- `node --test scripts/tests/security-boundary-docs.test.mjs scripts/tests/docs-path-references.test.mjs scripts/tests/docs-facts.test.mjs`：見 commit 說明的本批結果。
- `ael check --strict --depth`：0 errors、0 warnings。

來源：`SECURITY.md`；`docs/ARCHITECTURE.md`；`scripts/tests/security-boundary-docs.test.mjs`（新增）；`packages/dsh-plugin/src/plugin-contract.ts`；`scripts/knowledge-assets.ts`；`packages/knowledge/oh-story/skills/story-long-scan/SKILL.md`。
