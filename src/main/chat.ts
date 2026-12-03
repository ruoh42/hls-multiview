import { WebContentsView, type BaseWindow, type WebContents } from 'electron';
import { CHZZK_WEB } from '../shared/chzzk';
import { DEFAULT_SETTINGS } from '../shared/types';
import type { Rect } from '../core/layout';
import { allowNaverPopups, blockForeignRedirects, NAVER_WEB_PREFERENCES, openExternal, reloadOnCrash } from './session';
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

function isSamePage(url: string, home: string): boolean {
  const target = URL.parse(url);
  const base = new URL(home);
  return target?.origin === base.origin && (target.pathname === base.pathname || target.pathname.startsWith(`${base.pathname}/`));
}

export class ChatManager {
  private views = new Map<string, WebContentsView>();
  private recent: string[] = [];
  private active: string | null = null;
  private visible = false;
  private bounds: Rect = { x: 0, y: 0, width: 0, height: 0 };
  private keepAlive = DEFAULT_SETTINGS.chatKeepAlive;
  private prefs: ChatPrefs = { dark: isDarkTheme(), scale: DEFAULT_SETTINGS.chatScale, cleanBot: DEFAULT_SETTINGS.cleanBot };

  constructor(private win: BaseWindow) {}

  show(channelId: string | null): void {
    this.active = channelId;
    if (channelId) {
      if (!this.views.has(channelId)) this.views.set(channelId, this.create(channelId));
      this.recent = [channelId, ...this.recent.filter((id) => id !== channelId)];
      this.trim();
    }
    this.apply();
  }

  setKeepAlive(n: number): void {
    this.keepAlive = Math.max(1, n);
    this.trim();
  }

  private trim(): void {
    for (const id of this.recent.slice(this.keepAlive)) if (id !== this.active) this.close(id);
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
    for (const id of [...this.views.keys()]) if (!channelIds.includes(id)) this.close(id);
    if (this.active && !channelIds.includes(this.active)) this.active = null;
    this.apply();
  }

  setBackground(background: string): void {
    for (const view of this.views.values()) view.setBackgroundColor(background);
  }

  setPrefs(prefs: ChatPrefs): void {
    const prev = this.prefs;
    this.prefs = prefs;
    for (const { webContents: wc } of this.views.values()) {
      if (prefs.cleanBot !== prev.cleanBot) {
        void this.syncStorage(wc).then(() => !wc.isDestroyed() && wc.reload());
        continue;
      }
      if (prefs.dark !== prev.dark) void this.syncStorage(wc);
      if (prefs.scale !== prev.scale) void this.run(wc, scaleScript(prefs.scale));
    }
  }

  reloadAll(): void {
    for (const view of this.views.values()) view.webContents.reload();
  }

  private apply(): void {
    for (const [id, view] of this.views) {
      const show = this.visible && id === this.active;
      view.setVisible(show);
      if (show) view.setBounds(this.bounds);
    }
  }

  private create(channelId: string): WebContentsView {
    const view = new WebContentsView({ webPreferences: NAVER_WEB_PREFERENCES });
    view.setBackgroundColor(themeBackground());
    const wc = view.webContents;
    wc.setAudioMuted(true);
    const home = chatUrl(channelId);

    wc.on('will-navigate', (e) => {
      if (!isSamePage(e.url, home)) {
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
    void wc.loadURL(home);
    return view;
  }

  private async syncStorage(wc: WebContents): Promise<boolean> {
    return (await this.run(wc, storageScript(this.prefs))) === true;
  }

  private async run(wc: WebContents, script: string): Promise<unknown> {
    if (wc.isDestroyed()) return null;
    return wc.executeJavaScript(script).catch(() => null);
  }

  private close(channelId: string): void {
    const view = this.views.get(channelId);
    if (!view) return;
    this.win.contentView.removeChildView(view);
    view.webContents.close();
    this.views.delete(channelId);
    this.recent = this.recent.filter((id) => id !== channelId);
  }
}
