import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';

const origin = 'https://git.example';
const merge = '/gitlab/group/repo/-/merge_requests/7';
const base = 'a'.repeat(40);
const head = 'b'.repeat(40);
const start = 'c'.repeat(40);
const historicalHead = 'd'.repeat(40);
const api = '/gitlab/api/v4/projects/';
const detailPath = api + 'group%2Frepo/merge_requests/7';
const bundle = readFileSync('dist/gitlab-review.user.js', 'utf8');
interface DiffRow {
  file_hash: string;
  old_path: string;
  new_path: string;
  added_lines?: number;
  removed_lines?: number;
  new_file?: boolean;
  deleted_file?: boolean;
  renamed_file?: boolean;
}

const rows: DiffRow[] = [
  { file_hash: 'modified', old_path: 'src/a.ts', new_path: 'src/a.ts', added_lines: 1, removed_lines: 1 },
  { file_hash: 'added', old_path: 'src/add.ts', new_path: 'src/add.ts', new_file: true },
  { file_hash: 'deleted', old_path: 'docs/very-long-file-name-that-must-stay-on-one-line-in-the-tree.md',
    new_path: 'docs/very-long-file-name-that-must-stay-on-one-line-in-the-tree.md', deleted_file: true },
  { file_hash: 'rename', old_path: 'src/old.ts', new_path: 'src/new.ts', renamed_file: true },
];
const app = {
  mr_path: merge, diff_files_endpoint: merge + '/diff_files_metadata?diff_id=21',
  diff_view_type: 'inline', source_project_default_url: origin + '/gitlab/group/repo.git',
  versions: { source_versions: [{ id: 21, base_sha: base, head_sha: head, selected: true, latest: true }],
    target_versions: [{ id: 21, selected: true, is_base: true }] },
};

