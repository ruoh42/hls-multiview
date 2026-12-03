import { app, session, shell, type BaseWindow, type Session, type WebContents, type WebPreferences } from 'electron';
import path from 'node:path';
import { CHZZK_API, USER_STATUS_URL } from '../shared/chzzk';

const FETCH_ORIGINS = new Set([CHZZK_API, new URL(USER_STATUS_URL).origin]);

export const CHZZK_PARTITION = 'persist:chzzk';

const SANDBOXED: WebPreferences = { contextIsolation: true, nodeIntegration: false, sandbox: true };

export const NAVER_WEB_PREFERENCES: WebPreferences = { ...SANDBOXED, partition: CHZZK_PARTITION };

export const UI_WEB_PREFERENCES: WebPreferences = { ...SANDBOXED, preload: path.join(__dirname, '../preload/ui.js') };

export const rendererPage = (name: string) => path.join(__dirname, `../renderer/${name}/index.html`);

const ALLOWED_PERMISSIONS = new Set(['clipboard-sanitized-write']);

const CRASH_WINDOW_MS = 60_000;
const MAX_CRASH_RELOADS = 3;

let quitting = false;
app.on('before-quit', () => (quitting = true));

function denyPermissions(ses: Session): void {
  ses.setPermissionRequestHandler((_wc, permission, callback) => callback(ALLOWED_PERMISSIONS.has(permission)));
  ses.setPermissionCheckHandler((_wc, permission) => ALLOWED_PERMISSIONS.has(permission));
}

const NAVER_HOST = /(^|\.)naver\.(com|net)$/;

function isNaverUrl(url: string): boolean {
  const parsed = URL.parse(url);
  return parsed?.protocol === 'https:' && NAVER_HOST.test(parsed.hostname);
}

export function openExternal(url: string): void {
  const protocol = URL.parse(url)?.protocol;
  if (protocol === 'https:' || protocol === 'http:') void shell.openExternal(url);
}

export function reloadOnCrash(wc: WebContents): void {
  let crashes: number[] = [];
  wc.on('render-process-gone', (_e, { reason }) => {
    if (quitting || reason === 'clean-exit' || wc.isDestroyed()) return;
    const now = Date.now();
    crashes = crashes.filter((t) => now - t < CRASH_WINDOW_MS);
    console.error('[renderer] process gone', reason, wc.getURL());
    if (crashes.length >= MAX_CRASH_RELOADS) return;
    crashes.push(now);
    wc.reload();
  });
}

export function lockDownLocalView(wc: WebContents): void {
  wc.on('will-navigate', (e) => e.preventDefault());
  wc.setWindowOpenHandler(({ url }) => {
    openExternal(url);
    return { action: 'deny' };
  });
}

export function blockForeignRedirects(wc: WebContents): void {
  wc.on('will-redirect', (e) => {
    if (e.isMainFrame && !isNaverUrl(e.url)) e.preventDefault();
  });
}

export function allowNaverPopups(wc: WebContents, parent: BaseWindow): void {
  wc.setWindowOpenHandler(({ url }) => {
    if (!isNaverUrl(url)) {
      openExternal(url);
      return { action: 'deny' };
    }
    return {
      action: 'allow',
      overrideBrowserWindowOptions: { parent, autoHideMenuBar: true, webPreferences: NAVER_WEB_PREFERENCES },
    };
  });
  wc.on('did-create-window', (child) => restrictToNaver(child.webContents, child));
}

export function restrictToNaver(wc: WebContents, parent: BaseWindow): void {
  wc.on('will-navigate', (e) => {
    if (isNaverUrl(e.url)) return;
    e.preventDefault();
    openExternal(e.url);
  });
  blockForeignRedirects(wc);
  allowNaverPopups(wc, parent);
}

const cleanUserAgent = (ua: string) => ua.replace(/ (?!AppleWebKit\/|Chrome\/|Safari\/|Version\/)[A-Za-z][\w.-]*\/[\w.]+/g, '');

export function setupChzzkSession(): void {
  app.userAgentFallback = cleanUserAgent(app.userAgentFallback);
  const ses = session.fromPartition(CHZZK_PARTITION);
  ses.setUserAgent(cleanUserAgent(ses.getUserAgent()));
  denyPermissions(ses);
  denyPermissions(session.defaultSession);
}

export async function fetchLiveJson(url: string): Promise<unknown> {
  if (!FETCH_ORIGINS.has(new URL(url).origin)) throw new Error(`blocked: ${url}`);
  const res = await session.fromPartition(CHZZK_PARTITION).fetch(url, { credentials: 'include' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}
