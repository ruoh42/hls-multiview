import { BrowserWindow, session, type BaseWindow } from 'electron';
import { CHZZK_HOST, CHZZK_WEB } from '../shared/chzzk';
import { CHZZK_PARTITION, NAVER_WEB_PREFERENCES, restrictToNaver } from './session';

const HOME = `${CHZZK_WEB}/`;
const LOGIN_URL = `https://nid.naver.com/nidlogin.login?url=${encodeURIComponent(HOME)}`;
const LOGIN_COOKIE = 'NID_AUT';
const CLOSE_DELAY_MS = 800;
const CHECK_DELAY_MS = 300;
const NAVER_COOKIE_DOMAIN = /(^|\.)naver\.com$/;

const hostOf = (url: string) => URL.parse(url)?.hostname ?? '';

export class Auth {
  loggedIn = false;
  readonly ready: Promise<void>;
  private window: BrowserWindow | null = null;
  private checkTimer: NodeJS.Timeout | null = null;
  private readonly ses = session.fromPartition(CHZZK_PARTITION);

  constructor(private onChange: (loggedIn: boolean, persistent: boolean) => void) {
    this.ses.cookies.on('changed', (_e, cookie) => {
      if (cookie.name === LOGIN_COOKIE) this.scheduleCheck();
    });
    this.ready = this.check().catch(() => {});
  }

  openLoginWindow(parent: BaseWindow): void {
    if (this.window) return this.window.focus();
    const win = new BrowserWindow({
      parent,
      width: 960,
      height: 760,
      title: '치지직 로그인',
      autoHideMenuBar: true,
      webPreferences: NAVER_WEB_PREFERENCES,
    });
    this.window = win;
    win.on('closed', () => (this.window = null));
    restrictToNaver(win.webContents, win);
    win.webContents.on('did-navigate', () => this.closeLoginWindowIfDone());
    void win.webContents.loadURL(LOGIN_URL);
  }

  async logout(): Promise<void> {
    await this.ses.clearStorageData({
      storages: ['cookies', 'localstorage', 'indexdb', 'serviceworkers', 'cachestorage'],
    });
    await this.check();
  }

  private closeLoginWindowIfDone(): void {
    const win = this.window;
    if (!this.loggedIn || !win || hostOf(win.webContents.getURL() || HOME) !== CHZZK_HOST) return;
    setTimeout(() => {
      if (!win.isDestroyed()) win.close();
    }, CLOSE_DELAY_MS);
  }

  private scheduleCheck(): void {
    if (this.checkTimer) clearTimeout(this.checkTimer);
    this.checkTimer = setTimeout(() => void this.check(), CHECK_DELAY_MS);
  }

  private async check(): Promise<void> {
    this.checkTimer = null;
    const cookies = await this.ses.cookies.get({ name: LOGIN_COOKIE });
    const login = cookies.filter((c) => c.domain && NAVER_COOKIE_DOMAIN.test(c.domain));
    const loggedIn = login.length > 0;
    if (loggedIn === this.loggedIn) return;
    this.loggedIn = loggedIn;
    this.onChange(loggedIn, login.some((c) => !c.session));
    this.closeLoginWindowIfDone();
  }
}
