import { session, WebContentsView, type BaseWindow, type OnBeforeRequestListenerDetails, type WebContents } from 'electron';
import { CHZZK_WEB } from '../shared/chzzk';
import { DEFAULT_SETTINGS } from '../shared/types';
import type { Rect } from '../core/layout';
import { allowNaverPopups, blockForeignRedirects, CHZZK_PARTITION, NAVER_WEB_PREFERENCES, openExternal, reloadOnCrash } from './session';
import { isDarkTheme, themeBackground } from './theme';

const chatUrl = (channelId: string) => `${CHZZK_WEB}/live/${channelId}/chat`;

interface ChatPrefs {
  dark: boolean;
  scale: number;
  cleanBot: boolean;
}

const storageScript = ({ dark, cleanBot }: ChatPrefs) => `(() => {
  const want = { theme: '${dark ? 'dark' : 'light'}', cleanbot: '${cleanBot}' };
  let changed = false;
  for (const [key, value] of Object.entries(want)) {
    if (localStorage.getItem(key) === value) continue;
    localStorage.setItem(key, value);
    changed = true;
  }
  window.dispatchEvent(new StorageEvent('storage', { key: 'theme', newValue: want.theme }));
  return changed;
})()`;

const scaleScript = (target: number) => `(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const button = (dir) => document.querySelector('button[aria-label="채팅 크기 ' + dir + '"]');
  for (let i = 0; i < 100 && !button('플러스'); i++) await sleep(100);
  for (let i = 0; i < 10; i++) {
    const current = parseInt(button('플러스')?.parentElement?.textContent ?? '', 10);
    if (!current || current === ${target}) return;
    button(current < ${target} ? '플러스' : '마이너스')?.click();
    await sleep(50);
  }
})()`;

const HIDE_HEADER_CSS = 'div:has(> div > button[aria-label="채팅 크기 플러스"]) { display: none !important; }';

const isWebFont = (d: OnBeforeRequestListenerDetails) =>
  d.resourceType === 'font' || (d.resourceType === 'stylesheet' && /pretendard/i.test(d.url));

function isSamePage(url: string, home: string): boolean {
  const target = URL.parse(url);
  const base = new URL(home);
  return target?.origin === base.origin && (target.pathname === base.pathname || target.pathname.startsWith(`${base.pathname}/`));
}

export class ChatManager {
  private view: WebContentsView | null = null;
  private channel: string | null = null;
  private home = '';
  private active = false;
  private visible = false;
  private bounds: Rect = { x: 0, y: 0, width: 0, height: 0 };
  private prefs: ChatPrefs = { dark: isDarkTheme(), scale: DEFAULT_SETTINGS.chatScale, cleanBot: DEFAULT_SETTINGS.cleanBot };

  constructor(private win: BaseWindow) {
    session.fromPartition(CHZZK_PARTITION).webRequest.onBeforeRequest((details, callback) => {
      const isChat = this.view !== null && details.webContentsId === this.view.webContents.id;
      callback({ cancel: isChat && isWebFont(details) });
    });
  }

  show(channelId: string | null): void {
    if (channelId && channelId !== this.channel) {
      this.channel = channelId;
      this.home = chatUrl(channelId);
      if (this.view) void this.view.webContents.loadURL(this.home);
      else this.view = this.create();
    }
    this.active = channelId !== null;
    this.apply();
  }

  setVisible(visible: boolean): void {
    this.visible = visible;
    this.apply();
  }

  setBounds(bounds: Rect): void {
    this.bounds = bounds;
    this.apply();
  }

  retain(channelIds: string[]): void {
    if (this.channel && !channelIds.includes(this.channel)) this.close();
  }

  setBackground(background: string): void {
    this.view?.setBackgroundColor(background);
  }

  setPrefs(prefs: ChatPrefs): void {
    const prev = this.prefs;
    this.prefs = prefs;
    const wc = this.view?.webContents;
    if (!wc) return;
    if (prefs.cleanBot !== prev.cleanBot) {
      void this.syncStorage(wc).then(() => !wc.isDestroyed() && wc.reload());
      return;
    }
    if (prefs.dark !== prev.dark) void this.syncStorage(wc);
    if (prefs.scale !== prev.scale) void this.run(wc, scaleScript(prefs.scale));
  }

  reload(): void {
    this.view?.webContents.reload();
  }

  private apply(): void {
    if (!this.view) return;
    const show = this.visible && this.active;
    this.view.setVisible(show);
    if (show) this.view.setBounds(this.bounds);
  }

  private create(): WebContentsView {
    const view = new WebContentsView({ webPreferences: NAVER_WEB_PREFERENCES });
    view.setBackgroundColor(themeBackground());
    const wc = view.webContents;
    wc.setAudioMuted(true);

    wc.on('will-navigate', (e) => {
      if (!isSamePage(e.url, this.home)) {
        e.preventDefault();
        openExternal(e.url);
      }
    });
    blockForeignRedirects(wc);
    allowNaverPopups(wc, this.win);
    wc.on('dom-ready', () => {
      void wc.insertCSS(HIDE_HEADER_CSS).catch(() => {});
      void this.syncStorage(wc).then((changed) => {
        if (changed) wc.reload();
        else void this.run(wc, scaleScript(this.prefs.scale));
      });
    });
    reloadOnCrash(wc);

    view.setVisible(false);
    this.win.contentView.addChildView(view);
    void wc.loadURL(this.home);
    return view;
  }

  private async syncStorage(wc: WebContents): Promise<boolean> {
    return (await this.run(wc, storageScript(this.prefs))) === true;
  }

  private async run(wc: WebContents, script: string): Promise<unknown> {
    if (wc.isDestroyed()) return null;
    return wc.executeJavaScript(script).catch(() => null);
  }

  private close(): void {
    const view = this.view;
    this.view = null;
    this.channel = null;
    if (!view) return;
    this.win.contentView.removeChildView(view);
    view.webContents.close();
  }
}
