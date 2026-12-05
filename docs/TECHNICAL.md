# GitLab Immersive Review — 技术设计文档

> 版本 1.0 · 设计阶段，尚未实现或真机验证 · [产品需求文档](PRD.md)

## 1. 设计原则与范围

KISS、YAGNI、合理 DRY、Native First、最小权限、渐进增强。优先复用 GitLab 原生 Diff、登录会话及 API；仅为完整新旧代码增加只读渲染能力。模块化维护源代码，最终打包为一个用户脚本。不得为尚未出现的需求建立通用多平台框架。

## 2. 技术选型

| 技术 | 用途 |
|---|---|
| TypeScript | 类型安全及业务逻辑 |
| 原生 DOM API | 页面增强及交互 |
| CSS | Flex/Grid、响应式、主题 |
| Vite + vite-plugin-monkey | 用户脚本开发与单文件构建 |
| GitLab 原生高亮 / Highlight.js | 代码高亮 |
| Fetch API | 同源只读网络请求 |
| GM_getValue / GM_setValue | 配置存储 |
| pnpm | 包管理、锁定依赖 |
| TypeScript Compiler、ESLint | 类型和代码检查 |
| Vitest | 单元测试 |
| Playwright | 集成及响应式测试 |
| GitHub Actions / Releases | CI/CD、分发 |
| ScriptCat | 首要运行环境 |
| MIT | 建议许可证，待确认 |

不使用 Vue、React、Element Plus、Pinia、Redux、Tailwind CSS、Axios、Monaco Editor、CodeMirror、数据库、后端、独立浏览器扩展框架。暂不引入 Web Worker、IndexedDB、复杂缓存及虚拟滚动；根据实测瓶颈再决定。

## 3. 整体架构

```mermaid
flowchart TD
    B[Android Edge / Desktop Browser] --> S[ScriptCat]
    S --> U[gitlab-review.user.js]
    U --> L[生命周期与布局]
    U --> N[文件导航与阅读模式]
    U --> C[配置存储]
    L --> G[GitLab 原生页面]
    N --> G
    N --> A[GitLab 同源只读 API]
    H[GitHub Releases] -->|脚本管理器检查更新| S
```

所有阅读功能运行于浏览器；GitHub 仅托管源码、测试、发布脚本，不参与私有 GitLab 数据读取。完整代码模式由脚本渲染，Unified/Split 优先复用原生组件。

## 4. 源码结构

```text
gitlab-immersive-review/
├── .github/workflows/
│   ├── ci.yml
│   └── release.yml
├── docs/
│   ├── PRD.md
│   └── TECHNICAL.md
├── src/
│   ├── main.ts
│   ├── types.ts
│   ├── settings.ts
│   ├── gitlab/
│   │   ├── context.ts
│   │   ├── selectors.ts
│   │   ├── dom.ts
│   │   ├── api.ts
│   │   └── diff.ts
│   ├── features/
│   │   ├── immersive.ts
│   │   ├── layout.ts
│   │   ├── file-tree.ts
│   │   ├── file-navigation.ts
│   │   ├── code-view.ts
│   │   └── toolbar.ts
│   └── styles/
│       ├── base.css
│       ├── immersive.css
│       ├── landscape.css
│       ├── portrait.css
│       └── code-view.css
├── tests/
│   ├── unit/
│   ├── integration/
│   ├── fixtures/
│   └── e2e/
├── package.json
├── pnpm-lock.yaml
├── vite.config.ts
├── vitest.config.ts
├── playwright.config.ts
├── tsconfig.json
├── eslint.config.js
├── README.md
├── CHANGELOG.md
├── LICENSE
└── .gitignore
```

| 模块 | 职责 |
|---|---|
| main.ts | 入口、生命周期与销毁 |
| types.ts | 必要类型定义 |
| settings.ts | 默认值、读取、保存、校验 |
| gitlab/context.ts | 项目、MR、Diff 版本和 SHA |
| gitlab/selectors.ts | 集中维护 GitLab DOM 选择器 |
| gitlab/dom.ts | 原生页面适配、节点定位 |
| gitlab/api.ts | 只读同源 API |
| gitlab/diff.ts | 原生 Unified/Split 切换 |
| features/immersive.ts | 进入、退出、恢复原生页面 |
| features/layout.ts | 横竖屏、文件树可见性 |
| features/file-tree.ts | 变更目录树 |
| features/file-navigation.ts | 文件选择与切换 |
| features/code-view.ts | 四种阅读模式 |
| features/toolbar.ts | 阅读工具栏及设置 |
| styles/ | 样式隔离与响应式 |

