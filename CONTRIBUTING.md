# 开发与 PR 评审

本仓库独立维护乐跑界面插件，日常开发、测试和打包在 Linux / WSL 中完成。
从 `main` 创建 `feat/*`、`fix/*`、`ci/*` 等分支，通过 PR 合回 `main`。
提交使用 Conventional Commits；一次 PR 说明改动、原因、验证结果和未验证范围。

## 自动检查

`PR Gate` 在目标为 `main` 的 PR、`main` 推送及手动触发时运行。
草稿 PR 也运行 CI；改动提交后取消旧检查，仅保留最新一轮。
文档 PR 同样生成 `gate` 结果，不用路径过滤跳过整个工作流。

`plugin-checks` 使用固定版本及摘要的 actionlint 校验工作流，再执行语法检查、
浏览器探测测试、签名包检查和浏览器合成回归，
保存合成截图 7 天。签名包检查仅使用临时测试密钥，不读取正式私钥。
固定名称的 `gate` 汇总检查；失败、取消或意外跳过都不能判为通过。
测试与打包命令见 README。

## AI 评审

- CodeRabbit：`.coderabbit.yaml` 配置中文评审，非草稿 PR 自动评审，每次推送增量复审，
  不因评审提交数增加而自动暂停。开启正式请求修改和自动批准流程；
  跳过评审不会自动批准，也不允许作者通过批准命令绕过评审。
  关闭自动追加 PR 描述摘要、诗歌及自动分配评审者和标签。
- Codex：根目录 `AGENTS.md` 的 `Code Review Rules` 提供仓库级评审重点，
  覆盖学校行为与隐私、兼容降级与生命周期、签名包与 CI。
- 修复评审发现后推送新提交，核对评审覆盖的提交 SHA；不能把机器人未响应、
  暂停、跳过或旧提交的通过当作当前提交已获批准。
- CI 和 AI 评审均不自动合并或发布插件。合成测试通过不代表真实跑步计分已经验证。

## 首次启用

仓库文件提供评审规则；GitHub App 接入和分支保护需要在服务设置中启用。
这些文件本身不代表远端评审已经生效。

1. 将工作流、模板、`AGENTS.md` 和 `.coderabbit.yaml` 提交到仓库。
   确认 CodeRabbit GitHub App 已获准访问本仓库；组织已安装时，也需确认仓库包含在授权范围内。
2. 在 [Codex 评审设置](https://chatgpt.com/settings/code-review) 中连接并选择本仓库，
   开启仓库的 `Review code / Automatic review`；
   在个人偏好中开启 `Automatic review` 并选择适合的 `Review trigger`。
3. 首次 PR 运行出 `gate` 检查后，在 GitHub 的 `Settings → Rules → Rulesets`
   为 `main` 启用必须通过 PR 合并、必须通过 `gate`、必须解决评审讨论、
   禁止强推和禁止删除。所需人工批准人数按维护者安排设置。
   可导入 `.github/rulesets/main.json`，或由有权限的维护者通过 GitHub API 应用；
   模板不要求额外人工批准人数，合并仍由维护者决定。
   新增工作流不会自动创建分支保护。
   `gate` 只证明当前 PR 中定义的检查已通过；维护者合并前仍需审查
   `.github/workflows`、测试和评审规则的变更，防止检查被删减或绕过。
4. 用一个代表性的 PR 验证：CI 有当前提交的 `gate`，CodeRabbit 有评审，
   Codex 有评审。必要时由维护者在 PR 中发送 `@codex review`
   或 `@coderabbitai full review`，确认机器人覆盖当前 HEAD。

不能将 Codex 或 CodeRabbit 的“已安装”状态等同于本仓库自动评审已开启。
Codex 评审说明见[官方文档](https://developers.openai.com/codex/integrations/github)；
CodeRabbit 配置按[官方 schema](https://coderabbit.ai/integrations/schema.v2.json)维护。
