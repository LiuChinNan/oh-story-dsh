# @oh-story/dsh

[GitHub](https://github.com/zenstory-ai/oh-story-dsh) · [项目主页](https://zenstory.ai/zh/dsh) · [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) · [CHANGELOG](https://github.com/zenstory-ai/oh-story-dsh/blob/main/CHANGELOG.md) · [MIT](LICENSE)

为 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness)（DSH）打造的开源小说创作工作台插件。Agent、会话、模型配置与权限审批继续走原生 DSH，作品直接以普通文件保存在本地工作区里。

| 工作台 | 内置技能包（随插件固定版本打包） | 常用入口 |
| --- | --- | --- |
| **小说** | Oh Story 0.13.0 · 24 Skills（本仓库直接维护） · 17 Roles | `/story`、`/story-long-write`、`/story-proposal`、`/story-bible`、`/story-review`、`/story-publish` |

## 安装与启动

默认配套 DSH `0.2.2-rc.5`，需要 **Node.js 24.9+**（命令已自带临时 `pnpm`，无需提前全局安装）：

```bash
npx -y --package pnpm@11.7.0 --package @deepseek-ai/dsh@0.2.2-rc.5 dsh plugin --profile web add @oh-story/dsh@0.1.29 &&
npx -y @deepseek-ai/dsh@0.2.2-rc.5 web
```

也可直接安装 GitHub Release 预构建包：

```bash
npx -y --package pnpm@11.7.0 --package @deepseek-ai/dsh@0.2.2-rc.5 dsh plugin --profile web add https://github.com/zenstory-ai/oh-story-dsh/releases/download/v0.1.29/oh-story-dsh-0.1.29.tgz &&
npx -y @deepseek-ai/dsh@0.2.2-rc.5 web
```

保持终端开启；浏览器若未自动弹出，复制终端打印的完整 `http://127.0.0.1:3080/?token=...` 链接打开（首次登录靠链接里的 `token` 认证）。进入后在「设置 → 模型」填入 Provider 与 API Key，或在启动前设置环境变量 `DEEPSEEK_API_KEY`；只看本地已有工程可在首次引导点「稍后配置 / Configure later」。

安装和启动请保持同一个 DSH 版本。默认配套 `0.2.2-rc.5`，并支持 `0.2.3-alpha.3`（兼容范围 `>=0.2.2-rc.5 <0.2.3-0 || >=0.2.3-alpha.3 <0.2.4-0`；旧版 DSH `<0.2.2-rc.5` 请固定插件 `0.1.28`）。

## 小说工作台

工作台跑在官方 DSH Web 会话里，右侧对话、模型切换、Token 统计与权限审批均为原生 DSH 界面。

![小说工作台](https://raw.githubusercontent.com/zenstory-ai/oh-story-dsh/main/docs/images/story-workbench-demo.gif)

文件树、Markdown 编辑器与右侧对话同屏联动：Agent 写设定、大纲或正文时编辑器实时跟进，点对话里的文件路径就能打开对应文稿，你正在手动改写的未保存草稿也不会被 Agent 覆盖。打开一本书先看到**工作台总览**：这本书走到哪一步、下一步做什么（开书访谈 → 大纲 → 章纲 → 逐章写·去 AI 味·审查·修订·采用 → 卷末体检），可按完整／快速／涡轮流程预设调整每一步，被否决的提案会先挡住对应步骤。覆盖选题、扫榜、拆文、长短篇连载、审稿、去 AI 味、番茄建书资料与封面提示词。

## 独立 Profile 按需加载

想让默认 `web` 环境保持原样，可把插件装进独立的 `story` profile：

```bash
npx -y --package pnpm@11.7.0 --package @deepseek-ai/dsh@0.2.2-rc.5 dsh plugin --profile story add @oh-story/dsh@0.1.29
```

将 `~/.dsh/profiles/story/package.json` 的 `bundles` 字段设为 `["@deepseek-ai/dsh-base", "@deepseek-ai/dsh-web-app", "@oh-story/dsh"]`（与根 README 的 JSON 片段一致），之后即可用 `npx -y @deepseek-ai/dsh@0.2.2-rc.5 --profile story --port 3081` 单独启动创作工作台。

## 常见问题与升级说明

- **安装报 `pnpm not found on PATH`，或要求认证 / 端口冲突**：执行上方带 `--package pnpm@11.7.0` 的完整安装命令；提示需要认证时打开终端打印的完整 `?token=...` 链接，端口 `3080` 被占用可改用 `web --port 3081`。
- **看不到工作台标签或技能未生效**：打开已有作品目录即可自动展开工作台；从空目录新建作品时，请确认当前会话模式支持加载技能（如默认的 `Standard` 或 `PTC`，`Minimal` 模式不加载插件技能），在对话里发 `/story` 写出首个项目文件即可。已收起的工作台可点会话角落的「创作工作台」恢复；空白会话的入门引导可点右上角「关闭欢迎引导」，或在「插件 → `@oh-story/dsh`」随时开关。若本机 `~/.agents/skills` 装过同名 Skill，启动前设 `DSH_AGENTS_HOME=~/.dsh-agents` 即可使用插件内置版本。

---

本项目为独立开源社区插件，与 DeepSeek 官方无隶属、合作或背书关系；DeepSeek Harness 名称与相关品牌标识归其权利人所有。 · [MIT License](LICENSE)
