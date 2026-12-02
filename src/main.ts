import { GM_addStyle } from '$';
import { Reader } from './features/reader';
import { button } from './features/tree';
import { parseRoute } from './gitlab/context';
import { findNativeRoot } from './gitlab/model';
import styles from './review.css?inline';


declare const __GIR_PRIVATE_ORIGIN__: string;

function start(): void {
  if (__GIR_PRIVATE_ORIGIN__ && location.origin !== __GIR_PRIVATE_ORIGIN__) return;
  const page = document.body;
  if (!(/(?:^|:)merge_requests:/.test(page.dataset.page ?? ''))
    && !location.pathname.includes('/-/merge_requests/')) return;
  if (page.hasAttribute('data-gir-initialized')) return;
  page.setAttribute('data-gir-initialized', '');

  let stylesInstalled = false;
  const installStyles = () => {
    if (stylesInstalled) return;
    if (GM_addStyle) {
      GM_addStyle(styles);
    } else {
      const element = document.createElement('style');
      element.textContent = styles;
      document.head.append(element);
    }
    stylesInstalled = true;
  };

  let reader: Reader | undefined;
  let currentKey: string | undefined;
  let currentRoot: HTMLElement | null = null;
  const close = () => {
    reader?.destroy();
    reader = undefined;
    entry.hidden = false;
    entry.focus({ preventScroll: true });
  };
  const route = () => parseRoute(new URL(location.href), page.dataset.projectFullPath ?? '');
  const entry = button('沉浸阅读', () => {
    if (reader) return;
    const context = route();
    const root = findNativeRoot();
    if (!context || !root) return;
    try {
      reader = new Reader(root, context, close);
      entry.hidden = true;
      reader.mount();
    } catch (error) {
      close();
      console.warn('GitLab Immersive Review failed to open', error);
    }
  });
  entry.className = 'gir-entry';

  let observedMain: HTMLElement | null = null;
  const watchMain = new MutationObserver(schedule);
  const watchPage = new MutationObserver(schedule);
  function sync(): void {
    const content = document.querySelector<HTMLElement>('#content-body, main');
    if (observedMain !== content) {
      watchMain.disconnect();
      if (content) watchMain.observe(content, { childList: true, subtree: true });
      observedMain = content;
    }
    const context = route();
    const root = context ? findNativeRoot() : null;
    if (reader && (!root || root !== currentRoot || context?.key !== currentKey)) close();
    currentKey = context?.key;
    currentRoot = root;
    if (!root) {
      entry.remove();
      return;
    }
    if (!entry.isConnected) {
      try {
        installStyles();
        document.body.append(entry);
      } catch (error) {
        console.warn('GitLab Immersive Review could not load styles', error);
      }
    }
  }
  let scheduled = false;
  function schedule(): void {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(() => {
      scheduled = false;
      sync();
    });
  }
  watchPage.observe(page, { childList: true, attributes: true, attributeFilter: ['data-page', 'data-project-full-path'] });
  const navigation = (window as Window & { navigation?: EventTarget }).navigation;
  navigation?.addEventListener('currententrychange', schedule);
  window.addEventListener('popstate', schedule);
  sync();
}

start();
