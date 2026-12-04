# GitLab Immersive Review

GitLab Merge Request 的沉浸式用户脚本。打开 MR 的 **Changes** 页面，点击 **沉浸阅读**。

- 竖屏通过文件选择器切换文件。横屏可展开或隐藏左侧目录树，拖动分隔线可以调整宽度。长文件名单行显示。
- 在完整旧版、完整新版、合并 Diff 和左右 Diff 间切换。Diff 使用 GitLab 原生组件，退出后可以继续使用原生评审。
- 可调字号、自动换行、行号、语法高亮和竖屏文件选择器位置。阅读设置由当前脚本管理器保存。
- 阅读设置默认勾选「隐藏 migrations」和「隐藏 tests」。对应目录默认折叠，目录名及文件名淡化并加删除线，上一项和下一项会跳过这些文件。需要时可展开目录手动打开文件，或取消勾选恢复到切换顺序中。

## 安装

1. 安装 ScriptCat（脚本猫）。
2. 打开 [gitlab-review.user.js](https://github.com/gaolujie1989/gitlab-immersive-review/releases/latest/download/gitlab-review.user.js)，按脚本管理器提示安装。
3. 使用自建 GitLab 时，在脚本猫的脚本设置中找到 **网站匹配 (@match)**，添加实例规则，例如 `https://git.example.com/*`。浏览器扩展的站点访问权限也需要覆盖该实例。子路径实例使用同一规则即可。
4. 打开已登录的 GitLab MR Changes 页面。

公版脚本的初始匹配仅为 `https://gitlab.com/*`。脚本使用浏览器会话对当前 GitLab 发起同源 GET 请求。ScriptCat 通过 GitHub Release 的元数据检查更新。自定义匹配应在脚本设置中添加，便于升级时保留。

如所用管理器无法添加站点匹配，可以运行 `GIR_PRIVATE_ORIGIN=https://git.example.com pnpm build` 并安装 `dist/gitlab-review.user.js`。请从本地文件安装，并在脚本管理器中关闭此脚本的自动检查。后续可从新版本源码重新构建并覆盖安装。

GitLab 无法提供准确比较 SHA 时，完整新旧代码会提示不可用。历史版本与历史版本互比、单提交比较也按此处理。不同 GitLab 版本的原生控件适配及 Android Edge + ScriptCat 的真机验收见 [POC](docs/POC.md)。

## 开发

需要 Node.js 24 和 pnpm 11。

```sh
pnpm install --frozen-lockfile
pnpm typecheck
pnpm lint
pnpm test
pnpm build
pnpm exec playwright install chromium
pnpm test:e2e
```

构建输出 `dist/gitlab-review.user.js` 和 `dist/gitlab-review.meta.js`。合并到 main 后，推送同版本正式标签，如 `v0.1.0`，即可触发发布。也可在相同提交上创建 `release/v0.1.0` 分支，由 Actions 在验证通过后创建标签并发布。两种方式都要求提交已在 main 中，且标签与包及附件版本一致。

[产品需求](docs/PRD.md) · [技术设计](docs/TECHNICAL.md) · [开发计划](docs/DEVELOPMENT_PLAN.md)