目录为建议结构，实际短模块可以合理合并。不引入 DDD、Repository Pattern、依赖注入容器等非必要设计。

## 5. 页面生命周期

```mermaid
flowchart TD
    A[ScriptCat 注入] --> B{支持的 MR Changes 页面?}
    B -->|否| C[不增强页面]
    B -->|是| D[初始化阅读入口与配置]
    D --> E[用户进入沉浸模式]
    E --> F[识别 MR 版本与文件列表]
    F --> G[布局、导航、阅读工具栏]
    G --> H[切换文件/模式/方向]
    H --> G
    G --> I[退出或离开 MR]
    I --> J[恢复原页面并释放资源]
```

- 初始化幂等，不重复创建工具栏或绑定事件。
- 考虑 GitLab 异步渲染及局部导航；监听 URL、必要的 DOM 变化及 matchMedia，不只依赖 DOMContentLoaded。
- MutationObserver 限定范围、避免高频全页面监听及自身更新引发循环。
- 退出或离开 MR 时清理新增节点、状态样式、事件、Observer、未完成请求和 MR 临时缓存。
- 不删除或强行重新挂载 GitLab 原生 Vue 组件；失败时恢复原生布局。
- 任何未提交原生评论或用户状态应尽可能保留，避免自动触发提交行为。

## 6. 核心数据结构

```typescript
export type ViewMode = 'before' | 'after' | 'unified' | 'split';

export interface MergeRequestContext {
  projectId: string;
  projectPath: string;
  mergeRequestIid: number;
  sourceProjectId: string;
  targetProjectId: string;
  diffVersionId: number;
  baseSha: string;
  startSha: string;
  headSha: string;
}

export type FileStatus = 'modified' | 'added' | 'deleted' | 'renamed';

export interface ChangedFile {
  oldPath: string;
  newPath: string;
  status: FileStatus;
  additions?: number;
  deletions?: number;
  binary?: boolean;
  collapsed?: boolean;
  tooLarge?: boolean;
}

export interface UserSettings {
  viewMode: ViewMode;
  fontSize: number;
  wordWrap: boolean;
  showLineNumbers: boolean;
  sidebarVisible: boolean;
  sidebarWidth: number;
  portraitSelectorPosition: 'top' | 'bottom';
  autoEnterImmersive: boolean;
}

export const DEFAULT_SETTINGS: UserSettings = {
  viewMode: 'unified',
  fontSize: 13,
  wordWrap: false,
  showLineNumbers: true,
  sidebarVisible: true,
  sidebarWidth: 180,
  portraitSelectorPosition: 'bottom',
  autoEnterImmersive: false,
};

export interface ReviewState {
  immersive: boolean;
  context: MergeRequestContext | null;
  files: ChangedFile[];
  selectedFileIndex: number;
  viewMode: ViewMode;
  loading: boolean;
  error: string | null;
}
```

只使用普通 TS 对象与必要更新函数，不引入状态管理库。源项目或历史版本不可获取时不得伪造上下文；必要时将相应类型设为可空或扩展实际比较 SHA。新增/删除行数未知时不展示。

## 7. GitLab 数据获取

### 7.1 原则

变更清单和合并／左右 Diff 继续复用 GitLab 原生数据和控件。完整代码优先使用 REST API 确认比较两端的固定提交和读取文件，按需读取当前文件。

### 7.2 认证

使用浏览器已登录 GitLab 的 Session Cookie，同源 Fetch，不主动读取 Cookie、不要求额外 PAT。

```typescript
const response = await fetch(url, {
  method: 'GET',
  credentials: 'same-origin',
  redirect: 'manual',
  signal: abortController.signal,
});
```