async function setup(page: Page, search = '', options: {
  truncated?: boolean; classic?: boolean; nativeRefs?: boolean; files?: DiffRow[];
  minimal?: boolean; rapidApp?: object; fork?: boolean;
} = {}) {
  const changedFiles = options.files ?? rows;
  const requests: string[] = [];
  await page.addInitScript(() => {
    Object.assign(window, {
      GM_getValue: (key: string) => JSON.parse(localStorage.getItem(key) ?? 'null'),
      GM_setValue: (key: string, value: unknown) => localStorage.setItem(key, JSON.stringify(value)),
      GM_addStyle: (css: string) => {
        const style = document.createElement('style');
        style.textContent = css;
        document.head.append(style);
      },
    });
  });
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    requests.push(url.pathname);
    const nativeRefs = { base_sha: base, head_sha: head, start_sha: start };
    if (url.pathname === merge + '/diffs' || url.pathname === merge) {
      const root = options.classic
        ? '<div id="diffs" class="diffs tab-pane">' + (options.nativeRefs
          ? '<div id="js-diffs-app" data-endpoint-batch="' + merge + '/diffs_batch.json?diff_head=true"></div>'
          : '')
        : '<article class="rd-app" data-rapid-diffs data-app-data=\'' + JSON.stringify(options.rapidApp ??
          (options.nativeRefs || options.minimal ? { ...app, mr_path: undefined, versions: undefined,
            diff_files_endpoint: merge + '/diff_files_metadata' + search } : app)) + '\'>';
      const files = changedFiles.map((file) => {
        const open = options.classic
          ? '<div class="diff-file" id="' + file.file_hash + '" data-path="' + file.new_path + '">'
          : '<diff-file id="' + file.file_hash + '" data-file-data=\'' + JSON.stringify(options.nativeRefs ? { ...file, diff_refs: nativeRefs } : file) + '\'>';
        return open + '<div data-virtual="text_inline"><textarea aria-label="原生评论"></textarea><p>native diff</p></div>'
          + (options.classic ? '</div>' : '</diff-file>');
      }).join('');
      await route.fulfill({ contentType: 'text/html', body: `<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"></head><body
        data-page="projects:merge_requests:diffs" data-project-full-path="group/repo" data-project-id="15">
        <main id="content-body" style="contain: layout; overflow: clip"><header id="original">Native header</header>${root}
        <header class="rd-app-header"><div class="gl-new-dropdown">
        <button class="js-show-diff-settings" aria-controls="pr-menu" aria-expanded="false">Preferences</button>
        <div role="listbox" id="pr-menu" hidden><div role="option" id="item-inline"><button>Inline</button></div>
        <div role="option" id="item-parallel"><button>Side-by-side</button></div></div></div></header>
        ${files}${options.classic ? '</div>' : '</article>'}</main><script>
        const toggle = document.querySelector('.js-show-diff-settings');
        const menu = document.querySelector('#pr-menu');
        toggle.onclick = () => { menu.hidden = !menu.hidden; toggle.setAttribute('aria-expanded', String(!menu.hidden)); };
        menu.addEventListener('click', event => {
          const mode = event.target.closest('[role="option"]').id.replace('item-', '');
          document.querySelectorAll('[data-virtual]').forEach(el => el.dataset.virtual = 'text_' + mode);
          const url = new URL(location.href);
          url.searchParams.set('view', mode);
          history.pushState({}, '', url);
          toggle.click();
        });
        </script></body></html>` });
    } else if (url.pathname.endsWith('/diff_files_metadata') || url.pathname.endsWith('/diffs_metadata.json')) {
      await route.fulfill({ json: { diff_files: changedFiles, real_size: options.truncated ? '1000+' : changedFiles.length,
        context_commits: [], ...(options.minimal ? {} : { merge_request_diff: { version_path: merge + '/diffs?diff_id=21' } }) } });
    } else if (url.pathname.endsWith('/diffs_batch.json')) {
      await route.fulfill(options.nativeRefs ? { json: { diff_files: [{ ...rows[0], diff_refs: nativeRefs }] } }
        : { status: 404, json: {} });
    } else if (options.nativeRefs && url.pathname.includes('/api/v4/')) {
      await route.fulfill({ status: 401, json: {} });
    } else if (url.pathname.endsWith('/versions/21')) {
      await route.fulfill({ json: { id: 21, state: 'collected', base_commit_sha: base,
        start_commit_sha: start, head_commit_sha: historicalHead } });
    } else if (url.pathname.includes('/-/raw/') || url.pathname.endsWith('/raw')) {
      const isOld = url.pathname.includes(base) || url.searchParams.get('ref') === base;
      if (url.pathname.endsWith('/old.ts') || url.pathname.endsWith('%2Fold.ts/raw')) {
        await new Promise((resolve) => setTimeout(resolve, 250));
      }
      await route.fulfill({ contentType: 'text/plain', body: isOld
        ? 'const value = "<script>alert(1)</script>";\n  // old\n'
        : 'const value = 2;\n  // new\n' });
    } else {
      await route.fulfill({ json: { target_project_id: 15, source_project_id: options.fork ? 16 : 15, diff_refs: nativeRefs } });
    }
  });
  await page.goto(origin + merge + '/diffs' + search);
  await page.addScriptTag({ content: bundle });
  return requests;
}

test('native diff modes preserve the node, file selection, and comment text across exit', async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 412 });
  await setup(page);
  const originalForm = page.locator('#modified textarea');
  await originalForm.fill('未发送的评论');
  await page.getByRole('button', { name: '沉浸阅读' }).click();
  await expect(page.getByText('变更文件 (4)')).toBeVisible();
  await expect.poll(() => page.evaluate(() => Boolean(document.elementFromPoint(250, 50)?.closest('.gir-native')))).toBe(true);
  await page.getByRole('button', { name: '左右' }).click();
  await expect(page.locator('#modified [data-virtual]')).toHaveAttribute('data-virtual', 'text_parallel');
  await page.getByRole('button', { name: '下一个文件' }).click();
  await expect(page.getByRole('button', { name: 'add.ts (2/4)' })).toBeVisible();
  await page.getByRole('button', { name: '合并' }).click();
  await expect(page.locator('#added [data-virtual]')).toHaveAttribute('data-virtual', 'text_inline');
  await page.getByRole('button', { name: '退出沉浸式阅读' }).click();
  await expect(originalForm).toHaveValue('未发送的评论');
  await expect(page.locator('.gir-native')).toHaveCount(0);
  await expect(page.locator('#original')).toBeVisible();
});

