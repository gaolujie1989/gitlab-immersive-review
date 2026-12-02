# 首版开发计划

| 顺序 | 交付 | 验收 |
| --- | --- | --- |
| 1 | 初始化 TypeScript、Vite 用户脚本、pnpm 锁文件和检查命令 | 输出同版本的 user.js 和 meta.js。 |
| 2 | 实现 MR 生命周期、Rapid Diffs 和 Classic 适配、可恢复的沉浸布局 | 非 Changes 页面无入口，退出恢复原生评审，横竖屏旋转保留模式。 |
| 3 | 实现文件清单、折叠目录树、横竖屏导航、原生 Unified/Split | 切换文件保持模式，服务器截断可见，原生 Diff 导航可用。 |
| 4 | 实现固定 SHA 的 Before/After、设置存储和异常处理 | 校验路径和 SHA，覆盖新增、删除、重命名、取消旧请求、二进制和上限。 |
| 5 | 测试、合并和 Action 发布 v0.1.0 | PR 的 CI 通过，标签版本与包及脚本一致，GitHub Release 提供两个附件。 |

首版以 PRD 的 P0 为目标。P1 的拖动调整侧栏和精细阅读位置恢复独立于首版。公开 GitLab 和 Chromium 用于自动验收，私有实例与 ScriptCat 真机用例记录在 POC 和安装说明。
