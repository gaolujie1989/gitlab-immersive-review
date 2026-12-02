import { parseData } from './context';
import { nativeFile, type ChangedFile } from './model';

export type DiffMode = 'unified' | 'split';
const nativeView = (mode: DiffMode) => mode === 'split' ? 'parallel' : 'inline';

function renderedMode(root: HTMLElement): DiffMode | undefined {
  if (root.querySelector('[data-virtual="text_parallel"], .parallel-diff-view, .diff-table.parallel')) return 'split';
  if (root.querySelector('[data-virtual="text_inline"], .inline-diff-view, .diff-table.inline')) return 'unified';
  const query = new URL(location.href).searchParams.get('view');
  const mode = query ?? parseData(root.dataset.appData).diff_view_type;
  return mode === 'parallel' ? 'split' : mode === 'inline' ? 'unified' : undefined;
}

function waitFor<T>(find: () => T | undefined, signal: AbortSignal, ms: number): Promise<T | undefined> {
  return new Promise((resolve) => {
    if (signal.aborted) { resolve(undefined); return; }
    const check = () => {
      const value = find();
      if (value !== undefined) finish(value);
    };
    const finish = (value?: T) => {
      clearTimeout(timer);
      observer.disconnect();
      signal.removeEventListener('abort', abort);
      resolve(value);
    };
    const abort = () => finish();
    const observer = new MutationObserver(check);
    const timer = window.setTimeout(() => finish(), ms);
    observer.observe(document.body, { childList: true, subtree: true, attributes: true,
      attributeFilter: ['class', 'data-virtual', 'aria-expanded', 'aria-selected'] });
    signal.addEventListener('abort', abort, { once: true });
    check();
  });
}

function modeOption(toggle: HTMLElement, mode: DiffMode): HTMLElement | undefined {
  const value = nativeView(mode);
  const menuId = toggle.getAttribute('aria-controls');
  const menu = (menuId && document.getElementById(menuId)) || toggle.closest('.gl-new-dropdown')
    || toggle.parentElement?.parentElement;
  const options = menu?.querySelectorAll<HTMLElement>('[role="option"], [role="menuitemradio"]') ?? [];
  return Array.from(options).find((option) => {
    const ref = [option.id, option.dataset.testid, option.getAttribute('value'), option.dataset.value]
      .filter(Boolean).join(' ');
    return new RegExp('(?:^|[-_ ])' + value + '(?:$|[-_ ])').test(ref)
      || option.textContent?.trim().toLowerCase() === (mode === 'split' ? 'side-by-side' : 'inline');
  });
}

export async function setNativeMode(root: HTMLElement, mode: DiffMode, signal: AbortSignal): Promise<boolean> {
  if (renderedMode(root) === mode) return true;
  if (!renderedMode(root) && mode === 'unified' && !root.querySelector(nativeFile)) return true;
  const direct = root.querySelector<HTMLElement>(
    '[data-testid="diff-view-' + nativeView(mode) + '"], button[value="' + nativeView(mode) + '"]',
  );
  if (direct) {
    direct.click();
  } else {
    const toggle = await waitFor(() => root.querySelector<HTMLElement>('.js-show-diff-settings') ?? undefined,
      signal, 3_500);
    if (!toggle || signal.aborted) return false;
    const opened = toggle.getAttribute('aria-expanded') === 'true';
    if (!opened) toggle.click();
    const option = await waitFor(() => modeOption(toggle, mode), signal, 1_500);
    if (!option || signal.aborted) {
      if (!opened && toggle.getAttribute('aria-expanded') === 'true') toggle.click();
      return false;
    }
    (option.querySelector<HTMLElement>('button, a') ?? option).click();
  }
  return Boolean(await waitFor(() => renderedMode(root) === mode ? true : undefined, signal, 10_000));
}

export async function focusNative(root: HTMLElement, file: ChangedFile, signal: AbortSignal): Promise<boolean> {
  const find = () => {
    const el = file.id ? document.getElementById(file.id) : null;
    if (el && root.contains(el)) return el;
    return Array.from(root.querySelectorAll<HTMLElement>(nativeFile)).find((node) =>
      parseData(node.dataset.fileData).new_path === file.newPath
      || (node.dataset.path ?? node.dataset.filePath ?? node.dataset.newPath) === file.newPath);
  };
  if (!find() && file.id) {
    const link = Array.from(root.querySelectorAll<HTMLElement>('a[href^="#"], [data-file-hash]')).find((node) =>
      node.getAttribute('href') === '#' + file.id || node.dataset.fileHash === file.id);
    link?.click();
  }
  const el = await waitFor(find, signal, 3_000);
  if (!el || signal.aborted) return false;
  const details = el.querySelector<HTMLDetailsElement>('details[data-file-body]');
  if (details && !details.open) el.querySelector<HTMLElement>('[data-closed][data-click="toggleFile"]')?.click();
  el.scrollIntoView({ block: 'start', inline: 'nearest' });
  return true;
}

export function nativeUrl(mode?: DiffMode, file?: ChangedFile): URL {
  const url = new URL(location.href);
  if (mode) url.searchParams.set('view', nativeView(mode));
  if (file?.id) url.hash = file.id;
  return url;
}