test('source modes use immutable revisions and support portrait, special states, and settings', async ({ page }) => {
  await page.setViewportSize({ width: 393, height: 852 });
  const requests = await setup(page, '', { truncated: true });
  await page.getByRole('button', { name: '沉浸阅读' }).click();
  await page.getByRole('button', { name: '旧版' }).click();
  await expect(page.locator('.gir-source')).toContainText('// old');
  await expect(page.locator('.gir-source script')).toHaveCount(0);
  await expect(page.locator('.gir-source .hljs-keyword')).toHaveText('const');
  await page.getByRole('button', { name: 'a.ts (1/4)' }).click();
  await expect(page.getByText('GitLab 只提供了部分文件')).toBeVisible();
  await page.locator('.gir-panel').getByRole('button', { name: /add\.ts/ }).click();
  await expect(page.getByText('新增文件没有旧版。')).toBeVisible();
  await page.getByRole('button', { name: '新版' }).click();
  await expect(page.locator('.gir-source')).toContainText('// new');
  await page.getByRole('button', { name: '下一个文件' }).click();
  await expect(page.getByText('删除文件没有新版。')).toBeVisible();
  await page.getByRole('button', { name: '下一个文件' }).click();
  await expect(page.locator('.gir-source')).toContainText('// new');
  await page.getByRole('button', { name: '旧版' }).click();
  await page.getByRole('button', { name: '新版' }).click();
  await expect(page.locator('.gir-source')).toContainText('// new');
  expect(requests).toContain(api + '15/repository/files/src%2Fa.ts/raw');
  expect(requests).toContain(api + '15/repository/files/src%2Fadd.ts/raw');
  expect(requests).toContain(api + '15/repository/files/src%2Fnew.ts/raw');
  await page.getByRole('button', { name: '阅读设置' }).click();
  await page.getByLabel('自动换行').check();
  await page.getByLabel('行号').uncheck();
  await page.getByLabel('竖屏文件选择器').selectOption('top');
  await expect(page.locator('.gir-shell')).toHaveAttribute('data-selector', 'top');
  await page.getByRole('button', { name: '阅读设置' }).click();
  await page.setViewportSize({ width: 800, height: 360 });
  await expect(page.locator('.gir-panel')).toBeVisible();
  await expect(page.locator('.gir-code')).toHaveCSS('left', '180px');
  await page.getByRole('button', { name: '切换文件树' }).click();
  await expect(page.locator('.gir-code')).toHaveCSS('left', '0px');
  await expect(page.getByRole('button', { name: '新版' })).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('gir.settings')!))).toMatchObject({
    wrap: true, lineNumbers: false, selectorPosition: 'top', sidebar: false, mode: 'after',
  });
});

for (const classic of [true, false]) {
  const layout = classic ? 'Classic' : 'Rapid';
  test(layout + ' latest MR uses detail diff_refs with sparse native metadata', async ({ page }) => {
    const requests = await setup(page, '', { classic, minimal: true, fork: true });
    await page.getByRole('button', { name: '沉浸阅读' }).click();
    const before = page.waitForRequest((request) => request.url().includes('/repository/files/'));
    await page.getByRole('button', { name: '旧版' }).click();
    expect((await before).url()).toBe(origin + api + '15/repository/files/src%2Fa.ts/raw?ref=' + base + '&lfs=false');
    await expect(page.locator('.gir-source')).toContainText('// old');
    const after = page.waitForRequest((request) => request.url().includes('/repository/files/'));
    await page.getByRole('button', { name: '新版' }).click();
    expect((await after).url()).toBe(origin + api + '16/repository/files/src%2Fa.ts/raw?ref=' + head + '&lfs=false');
    await expect(page.locator('.gir-source')).toContainText('// new');
    expect(requests.some((path) => path.includes('/versions/') || path.includes('/diffs_batch'))).toBe(false);
  });

  test(layout + ' historical version uses its own REST SHAs', async ({ page }) => {
    const requests = await setup(page, '?diff_id=21', { classic, minimal: true });
    await page.getByRole('button', { name: '沉浸阅读' }).click();
    await page.getByRole('button', { name: '旧版' }).click();
    await expect(page.locator('.gir-source')).toContainText('// old');
    const after = page.waitForRequest((request) => request.url().includes('/repository/files/'));
    await page.getByRole('button', { name: '新版' }).click();
    expect(new URL((await after).url()).searchParams.get('ref')).toBe(historicalHead);
    await expect(page.locator('.gir-source')).toContainText('// new');
    expect(requests).toContain(detailPath + '/versions/21');
  });
}

