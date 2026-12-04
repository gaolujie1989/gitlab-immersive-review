import { GM_getValue, GM_setValue } from '$';

export const modes = ['before', 'after', 'unified', 'split'] as const;
export type Mode = typeof modes[number];

export const minSidebarWidth = 128;
export const maxSidebarWidth = 560;

export interface Settings {
  mode: Mode;
  fontSize: number;
  wrap: boolean;
  lineNumbers: boolean;
  highlighting: boolean;
  hideMigrations: boolean;
  hideTests: boolean;
  sidebar: boolean;
  sidebarWidth: number;
  selectorPosition: 'top' | 'bottom';
}

const key = 'gir.settings';
const defaults: Settings = {
  mode: 'unified',
  fontSize: 13,
  wrap: false,
  lineNumbers: true,
  highlighting: true,
  hideMigrations: true,
  hideTests: true,
  sidebar: true,
  sidebarWidth: 180,
  selectorPosition: 'bottom',
};

export function validateSettings(value: unknown): Settings {
  const raw = (typeof value === 'object' && value !== null ? value : {}) as Partial<Settings>;
  return {
    mode: modes.includes(raw.mode as Mode) ? raw.mode as Mode : defaults.mode,
    fontSize: typeof raw.fontSize === 'number' && Number.isFinite(raw.fontSize)
      ? Math.min(24, Math.max(10, Math.round(raw.fontSize))) : defaults.fontSize,
    wrap: typeof raw.wrap === 'boolean' ? raw.wrap : defaults.wrap,
    lineNumbers: typeof raw.lineNumbers === 'boolean' ? raw.lineNumbers : defaults.lineNumbers,
    highlighting: typeof raw.highlighting === 'boolean' ? raw.highlighting : defaults.highlighting,
    hideMigrations: typeof raw.hideMigrations === 'boolean' ? raw.hideMigrations : defaults.hideMigrations,
    hideTests: typeof raw.hideTests === 'boolean' ? raw.hideTests : defaults.hideTests,
    sidebar: typeof raw.sidebar === 'boolean' ? raw.sidebar : defaults.sidebar,
    sidebarWidth: typeof raw.sidebarWidth === 'number' && Number.isFinite(raw.sidebarWidth)
      ? Math.min(maxSidebarWidth, Math.max(minSidebarWidth, Math.round(raw.sidebarWidth))) : defaults.sidebarWidth,
    selectorPosition: raw.selectorPosition === 'top' ? 'top' : 'bottom',
  };
}

export function loadSettings(): Settings {
  try {
    return validateSettings(GM_getValue?.(key));
  } catch {
    return { ...defaults };
  }
}

export function saveSettings(settings: Settings): boolean {
  try {
    if (!GM_setValue) return false;
    GM_setValue(key, settings);
    return true;
  } catch {
    return false;
  }
}
