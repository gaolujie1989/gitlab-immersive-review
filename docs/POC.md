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

## 完整代码修复验证

修复前对公开 GitLab.com MR 执行同源 GET 探测。MR 详情和完整文件 REST API 返回 200，旧版和新版的 REST Raw 与各自的原生 Raw 返回内容逐字节相同。在 `gitlab-ui!5038` 中，`base_sha` 与 `start_sha` 不同。匿名请求对应的历史版本 REST API 返回 401，而原生历史 Changes 与文件元数据返回 200。

修复后，在桌面 Chromium 向真实 GitLab Changes 页面注入构建产物。将页面渲染的全部代码行（统一换行后）与各自固定 SHA 的 GitLab 原生 Raw 内容比较，两端均一致。

| 场景 | 公开 MR | SHA 来源 | 旧版／新版行数 |
|---|---|---|---|
| 普通最新比较 | [gitlab-ui!5038](https://gitlab.com/gitlab-org/gitlab-ui/-/merge_requests/5038/diffs) | MR 详情 API | 174／174 |
| 历史版本 | [版本 1303666549](https://gitlab.com/gitlab-org/gitlab-ui/-/merge_requests/5038/diffs?diff_id=1303666549) | REST 401 后使用原生页面版本 | 174／174 |
| 历史版本互比 | [版本 1306468236 与上一次推送](https://gitlab.com/gitlab-org/gitlab-ui/-/merge_requests/5038/diffs?diff_id=1306468236&start_sha=d50fc5eedad4146a6a073db33361d15beae479e6) | 当前比较的原生文件 Diff | 98／103 |
| 单提交 | [提交 d50fc5ee](https://gitlab.com/gitlab-org/gitlab-ui/-/merge_requests/5038/diffs?commit_id=d50fc5eedad4146a6a073db33361d15beae479e6) | GitLab 原生提交数据 | 174／174 |
| Fork MR | [gitlab-ui!5174](https://gitlab.com/gitlab-org/gitlab-ui/-/merge_requests/5174/diffs) | MR 详情 API，旧版读取目标项目 7071551，新版读取 Fork 25183850 | 527／527 |

公开实例的 Classic 元数据和批次接口也返回 200，批次中可读取 `diff_refs`。Classic 页面渲染、REST 版本接口成功分支、Raw 降级、重定向拦截、权限错误和快速切换由 Playwright 受控场景覆盖。私有自建 GitLab 登录态、实际子路径部署、私有 Fork 权限和 Android Edge + ScriptCat 仍待现场验证。

### 自建实例和 Android 验收

1. 从 PR 的 CI 产物取 `gitlab-review.user.js`，在 ScriptCat 安装后确认包含自建 GitLab 的匹配规则。使用当前 GitLab 浏览器登录状态。
2. 打开之前失败的私有 MR 的 Changes，选同一个普通修改文件，分别打开旧版和新版。核对 Console 的比较来源及 SHA，并用 GitLab 原生界面在对应固定提交打开同一文件，确认未修改的代码行也在。
3. 切换到历史版本再次核对。若有私有 Fork MR，验证新版来自源项目，旧版来自目标项目。另选新增、删除和重命名各一项，检查空侧提示和新旧路径。
4. Android Edge + ScriptCat 上快速切换文件和阅读模式，再旋转屏幕检查选中的文件与内容。若失败，保留 Console 的比较来源、请求路径、HTTP 状态和 SHA。