test('Rapid uses the native refs for a confirmed cross-version comparison', async ({ page }) => {
  const search = '?diff_id=21&start_sha=' + base;
  const requests = await setup(page, search, { nativeRefs: true, rapidApp: {
    ...app, diff_files_endpoint: merge + '/diff_files_metadata' + search,
    versions: { source_versions: app.versions.source_versions, target_versions: [{ selected: true, is_base: false }] },
  } });
  const before = page.waitForRequest('**/-/raw/' + base + '/src/a.ts?lfs=false');
  await page.getByRole('button', { name: '沉浸阅读' }).click();
  await page.getByRole('button', { name: '旧版' }).click();
  await expect(page.locator('.gir-source')).toContainText('// old');
  await before;
  expect(requests.some((path) => path.includes('/versions/'))).toBe(false);
});

test('Merge Head with no native refs never uses the latest regular MR revisions', async ({ page }) => {
  await setup(page, '', { rapidApp: { ...app, versions: {
    ...app.versions, target_versions: [{ selected: true, is_merge_head: true }],
  } } });
  const files: string[] = [];
  page.on('request', (request) => {
    if (request.url().includes('/raw')) files.push(request.url());
  });
  await page.getByRole('button', { name: '沉浸阅读' }).click();
  await page.getByRole('button', { name: '新版' }).click();
  await expect(page.getByText('当前比较方式暂不支持完整代码')).toBeVisible();
  expect(files).toEqual([]);
});

test('reports an incompatible detail response when the page provides no revisions', async ({ page }) => {
  await setup(page, '', { minimal: true });
  await page.route(origin + detailPath, (route) => route.fulfill({ json: [] }));
  await page.getByRole('button', { name: '沉浸阅读' }).click();
  await page.getByRole('button', { name: '旧版' }).click();
  await expect(page.getByText('GitLab 接口返回的数据格式不兼容')).toBeVisible();
});

test('reports missing SHAs when the detail API has not prepared diff refs', async ({ page }) => {
  await setup(page, '', { minimal: true });
  await page.route(origin + detailPath, (route) => route.fulfill({ json: { diff_refs: {} } }));
  await page.getByRole('button', { name: '沉浸阅读' }).click();
  await page.getByRole('button', { name: '旧版' }).click();
  await expect(page.getByText('无法确认当前比较版本的提交 SHA。')).toBeVisible();
});

test('a redirected raw API can fall back to the same-origin native raw URL', async ({ page }) => {
  await setup(page);
  const outbound: string[] = [];
  page.on('request', (request) => {
    if (new URL(request.url()).origin !== origin) outbound.push(request.url());
  });
  await page.route('**/repository/files/**', (route) => route.fulfill({
    status: 302, headers: { location: 'https://external.example/sign-in' },
  }));
  const native = page.waitForRequest('**/-/raw/' + base + '/src/a.ts?lfs=false');
  await page.getByRole('button', { name: '沉浸阅读' }).click();
  await page.getByRole('button', { name: '旧版' }).click();
  await expect(page.locator('.gir-source')).toContainText('// old');
  await native;
  expect(outbound).toEqual([]);
});

test('shows a file permission error after both raw endpoints fail', async ({ page }) => {
  await setup(page);
  await page.route('**/repository/files/**', (route) => route.fulfill({ status: 403 }));
  await page.route('**/-/raw/**', (route) => route.fulfill({ status: 404 }));
  await page.getByRole('button', { name: '沉浸阅读' }).click();
  await page.getByRole('button', { name: '新版' }).click();
  await expect(page.getByText('当前 GitLab 账号无权读取此资源')).toBeVisible();
  await expect(page.getByRole('button', { name: '重试' })).toBeVisible();
});