GitLab REST API 支持 Web 登录 Session Cookie。浏览器只向当前实例发送同源 GET，脚本不跟随重定向，避免向外站发请求或把登录页面显示为源文件。API Raw 遇到重定向时，可重新请求已知的同源原生 Raw 地址。自建实例和 Android Edge + ScriptCat 的登录会话需要现场验收。

### 7.3 API（以 GitLab API v4 为基础）

| 功能 | GET 路径（相对于 API v4 根路径） |
|---|---|
| MR 信息 | /projects/:id/merge_requests/:iid |
| Diff 版本列表 | /projects/:id/merge_requests/:iid/versions |
| 指定 Diff 版本 | /projects/:id/merge_requests/:iid/versions/:version_id |
| 当前 MR 变更文件 | /projects/:id/merge_requests/:iid/diffs |
| 完整文件原文 | /projects/:id/repository/files/:file_path/raw?ref=:sha |

普通最新 MR 从 `detail.diff_refs` 读取 `base_sha` 和 `head_sha`。页面已选定历史版本时，使用版本 ID 请求 `base_commit_sha` 和 `head_commit_sha`。若页面的版本信息与最新详情冲突，使用已选定版本或原生精确 SHA。历史互比、单提交、Merge Head 和 Context Commits 只采用能证明当前比较的原生信息。无法确认两端时提示用户。

REST 不可用时，先读取匹配当前比较的原生页面版本信息，再使用原生 Diff 文件的精确 SHA。原生列表截断时显示不完整提示。普通 MR 的旧版从目标项目读取 `old_path`，新版在 Fork MR 中优先从源项目读取 `new_path`。每个项目优先使用 API Raw，再尝试同源原生 Raw。切换项目或接口时保留同一 SHA 和路径。

### 7.4 地址识别

支持多级 Namespace、私有域名和子路径部署；依据真实 GitLab 应用根路径拼接 API，不盲目假设域名根目录。

```text
https://gitlab.com/group/project/-/merge_requests/128/diffs
https://gitlab.example.com/group/project/-/merge_requests/128/diffs
https://git.example.com/team/backend/erp/-/merge_requests/128/diffs
https://git.example.com/gitlab/team/erp/-/merge_requests/128/diffs
```

正确 URL 编码项目路径、文件路径和 ref 参数；只在被用户授权的域名及支持的 MR 页面执行。

## 8. 四种阅读模式

### 8.1 版本语义

```mermaid
flowchart LR
    B[Base SHA 共同祖先] --> T1[目标分支提交]
    T1 --> S[Start SHA 当时目标分支 HEAD]
    B --> F1[源分支提交]
    F1 --> H[Head SHA 当前 Diff 版本源分支 HEAD]
```

| 字段 | 普通 MR Diff 语义 |
|---|---|
| base_commit_sha | 合并基准 |
| start_commit_sha | 创建 Diff 版本时的目标分支 HEAD |
| head_commit_sha | 该 Diff 版本对应源分支 HEAD |

普通 MR 的 Before 使用 baseSha，After 使用 headSha。不要使用可变分支名代替准确 commit。历史版本之间比较则以 GitLab 当前实际比较的两端 SHA 为准，不能正确识别时显示不支持，不读取错误版本。

### 8.2 Before

使用 baseSha + oldPath，在包含该 commit 的项目中读取完整原文件。普通同项目 MR 直接读取；Fork MR 根据 commit 可访问性及实际项目确定，不盲目跨项目猜测。

### 8.3 After

使用 headSha + newPath，优先从源项目读取准确 commit 的完整文件。源项目删除或不可访问时，仅在能确定准确 commit 且有权限的情况下使用 GitLab 提供的可访问引用，否则提示失败。

### 8.4 Unified

复用 GitLab 原生合并 Diff、行号、语法高亮及上下文展开功能。控制当前文件定位、布局和非必要元素，不自行实现 Diff 算法。

### 8.5 Split

复用 GitLab 原生左右 Diff 模式与行对齐，不自行实现行匹配。保持纵向同步；允许横向滚动或换行。若原生模式切换必须刷新，尽可能临时保存当前文件及模式并恢复，不承诺所有版本无刷新。此例外应在 POC 后明确兼容性。

### 8.6 特殊文件

