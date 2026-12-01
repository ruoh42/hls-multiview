import { app, session, shell, type BaseWindow, type Session, type WebContents } from 'electron';

export const CHZZK_PARTITION = 'persist:chzzk';

const NAVER_WEB_PREFERENCES = { partition: CHZZK_PARTITION, contextIsolation: true, nodeIntegration: false, sandbox: true };

const ALLOWED_PERMISSIONS = new Set(['clipboard-sanitized-write']);

function denyPermissions(ses: Session): void {
  ses.setPermissionRequestHandler((_wc, permission, callback) => callback(ALLOWED_PERMISSIONS.has(permission)));
  ses.setPermissionCheckHandler((_wc, permission) => ALLOWED_PERMISSIONS.has(permission));
}

const isNaverUrl = (url: string) => {
  try {
    const { protocol, hostname } = new URL(url);
    return protocol === 'https:' && /(^|\.)naver\.(com|net)$/.test(hostname);
  } catch {
    return false;
  }
};

export function openExternal(url: string): void {
  if (url.startsWith('https://') || url.startsWith('http://')) void shell.openExternal(url);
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
    if (!isNaverUrl(e.url)) {
      e.preventDefault();
      openExternal(e.url);
    }
  });
  allowNaverPopups(wc, parent);
}

function cleanUserAgent(ua: string): string {
  return ua.replace(/ (?!AppleWebKit\/|Chrome\/|Safari\/|Version\/)[A-Za-z][\w.-]*\/[\w.]+/g, '');
}

export function setupChzzkSession(): void {
  app.userAgentFallback = cleanUserAgent(app.userAgentFallback);
  const ses = session.fromPartition(CHZZK_PARTITION);
  ses.setUserAgent(cleanUserAgent(ses.getUserAgent()));
  denyPermissions(ses);
  denyPermissions(session.defaultSession);
}

export async function fetchLiveJson(url: string): Promise<unknown> {
  const res = await session.fromPartition(CHZZK_PARTITION).fetch(url, { credentials: 'include' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}
