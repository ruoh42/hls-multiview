import { app, dialog, type BaseWindow } from 'electron';
import { autoUpdater, type UpdateInfo } from 'electron-updater';
import { openExternal } from './session';

const CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000;
const FIRST_CHECK_DELAY_MS = 10 * 1000;
const RELEASES_URL = 'https://github.com/ruoh42/hls-multiview/releases/latest';

const canInstall = process.platform !== 'darwin';

let getWindow: () => BaseWindow | null = () => null;
let announced: string | null = null;
let manualCheck = false;

function showMessage(options: Electron.MessageBoxOptions): Promise<Electron.MessageBoxReturnValue> {
  const win = getWindow();
  return win ? dialog.showMessageBox(win, options) : dialog.showMessageBox(options);
}

function macDownloadUrl(): string {
  return `${RELEASES_URL}/download/HLS-Multiview-mac-${process.arch === 'arm64' ? 'arm64' : 'x64'}.dmg`;
}

async function onAvailable(info: UpdateInfo): Promise<void> {
  if (canInstall || (announced === info.version && !manualCheck)) return;
  announced = info.version;
  const { response } = await showMessage({
    type: 'info',
    buttons: ['다운로드', '나중에'],
    defaultId: 0,
    cancelId: 1,
    message: `새 버전 ${info.version}이 있어요`,
    detail: `지금 버전은 ${app.getVersion()}이에요. 내려받은 설치 파일로 앱을 덮어써 주세요.`,
  });
  if (response === 0) openExternal(macDownloadUrl());
}

async function onDownloaded(info: UpdateInfo): Promise<void> {
  if (announced === info.version && !manualCheck) return;
  announced = info.version;
  const { response } = await showMessage({
    type: 'info',
    buttons: ['지금 재시작', '나중에'],
    defaultId: 0,
    cancelId: 1,
    message: `새 버전 ${info.version}이 준비됐어요`,
    detail: '재시작하면 바로 설치돼요. 나중에를 누르면 앱을 종료할 때 설치돼요.',
  });
  if (response === 0) autoUpdater.quitAndInstall(true, true);
}

function check(manual: boolean): void {
  manualCheck = manual;
  autoUpdater.checkForUpdates().catch(() => {});
}

export function checkForUpdatesManually(): void {
  if (!app.isPackaged) return;
  check(true);
}

export function setupAutoUpdate(window: () => BaseWindow | null): void {
  if (!app.isPackaged) return;
  getWindow = window;
  autoUpdater.autoDownload = canInstall;
  autoUpdater.autoInstallOnAppQuit = canInstall;

  autoUpdater.on('update-available', (info) => void onAvailable(info));
  autoUpdater.on('update-downloaded', (info) => void onDownloaded(info));
  autoUpdater.on('update-not-available', () => {
    if (manualCheck) void showMessage({ type: 'info', message: '최신 버전을 쓰고 있어요', detail: `버전 ${app.getVersion()}` });
  });
  autoUpdater.on('error', (err) => {
    console.error('[updater]', err);
    if (manualCheck) void showMessage({ type: 'warning', message: '업데이트를 확인하지 못했어요', detail: String(err?.message ?? err) });
  });

  setTimeout(() => check(false), FIRST_CHECK_DELAY_MS);
  setInterval(() => check(false), CHECK_INTERVAL_MS);
}