| 类型 | Before | After |
|---|---|---|
| 修改 | 正常显示 | 正常显示 |
| 新增 | 明确提示不存在 | 正常显示 |
| 删除 | 正常显示 | 明确提示不存在 |
| 重命名 | oldPath | newPath |
| 二进制 | 提示不支持文本 | 同左 |
| 图片 | 使用原生查看 | 同左 |
| Submodule | 引用信息或原生查看 | 同左 |
| 超大文件 | 提示及原生入口 | 同左 |
| LFS | 不自动下载大型对象 | 同左 |

权限失败与文件不存在必须区分；GitLab 可能以 404 隐藏无权限资源，因此仅根据明确新增/删除状态判断对应版本不存在，其他 404 提示不可用或无权限。

## 9. 代码高亮及安全渲染

Diff 模式使用 GitLab 原生高亮。完整代码优先复用可靠的原生展示能力；否则选用 Highlight.js 按需打包语言，不引入完整编辑器。

首版重点语言：Python、JavaScript、TypeScript、Vue/HTML、CSS/SCSS、JSON、YAML、SQL、Shell、Markdown、XML、Dockerfile。Vue SFC 可先采用 HTML/XML 及适用嵌入语言规则，精细高亮效果以实测为准。无法识别或高亮失败时降级纯文本。

保留原始缩进、空行和行号；不可执行代码或 Markdown HTML。用户源代码使用 textContent 或经过安全转义的可信高亮渲染结果。不从 CDN 动态加载脚本。

## 10. 响应式布局

### 10.1 逻辑 DOM

```html
<div class="gir-container">
  <div class="gir-toolbar"><!-- 模式、设置、退出 --></div>
  <div class="gir-workspace">
    <aside class="gir-sidebar"><!-- 文件树 --></aside>
    <main class="gir-code-view"><!-- 阅读区 --></main>
  </div>
  <div class="gir-file-selector"><!-- 竖屏选择器 --></div>
</div>
```

逻辑结构并非要求移动 GitLab 原生 Vue 节点。优先 CSS 调整原生布局，仅对新增阅读区使用自建 DOM。

### 10.2 CSS 示例

```css
.gir-container {
  display: flex;
  flex-direction: column;
  height: 100vh;
  height: 100dvh;
  overflow: hidden;
}
.gir-workspace {
  display: flex;
  flex: 1;
  min-height: 0;
  min-width: 0;
}
.gir-sidebar {
  flex-shrink: 0;
  width: var(--gir-sidebar-width, 180px);
  overflow: auto;
}
.gir-code-view {
  flex: 1;
  min-width: 0;
  min-height: 0;
  overflow: auto;
}
.gir-sidebar[hidden] { display: none; }
.gir-file-selector {
  padding-bottom: env(safe-area-inset-bottom, 0px);
}
@media (orientation: portrait) {
  .gir-sidebar { display: none; }
}
@media (orientation: landscape) {
  .gir-file-selector { display: none; }
}
```

支持顶部/底部选择器布局、窄横屏自动收起文件树及动态视口变化。工具栏紧凑但触控可达。原生代码区域自动换行需根据实际 DOM 验证，避免破坏 Split 行对齐。

### 10.3 样式隔离与恢复

统一 gir- 前缀，如 gir-active、gir-toolbar、gir-sidebar、gir-code-view、gir-file-selector、gir-settings、gir-wrap-enabled。影响原生页面的规则限定 body.gir-active 或明确作用域，避免全局覆盖。

```css
body.gir-active .gitlab-element {
  display: none;
}
```

gitlab-element 是待验证的示意选择器。退出移除状态类及自建节点，不删除原生组件。

### 10.4 主题

跟随 GitLab 实际生效主题，尽量复用原生颜色变量。必要时维护少量 --gir-background、--gir-text-color、--gir-border-color、--gir-diff-added、--gir-diff-removed、--gir-font-size 变量。无需独立主题管理系统。

## 11. 文件导航

优先用当前 Diff 版本 API 建立文件列表，结合原生 DOM 定位和原生延迟加载。将路径拆分为目录树，使用原生 DOM，不引入 Tree 组件。