test('a slow previous file cannot override the next file or a different reading mode', async ({ page }) => {
  await setup(page);
  let release!: () => void;
  const pending = new Promise<void>((resolve) => { release = resolve; });
  await page.route('**/repository/files/src%2Fa.ts/raw?*', async (route) => {
    await pending;
    await route.fulfill({ contentType: 'text/plain', body: 'stale file' });
  });
  try {
    const slow = page.waitForRequest('**/repository/files/src%2Fa.ts/raw?*');
    await page.getByRole('button', { name: '沉浸阅读' }).click();
    await page.getByRole('button', { name: '旧版' }).click();
    await slow;
    await page.getByRole('button', { name: '下一个文件' }).click();
    await expect(page.getByText('新增文件没有旧版。')).toBeVisible();
    await page.getByRole('button', { name: '新版' }).click();
    await expect(page.locator('.gir-source')).toContainText('// new');
    await page.getByRole('button', { name: '合并' }).click();
  } finally {
    release();
  }
  await expect(page.locator('.gir-shell')).toHaveAttribute('data-surface', 'native');
  await expect(page.getByText('stale file')).toHaveCount(0);
});

test('ambiguous comparisons avoid raw reads and client navigation removes the reader', async ({ page }) => {
  const requests = await setup(page, '?start_sha=' + start, { nativeRefs: true });
  await page.getByRole('button', { name: '沉浸阅读' }).click();
  await page.getByRole('button', { name: '旧版' }).click();
  await expect(page.getByText('当前比较方式暂不支持完整代码')).toBeVisible();
  expect(requests.filter((url) => url.includes('/-/raw/') || url.includes('/repository/files/'))).toEqual([]);
  await page.evaluate((route) => history.pushState({}, '', route), merge);
  await expect(page.locator('.gir-shell, .gir-entry')).toHaveCount(0);
});

for (const classic of [true, false]) {
  test((classic ? 'classic native batch' : 'Rapid native file') + ' supplies exact refs with REST unavailable', async ({ page }) => {
    const requests = await setup(page, '', { classic, nativeRefs: true });
    await page.getByRole('button', { name: '沉浸阅读' }).click();
    await page.getByRole('button', { name: '旧版' }).click();
    await expect(page.locator('.gir-source')).toContainText('// old');
    await page.getByRole('button', { name: '新版' }).click();
    await expect(page.locator('.gir-source')).toContainText('// new');
    if (classic) expect(requests).toContain(merge + '/diffs_batch.json');
    expect(requests).toContain('/gitlab/group/repo/-/raw/' + base + '/src/a.ts');
    expect(requests).toContain('/gitlab/group/repo/-/raw/' + head + '/src/a.ts');
  });
}

test('the landscape file tree resizes, truncates long names, and remembers width', async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 412 });
  await setup(page);
  const entry = page.getByRole('button', { name: '沉浸阅读' });
  await entry.click();
  const panel = page.locator('.gir-panel');
  const handle = page.getByRole('separator', { name: '调整文件树宽度' });
  await expect(panel).toHaveCSS('width', '180px');
  const filename = panel.locator('.gir-file-label').filter({ hasText: 'very-long-file-name' });
  await expect(filename).toHaveCSS('white-space', 'nowrap');
  await expect(filename).toHaveCSS('text-overflow', 'ellipsis');
  expect(await filename.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
  await expect(filename.locator('..')).toHaveAttribute('title', /very-long-file-name/);

  const box = (await handle.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + 50);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 246, box.y + 50, { steps: 4 });
  await expect(panel).toHaveCSS('width', '426px');
  await expect(page.locator('.gir-native')).toHaveCSS('left', '426px');
  await page.mouse.up();
  await expect(handle).toHaveAttribute('aria-valuenow', '426');
  await handle.focus();
  await page.keyboard.press('ArrowRight');
  await expect(panel).toHaveCSS('width', '436px');

  await page.setViewportSize({ width: 393, height: 852 });
  await expect(handle).toBeHidden();
  await page.setViewportSize({ width: 660, height: 360 });
  await expect(panel).toHaveCSS('width', '363px');
  await page.setViewportSize({ width: 900, height: 412 });
  await expect(panel).toHaveCSS('width', '436px');
  await page.getByRole('button', { name: '切换文件树' }).click();
  await expect(handle).toBeHidden();
  await expect(page.locator('.gir-native')).toHaveCSS('left', '0px');
  await page.getByRole('button', { name: '切换文件树' }).click();
  await page.getByRole('button', { name: '旧版' }).click();
  await expect(page.locator('.gir-code')).toHaveCSS('left', '436px');
  await page.reload();
  await page.addScriptTag({ content: bundle });
  await entry.click();
  await expect(panel).toHaveCSS('width', '436px');
});

