# 技术可行性验证

| 项目 | 验证结果 |
| --- | --- |
| GitLab.com Rapid Diffs | 访问公开 `gitlab-org/gitlab!150000`，默认页面和 `?view=parallel` 均返回 200。两个响应的原生文件分别使用 `text_inline` 和 `text_parallel` 查看器，文件 ID 一致。 |
| 文件清单 | 从 Rapid Diffs 页面读取 `diff_files_endpoint`，实际返回 4 个文件、文件 ID、新旧路径及增删统计。经典 `diffs_metadata.json` 也返回了对应文件和溢出状态。 |
| 完整新旧代码 | 按页面提供的 base/head SHA，通过同源 `/-/raw/<sha>/<path>` 分别读取同一文件，两次均返回 200，长度为 64126 字节且内容哈希不同。 |
| 认证和降级 | 公共环境请求 REST MR versions 返回 401。同源原生元数据和固定 SHA raw 可在该 MR 读取。GitLab 官方支持已登录 Web Session，私有实例和扩展沙箱仍需实机检查。 |
| 原生模式切换 | GitLab 源码确认 Rapid Diffs 的原生模式控件会更换流式 diff 列表。Classic 的前端文档说明可以复用同一份行数据切换。优先点击原生控件，并验证模式切换后当前文件仍可定位。 |
| Chromium 实页回归 | 在公开 MR 内注入构建产物。原生 Split 与 Unified 在同一页面内成功切换，可交互代码区占用 720×372 的视口区域。完整旧版和新版各渲染 1278 行。 |
| ScriptCat 更新 | 上游源码同时识别 `@updateURL` 和 `@downloadURL`，默认更新时保留脚本设置中单独保存的匹配规则。Android Edge 上的安装、GitHub 重定向和保留设置需要一次实际跨版本升级验证。 |

## 决策

- 采用原生 DOM 保留评审交互。Rapid Diffs 与 Classic 各自读取已识别的页面信息，原生文件列表和 Diff 控件优先。原生模式控件未识别时提供同页 GitLab 原生比较链接。
- 完整代码使用已被当前页面证实的固定 SHA。普通 Diff 使用 base/head。历史版本从当前页面或明确的版本 ID 读取。历史版本互比及单提交 Diff 在没有明确两端时关闭完整代码功能。
- 自建域名由匹配设置明确授权。支持限制到一个实例且关闭公共更新的本地打包方式。GitLab 请求同源且只读，超大文件读取设上限。
- 当前验证环境为公开 GitLab 和桌面 Chromium。私有自建 GitLab、Fork 权限、Android Edge + ScriptCat 真机、跨版本更新属于现场验收。

参考 [公开 MR Changes](https://gitlab.com/gitlab-org/gitlab/-/merge_requests/150000/diffs)、[Rapid Diffs](https://docs.gitlab.com/development/fe_guide/rapid_diffs/)、[REST API 认证](https://docs.gitlab.com/api/rest/authentication/)、[ScriptCat 更新实现](https://github.com/scriptscat/scriptcat/blob/main/src/app/service/service_worker/script.ts)。