```text
backend/
├── inventory/
│   ├── models.py
│   └── services.py
└── orders/
    └── views.py
frontend/
├── api/
│   └── inventory.ts
└── views/
    └── index.vue
```

横屏树和竖屏面板共用数据、顺序和选择函数。

```mermaid
flowchart TD
    A[选择文件] --> B[更新选中文件]
    B --> C{当前模式}
    C -->|Before| D[读取旧文件]
    C -->|After| E[读取新文件]
    C -->|Unified| F[定位原生合并 Diff]
    C -->|Split| G[定位原生左右 Diff]
    D --> H[更新阅读区]
    E --> H
    F --> H
    G --> H
    H --> I[更新文件导航状态]
```

快速切换文件、模式、MR 或退出时通过 AbortController 取消旧请求；同时校验请求对应 MR、版本、文件和模式，防止过期响应覆盖新状态。

## 12. 配置与临时缓存

```typescript
const storedSettings = GM_getValue('gir.settings', DEFAULT_SETTINGS);
const settings = { ...DEFAULT_SETTINGS, ...storedSettings };
GM_setValue('gir.settings', settings);
```

读取时合并默认值并校验字段类型、范围和枚举。无须配置迁移框架。

| 数据 | 存储 |
|---|---|
| 字体、换行、模式、行号、树状态与宽度、选择器位置、自动进入 | GM Storage |
| 当前 MR 版本与文件列表 | 内存 |
| 当前文件内容 | 有限会话内存缓存 |
| 阅读位置 | 内存或必要的临时 Session Storage，不存代码 |
| Cookie / Token | 不存储 |

缓存键包含 GitLab 实例、项目、MR、实际 SHA、文件路径；离开 MR 清理。脚本更新应保持 name/namespace 和配置键稳定。跨设备同步交给脚本管理器，不自行实现。

## 13. 性能

| 项目 | 策略/初始目标 |
|---|---|
| 脚本体积 | 尽量 300 KB 以内 |
| 布局切换 | 100ms 级别 |
| 缓存命中文件切换 | 100ms 级别 |
| 文件加载 | 按需读取，不预读整个仓库 |
| 单个文本文件 | 初始显示上限 1 MiB，测试后调整 |
| 代码缓存 | 总量受限，离开 MR 清理 |
| 原生 Diff | 复用 GitLab 分页、延迟加载 |
| 高亮 | 仅对当前文件处理 |
| 空闲 | 无高频轮询 |
| DOM 监听 | 限定范围，避免重复构建 |
| 屏幕旋转 | 不刷新页面 |

限制应考虑内容长度未知的情况，避免先无限制下载大型文件。上述均是建议目标，不是已测结果。首版不预设复杂优化，基于真机测量调整。

## 14. 异常与降级

| 情况 | 处理 |
|---|---|
| DOM 变化 | 禁用受影响增强功能并保留原生页面 |
| 401 / 登录跳转 | 提示接口需要登录或响应跳转 |
| 403 | 权限不足 |
| 404 | 文件、版本不可用或无权限 |
| 429 | 提示受限，尊重 Retry-After，避免连续重试 |
| 5xx / 网络异常 | 文件接口可尝试同源 Raw，全部失败时显示错误并允许重试 |
| JSON 响应异常或接口不可用 | 尝试可确认版本的原生来源，仍失败时提示格式、接口或版本问题 |
| 文件读取失败 | 原生查看入口 |
| 高亮失败 | 纯文本 |
| 比较 SHA 不明确 | 禁止显示可能错误的新旧代码 |
| 文件列表截断 | 明确提示不完整 |
| 初始化失败 | 自动清理并恢复原生布局 |
| 更新后不兼容 | 可退出/禁用脚本，原生页面仍可用 |

浏览器 Console 记录请求路径、状态、比较版本、SHA 和采用的数据来源。日志不包含请求查询串、响应正文、Cookie 或 Token。

## 15. 安全与隐私