const migration = { file_hash: 'migration', old_path: 'app/migrations/0001.py', new_path: 'app/migrations/0001.py' };
const testFile = { file_hash: 'test', old_path: 'tests/unit/test_app.py', new_path: 'tests/unit/test_app.py' };

test('folder filters collapse and dim files, skip them in navigation, and persist independently', async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 412 });
  await setup(page, '', { files: [migration, rows[0], testFile,
    { file_hash: 'regular-tests', old_path: 'app/tests', new_path: 'app/tests' }] });
  await page.evaluate(() => localStorage.setItem('gir.settings', JSON.stringify({ mode: 'after' })));
  const entry = page.getByRole('button', { name: '沉浸阅读' });
  const current = page.locator('.gir-navigation button').nth(1);
  const previous = page.getByRole('button', { name: '上一个文件' });
  const next = page.getByRole('button', { name: '下一个文件' });
  const migrationFolder = page.locator('.gir-panel summary').getByText('migrations/', { exact: true });
  const testsFolder = page.locator('.gir-panel summary').getByText('tests/', { exact: true });
  const migrationName = page.locator('.gir-file-label').getByText('0001.py', { exact: true });
  const settings = page.getByRole('button', { name: '阅读设置' });

  await entry.click();
  await expect(current).toHaveText('a.ts (2/4)');
  await expect(previous).toBeDisabled();
  await expect(migrationFolder.locator('..')).toHaveJSProperty('open', false);
  await expect(testsFolder.locator('..')).toHaveJSProperty('open', false);
  await expect(migrationFolder).toHaveCSS('text-decoration-line', 'line-through');
  await next.click();
  await expect(current).toHaveText('tests (4/4)');
  await expect(next).toBeDisabled();
  await previous.click();
  await expect(current).toHaveText('a.ts (2/4)');

  await migrationFolder.click();
  await expect(migrationName).toHaveCSS('text-decoration-line', 'line-through');
  expect(Number(await migrationName.evaluate((name) => getComputedStyle(name).opacity))).toBeLessThan(1);
  await migrationName.click();
  await expect(current).toHaveText('0001.py (1/4)');
  await next.click();
  await expect(current).toHaveText('a.ts (2/4)');

  await settings.click();
  const hideMigrations = page.getByRole('checkbox', { name: '隐藏 migrations' });
  const hideTests = page.getByRole('checkbox', { name: '隐藏 tests' });
  await expect(hideMigrations).toBeChecked();
  await expect(hideTests).toBeChecked();
  await hideTests.uncheck();
  await expect(testsFolder.locator('..')).toHaveJSProperty('open', true);
  await expect(testsFolder).toHaveCSS('text-decoration-line', 'none');
  await hideMigrations.uncheck();
  await hideMigrations.check();
  await expect(migrationFolder.locator('..')).toHaveJSProperty('open', false);
  await settings.click();
  await next.click();
  await expect(current).toHaveText('test_app.py (3/4)');

  await page.reload();
  await page.addScriptTag({ content: bundle });
  await entry.click();
  await expect(testsFolder.locator('..')).toHaveJSProperty('open', true);
  await settings.click();
  await expect(hideMigrations).toBeChecked();
  await expect(hideTests).not.toBeChecked();
});

test('a portrait MR with only hidden files can still open them manually or restore them from settings', async ({ page }) => {
  await page.setViewportSize({ width: 393, height: 852 });
  await setup(page, '', { files: [migration, testFile] });
  const entry = page.getByRole('button', { name: '沉浸阅读' });
  const current = page.locator('.gir-navigation button').nth(1);
  await entry.click();
  await expect(page.getByText('所有变更文件均已隐藏。', { exact: false })).toBeVisible();
  await expect(page.getByRole('button', { name: '上一个文件' })).toBeDisabled();
  await expect(page.getByRole('button', { name: '下一个文件' })).toBeDisabled();
  await current.click();
  await page.locator('.gir-panel summary').getByText('migrations/', { exact: true }).click();
  await page.locator('.gir-file-label').getByText('0001.py', { exact: true }).click();
  await expect(current).toHaveText('0001.py (1/2)');
  await expect(page.locator('.gir-panel')).toBeHidden();
  await page.getByRole('button', { name: '退出沉浸式阅读' }).click();
  await entry.click();
  await expect(page.getByText('所有变更文件均已隐藏。', { exact: false })).toBeVisible();
  await page.getByRole('button', { name: '阅读设置' }).click();
  await page.getByRole('checkbox', { name: '隐藏 tests' }).uncheck();
  await expect(current).toHaveText('test_app.py (2/2)');
});

