# Contributing to oh-story-dsh

## 环境

- Node.js 24+
- pnpm 11.7+
- Python 3（Oh Story 的拆文与设定扫描脚本需要，例如 `story-long-analyze/scripts/render_relation_chart.py`）
- Chrome（原生 DSH Web 集成测试与 `pnpm demo` 重录演示图需要；Windows 上默认走 Edge 通道，可用 `DSH_SMOKE_BROWSER_CHANNEL` 覆写）

```bash
pnpm install --frozen-lockfile
```

## 本地验证

测试按开销和外部依赖分为三层：

```bash
pnpm verify          # 靜態檢查、型別、資產完整性、邊界、生成文件新鮮度、單測與構建
pnpm test:contract   # 使用真實 Cordis Context/Fiber 驗證跨作用域服務契約
pnpm test:dsh        # 打包並安裝到隔離的官方 DSH Web，驗證 Session、Skills、Role 與 UI
pnpm verify:release  # 发布门禁：verify + 原生 DSH Web 集成测试（默认 0.2.2-rc.5 与 alpha 0.2.3-alpha.3 两条宿主线）
```

### 生成文件

四份文件由工具產生、且進版控。改了它們的來源就要重新產生，否則 `pnpm verify` 裡的 `pnpm docs:check` 會紅（各別的檢查是指令名的 `:check` 形式）：

- `docs/api/index.html`：JSON Schema 的 UML 類別圖，來源是 `packages/knowledge/oh-story` 的 schema，產生指令 `pnpm docs:api`。
- `docs/reference/kinds.md`：kind 清單，產生指令 `pnpm docs:kinds`。
- `docs/reference/adult-template.md`：成人內容範本，產生指令 `pnpm docs:adult`。
- `packages/dsh-plugin/src/creative-paths.contract.generated.ts`：工作台的目錄與檔名族，來源是 `packages/knowledge/oh-story/shared/scripts/layout.js`，產生指令 `pnpm layout:contract`。

`docs/ARCHITECTURE.md` 的「Component map」區塊不是 `docs:check` 的一員，它由 `ael inspect --mermaid` 產生，由 `scripts/tests/ael-component-map-sync.test.mjs` 逐字比對。`scripts/tests/docs-generated-freshness.test.mjs` 則釘住兩件事：`docs:check` 必須涵蓋所有附 `--check` 的文件產生器，`verify` 必須跑 `docs:check`；新增產生器時只要讓它支援 `--check` 並寫出 tracked 的 `docs/` 檔，這條就會要求你接上去。

打包后的原生 DSH 集成测试采用固定桩响应（含 Role 调用），作为代码正确性的发布门禁。真实模型调用受模型、服务端与网络波动影响，不进入常规 Pull Request CI，仅在发布前用于观察官方接口兼容性，可通过一次性环境变量或只存 Key 的临时文件运行：

```bash
DEEPSEEK_API_KEY_FILE=/path/to/key pnpm test:dsh:real
# 或：DEEPSEEK_API_KEY=... pnpm test:dsh:real
```

测试脚本会使用独立的临时 DSH home 与作品目录，错误和日志均会脱敏；请勿把凭据写入仓库文件。

## 知识资产

- Oh Story：`packages/knowledge/oh-story`（本 repo 直接维护，无上游同步）
- 共用脚本：单一来源 `packages/knowledge/oh-story/shared/`，consumer 登记在 `shared/manifest.json`；改来源后跑 `pnpm assets:sync:shared`，`pnpm assets:check:shared` 核对副本一致（已纳入 `pnpm verify`）。副本是生成物，已列入 `.gitignore`；`pnpm install` 的 `postinstall` 与 `pnpm build` 会先同步，干净的 checkout 不需要手动补档。

Oh Story 这套技能集的分叉正本就是本 repo，改技能直接改 `packages/knowledge/oh-story`，改完跑 `pnpm assets:index:story` 刷新登记；它没有相邻 checkout、没有同步脚本，也没有上游版本 pin。`scripts/check-oh-story-index.ts` 只核对登记（skills、roles、版本与 `agents_version`）与目录一致，并确认打包排除项没有回流。


## CI 分层

- `CI / Quality gate`：在 Ubuntu 上运行完整的固定门禁 `pnpm verify`。
- `CI / Portability`：在 macOS 26 Intel 与 Windows 上运行 `pnpm verify:portable`（资产校验、发布／上游测试、单测与构建），验证跨平台路径处理。为保持分支保护规则名称不变，macOS 检查项仍叫 `Portability (macos-latest)`，实际 runner 指定为 `macos-26-intel`（并非 GitHub 的 Arm64 `macos-latest` 镜像）。
- `CI / Packaged DSH Web smoke`：打出 tarball 装入官方 DSH Web，并用 Chrome 验证能力目录、工作区安全边界与工作台界面；`Packaged DSH Web integration` 是矩阵的汇总结局检查。
- `Real Provider`：手动触发的官方接口兼容性检查，凭据预检与实测分属两个独立 Job。配置 `DEEPSEEK_API_KEY` 时实测 Job 执行，未配置时跳过；汇总区分 `EXECUTED_AND_PASSED`、`EXECUTED_AND_FAILED`、`SKIPPED_NO_CREDENTIAL`、`PREFLIGHT_FAILED` 与 `PROVIDER_JOB_NOT_COMPLETED` 五种状态，只有 `EXECUTED_AND_PASSED` 会让工作流通过，其余状态一律判为失败。
- `Release`：手动触发时仅在 `main` 上执行打包演练，不对外发布；推送正式 `vX.Y.Z` Tag 时，该提交必须已合入 `main` 且最新一轮完整 CI 四个 Job 全部通过，工作流才会把单次构建出的同一份 `.tgz` 同步发往 GitHub Release 与 npm。重跑工作流时，字节一致的已有产物会自动跳过，字节不一致则报错终止，绝不覆盖已发布内容。

## 发布检查

1. 更新版本号、安装示例与 `CHANGELOG.md`。
2. 运行 `pnpm verify:release`。
3. 需要验证官方 DeepSeek 接口兼容性时，运行 `pnpm test:dsh:real`，确认实测通过（因缺凭据跳过的不能算通过）、示例项目摘要未变且日志中未泄露凭据；这项观察不替代第 2 步的发布门禁。
4. 需要重录 README 演示图时，运行 `DEEPSEEK_API_KEY=... pnpm demo`（需安装 `ffmpeg`），通过真实 DeepSeek 会话重新生成并核对 `docs/images/story-workbench-demo.gif`。设置 `OH_STORY_DEMO_MOCK=1` 可用本地固定样例出图调试，但不能当作真实模型运行记录。
5. 运行 `pnpm pack:release` 并检查生成的 tarball。
6. 按 [`docs/RELEASING.md`](docs/RELEASING.md) 在已通过 CI 的提交上打与包版本一致的 Tag，由发布工作流完成正式发布。

架构边界见 [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md)，验证说明见 [`docs/VALIDATION.md`](docs/VALIDATION.md)。