- 最小权限，仅当前授权 GitLab 实例的必要同源 GET 请求。
- 不上传源代码、路径、项目名称或用户数据；无遥测、第三方代码服务及动态远程依赖。
- 不读取、导出或存储登录 Cookie，不需要 GM_cookie、GM_xmlhttpRequest、@connect *。
- 对源代码进行安全文本渲染，不直接把不可信内容赋给 innerHTML，不 eval、不执行仓库代码或加载代码引用的外部资源。
- 不调用评论、审批、合并等写 API；用户可通过原生 GitLab 操作。
- 公开版本默认匹配 GitLab.com；自建实例由脚本管理器支持的自定义匹配规则或针对该域名的构建配置授权。不默认申请所有站点权限。
- 私有域名不写入公开仓库或公开产物；不得将真实私有代码、Cookie、Token 放进测试 fixtures。
- 锁定依赖、审查依赖变更、保护主分支和发布权限；更新产物与源代码及版本对应。
- 重点验证自定义域名规则升级后保留；如果管理器不支持，设计明确的私有构建/更新方案，不以扩大权限解决。

## 16. 工程化构建

### 16.1 初始化及命令

```bash
pnpm create monkey
# 选择 vanilla-ts 模板（以实际模板版本为准）
pnpm install
pnpm dev
pnpm typecheck
pnpm lint
pnpm test
pnpm test:e2e
pnpm build
```

package.json scripts 统一管理命令。

### 16.2 Vite 配置示例

```typescript
import { defineConfig } from 'vite';
import monkey from 'vite-plugin-monkey';
import pkg from './package.json';

const repository =
  'https://github.com/gaolujie1989/gitlab-immersive-review';
const releaseUrl = repository + '/releases/latest/download';

export default defineConfig({
  plugins: [
    monkey({
      entry: 'src/main.ts',
      userscript: {
        name: 'GitLab Immersive Review',
        namespace: repository,
        version: pkg.version,
        description: 'Immersive GitLab code review for mobile devices',
        match: ['https://gitlab.com/*'],
        'run-at': 'document-idle',
        grant: ['GM_getValue', 'GM_setValue'],
        homepageURL: repository,
        supportURL: repository + '/issues',
        updateURL: releaseUrl + '/gitlab-review.meta.js',
        downloadURL: releaseUrl + '/gitlab-review.user.js',
        license: 'MIT',
      },
      build: {
        fileName: 'gitlab-review.user.js',
        metaFileName: 'gitlab-review.meta.js',
      },
    }),
  ],
});
```

此为建议示例，插件具体版本配置 API 需验证。自建 GitLab 域名通过用户授权配置或私有构建注入；不要把真实域名提交公开仓库。MIT 为建议而非既定许可。

### 16.3 产物

```text
dist/
├── gitlab-review.user.js
└── gitlab-review.meta.js
```

user.js 包含所有运行所需 JavaScript、CSS、必要依赖，单文件可安装。meta.js 仅用于轻量更新检查，不是额外运行时依赖。

## 17. 安装与更新

### 17.1 元数据示例

```javascript
// ==UserScript==
// @name         GitLab Immersive Review
// @namespace    https://github.com/gaolujie1989/gitlab-immersive-review
// @version      0.1.0
// @description  GitLab 移动端沉浸式代码阅读
// @match        https://gitlab.com/*
// @run-at       document-idle
// @grant        GM_getValue
// @grant        GM_setValue
// @homepageURL  https://github.com/gaolujie1989/gitlab-immersive-review
// @updateURL    https://github.com/gaolujie1989/gitlab-immersive-review/releases/latest/download/gitlab-review.meta.js
// @downloadURL  https://github.com/gaolujie1989/gitlab-immersive-review/releases/latest/download/gitlab-review.user.js
// @license      MIT
// ==/UserScript==
```

构建自动生成版本元数据。以上链接为未来发布约定，当前不代表已有 Release。

### 17.2 首次安装

1. Android Edge 安装 ScriptCat。
2. 打开 GitHub Release 的 user.js 附件。
3. ScriptCat 识别并安装脚本。
4. 为自建 GitLab 配置经验证的域名匹配规则。
5. 打开 MR Changes 页面，点击沉浸模式入口。

### 17.3 标准自动更新

```mermaid
flowchart TD
    A[已安装 0.1.0] --> B[ScriptCat 检查 updateURL]
    B --> C{meta.js 的 version 更新?}
    C -->|否| D[继续使用旧版本]
    C -->|是| E[通过 downloadURL 下载 user.js]
    E --> F[脚本管理器安装更新并保留配置]
```