test.describe('mobile landscape', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 800, height: 360 } });

  for (const classic of [false, true]) {
    test(`${classic ? 'Classic' : 'Rapid'} file headers stay directly below the toolbar while scrolling diffs`, async ({ page }) => {
      await setup(page, '', { classic });
      await page.addStyleTag({ content: `
        .rd-app, #diffs { container: panel / inline-size; --rd-app-sticky-top: 84px; }
        diff-file { display: block; }
        .rd-diff-file-header-sticky, .diff-file > .file-title {
          position: sticky;
          top: calc(var(--rd-app-sticky-top, 1px) - 1px);
          z-index: 9;
        }
        @container panel (width < 768px) {
          .rd-diff-file-header-sticky, .diff-file > .file-title { position: relative; top: auto; }
        }
        [data-virtual] { min-height: 750px; }
      ` });
      await page.locator(classic ? '.diff-file' : 'diff-file').evaluateAll((files, classic) => {
        for (const file of files) {
          const header = document.createElement('div');
          header.className = classic ? 'file-title' : 'rd-diff-file-header-sticky';
          header.textContent = file.id;
          file.prepend(header);
        }
      }, classic);

      await page.getByRole('button', { name: '沉浸阅读' }).tap();
      const sidebarToggle = page.getByRole('button', { name: '切换文件树' });
      await expect(sidebarToggle).toBeEnabled();
      await page.getByRole('button', { name: '左右' }).tap();
      await expect(page.locator('.gir-shell')).toHaveAttribute('data-surface', 'native');
      await expect(page.locator('#modified [data-virtual]')).toHaveAttribute('data-virtual', 'text_parallel');
      const native = page.locator('.gir-native');
      const toolbar = page.locator('.gir-toolbar');
      const headerSelector = classic ? '.file-title' : '.rd-diff-file-header-sticky';
      const first = native.locator(`#modified ${headerSelector}`);
      const second = native.locator(`#added ${headerSelector}`);
      const gap = async (header: typeof first) => {
        const bar = (await toolbar.boundingBox())!;
        return Math.abs((await header.boundingBox())!.y - bar.y - bar.height);
      };

      await native.evaluate((el) => el.scrollTo(0, 250));
      await expect.poll(() => gap(first)).toBeLessThanOrEqual(1);

      await sidebarToggle.tap();
      await expect.poll(() => gap(first)).toBeLessThanOrEqual(1);
      await page.getByRole('button', { name: '合并' }).tap();
      await expect(page.locator('#modified [data-virtual]')).toHaveAttribute('data-virtual', 'text_inline');
      await expect(page.locator('.gir-shell')).toHaveAttribute('data-surface', 'native');

      await native.evaluate((el) => {
        const nextFile = el.querySelector('#added')!.getBoundingClientRect();
        el.scrollBy(0, nextFile.top - el.getBoundingClientRect().top + 250);
      });
      await expect.poll(() => gap(second)).toBeLessThanOrEqual(1);
      expect((await first.boundingBox())!.y).toBeLessThan((await toolbar.boundingBox())!.y);

      await page.getByRole('button', { name: '退出沉浸式阅读' }).tap();
      await expect(page.locator(`#modified ${headerSelector}`)).toHaveCSS('top', '83px');
    });
  }

  test('a finger drag on the divider resizes the file tree', async ({ page }) => {
    await setup(page);
    await page.getByRole('button', { name: '沉浸阅读' }).tap();
    const handle = page.getByRole('separator', { name: '调整文件树宽度' });
    const box = (await handle.boundingBox())!;
    const session = await page.context().newCDPSession(page);
    const point = { x: box.x + box.width / 2, y: box.y + 55 };
    await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] });
    await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ ...point, x: point.x + 100 }] });
    await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await expect(page.locator('.gir-panel')).toHaveCSS('width', '280px');
    await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('gir.settings')!).sidebarWidth)).toBe(280);
  });
});