@version 比较版本，@updateURL 检查元数据，@downloadURL 下载新脚本。GitHub /releases/latest/download/asset-name 提供稳定正式版本入口。不自行轮询或下载执行远程代码。

注意：普通脚本是否静默、检查频率、Android 后台限制、GitHub 重定向及自定义匹配规则保留均需要实际验证。不得承诺浏览器关闭时实时更新。

### 17.4 可选订阅模式

ScriptCat 提供订阅机制，可考虑静默安装与更新，权限变化仍可能需要确认。首版只采用标准 UserScript 更新。

以下为待核对官方实际语法的示意，而非已验证可用产物：

```javascript
// ==UserSubscribe==
// @name         GitLab Immersive Review
// @version      0.1.0
// @scriptUrl    https://github.com/gaolujie1989/gitlab-immersive-review/releases/latest/download/gitlab-review.user.js
// ==/UserSubscribe==
```

可选附件 gitlab-review.user.sub.js，不是首版必需。

## 18. CI/CD

### 18.1 分支与版本

main、feature/*、fix/*，PR 合并；无需复杂 Git Flow。Semantic Versioning：0.1.0 -> 0.1.1 修复；0.1.0 -> 0.2.0 功能；1.0.0 -> 2.0.0 重大不兼容变更。

package.json 版本为唯一来源。发布校验 Git Tag（去掉 v 前缀）= package.json version = UserScript @version。

### 18.2 CI

```mermaid
flowchart TD
    A[PR / Push] --> B[安装锁定依赖]
    B --> C[Typecheck]
    C --> D[Lint]
    D --> E[Unit Test]
    E --> F[Build]
    F --> G[Integration / E2E Test]
    G --> H[CI Passed]
```

CI 必须通过才合并。验证构建产物及元数据、禁止外部运行时依赖。

### 18.3 Release

```mermaid
flowchart TD
    A[更新 package.json 和 CHANGELOG] --> B[PR 合并 main]
    B --> C[Git Tag vX.Y.Z]
    C --> D[GitHub Actions 校验版本]
    D --> E[测试与构建]
    E --> F[上传 user.js 和 meta.js]
    F --> G[发布正式 Release]
    G --> H[ScriptCat 检查更新]
```

先准备完整附件再发布正式 Release，减少元数据与下载文件版本不一致窗口；检查两个稳定 URL 均可访问。预发布不进入默认稳定更新渠道。仅正式 tag 触发发布，普通 PR/main 提交不自动发布。

```bash
git tag v0.1.0
git push origin v0.1.0
```

## 19. 测试

### 19.1 单元测试（Vitest）

URL 解析、多级 Namespace、子路径、项目/文件路径编码、MR IID、Diff 版本与 SHA、文件状态、目录树、导航边界、设置默认值及校验、模式切换、取消旧请求、错误码及降级。

### 19.2 集成测试（Playwright）

使用脱敏 GitLab HTML fixtures 与模拟 API 响应，覆盖进入/退出、原生布局恢复、文件树/导航、四模式、配置持久化、异步渲染、重复初始化、页面路由、资源清理、并发切换、API 错误。检查新增 DOM 不重复，退出不破坏原生状态。禁止提交真实私有数据。

### 19.3 响应式视口

| 场景 | CSS 视口 |
|---|---|
| 小屏手机竖屏 | 360 × 800 |
| 常规手机竖屏 | 393 × 852 |
| 手机横屏 | 800 × 360 |
| 大屏手机横屏 | 900 × 412 |
| 平板竖屏 | 800 × 1280 |
| 平板横屏 | 1280 × 800 |
| 桌面 | 1920 × 1080 |

Playwright 验证布局与交互，不能替代真实 Android Edge + ScriptCat 测试。

### 19.4 真机验收

实际自建 GitLab + Android Edge + ScriptCat 验证安装、四种模式与版本准确性、历史/Fork、横竖屏、文件导航、字号/换行、主题、页面恢复、脚本升级及设置保留。测试脚本禁用、网络错误、权限不足后原生页面可用。

## 20. 开发阶段

| 阶段 | 内容及退出条件 |
|---|---|
| 0：POC | 真机注入、DOM 识别、原生 Diff 切换、Session API、完整新旧文件、自动更新与私有域名匹配验证；明确技术阻塞 |
| 1：沉浸布局 | 进入/退出、隐藏导航、横竖屏、紧凑工具栏；原生页面可靠恢复 |
| 2：文件导航 | 版本对应文件列表、横屏树、竖屏选择器、上一/下一文件；处理截断 |
| 3：四种模式 | Before/After/Unified/Split，正确 SHA、特殊文件处理 |
| 4：阅读优化 | 字号、换行、高亮、主题、持久化、异常和性能 |
| 5：发布 | 单元/集成/真机验收、CI、Release、安装更新闭环 |

先验证关键可行性，再逐步开发，不在 POC 前引入复杂的自定义 Diff 渲染体系。

## 21. 验收清单

- [ ] Android Edge + ScriptCat 安装运行；支持实际自建 GitLab，无额外 Token。
- [ ] 非 MR 页面不受影响；沉浸模式一键进入和退出。
- [ ] 横屏左侧树可隐藏；竖屏文件选择器可配置顶部/底部；旋转无需刷新。
- [ ] 代码占满可用区域，支持完整 Before/After 和原生 Unified/Split。
- [ ] 四模式切换保留文件；实际比较 SHA 一致，新增/删除/重命名正确。
- [ ] 文件导航准确，截断提示；上一/下一文件正确。
- [ ] 行号、字体、换行、主题、高亮正确，配置持久化。
- [ ] 异常安全降级，原生页面恢复，评论等原生状态不被破坏。
- [ ] 模块化源码构建单一 user.js，CI 检查及测试通过。
- [ ] 正式 Release 发布附件，ScriptCat 检查并安装升级。
- [ ] 私有匹配规则及配置升级保留，或明确兼容限制和替代安装方式。
- [ ] 无源代码、登录信息外传及额外写操作。

完整产品验收以 [PRD.md](PRD.md) 为准。

## 22. 官方参考

- [ScriptCat 源码](https://github.com/scriptscat/scriptcat)
- [ScriptCat 开发文档](https://docs.scriptcat.org/docs/dev/)
- [ScriptCat 订阅模式](https://docs.scriptcat.org/docs/dev/subscribe/)
- [vite-plugin-monkey](https://github.com/lisonge/vite-plugin-monkey)
- [GitLab Merge Request API](https://docs.gitlab.com/api/merge_requests/)
- [GitLab Repository Files API](https://docs.gitlab.com/api/repository_files/)
- [GitLab REST API Authentication](https://docs.gitlab.com/api/rest/authentication/)
- [Highlight.js](https://github.com/highlightjs/highlight.js)
- [GitHub Release 链接](https://docs.github.com/en/repositories/releasing-projects-on-github/linking-to-releases)
- [Vitest](https://vitest.dev/)
- [Playwright](https://playwright.dev/)

## 23. 未验证事项及决策说明

| 事项 | 重要度 |
|---|---|
| 实际 GitLab 版本、DOM、子路径 | 高 |
| 原生 Unified/Split 模式切换及定位 | 高 |
| ScriptCat 沙箱与登录 Session API | 高 |
| 历史 Diff 比较 SHA、Fork MR | 高 |
| GitHub Release 重定向自动更新 | 高 |
| 私有域名匹配规则升级后保留 | 高 |
| Android Edge 后台更新时机 | 中 |
| 原生 CSS、主题及 Split 换行兼容性 | 中 |
| 体积、延迟、大文件上限 | 中 |

目录、类型、代码及配置片段为设计示例，并非已经运行的实现。许可证、默认字体/树宽、性能指标、工具选型是建议性决策；以 POC 及用户确认调整。

## 24. 最终架构摘要

四种阅读模式、一个可安装脚本、零额外后端。横屏可隐藏左侧树，竖屏顶部/底部选择器。TypeScript + 原生 DOM/CSS，Vite + vite-plugin-monkey，GitLab 原生 Diff + 同源 API，GM Storage，GitHub Actions/Releases，ScriptCat 标准更新。

**只优化代码阅读体验，不重新开发 GitLab。**
