import { app, dialog } from 'electron';
import { autoUpdater, type UpdateInfo } from 'electron-updater';
import { IPC, type UpdateStatus } from '../shared/ipc';
import { openExternal } from './session';
import type { MainWindow } from './window';

const CHECK_INTERVAL_MS = 6 * 60 * 60_000;
const FIRST_CHECK_DELAY_MS = 10_000;
const UPDATED_NOTICE_MS = 8_000;
const INSTALL_NOTICE_MS = 1_500;
const RELEASES_URL = 'https://github.com/ruoh42/hls-multiview/releases/latest';

const canInstall = process.platform !== 'darwin';

let getMain: () => MainWindow | null = () => null;
let status: UpdateStatus = { phase: 'idle' };
let announced: string | null = null;
let manualCheck = false;

function showMessage(options: Electron.MessageBoxOptions): Promise<Electron.MessageBoxReturnValue> {
  const win = getMain()?.win;
  return win ? dialog.showMessageBox(win, options) : dialog.showMessageBox(options);
}

function macDownloadUrl(): string {
  return `${RELEASES_URL}/download/HLS-Multiview-mac-${process.arch === 'arm64' ? 'arm64' : 'x64'}.dmg`;
}

function setStatus(next: UpdateStatus): void {
  status = next;
  const main = getMain();
  if (!main || main.win.isDestroyed()) return;
  main.win.setProgressBar(next.phase === 'downloading' ? next.percent / 100 : -1);
  main.toolbar.webContents.send(IPC.update, next);
}

export function updateStatus(): UpdateStatus {
  return status;
}

export function runUpdateAction(): void {
  if (status.phase === 'available') return openExternal(macDownloadUrl());
  if (status.phase !== 'ready') return;
  setStatus({ phase: 'installing', version: status.version });
  setTimeout(() => autoUpdater.quitAndInstall(true, true), INSTALL_NOTICE_MS);
}

async function onAvailable(info: UpdateInfo): Promise<void> {
  if (canInstall) {
    if (status.phase !== 'ready' && status.phase !== 'installing') setStatus({ phase: 'downloading', version: info.version, percent: 0 });
    return;
  }
  setStatus({ phase: 'available', version: info.version });
  if (announced === info.version && !manualCheck) return;
  announced = info.version;
  const { response } = await showMessage({
    type: 'info',
    buttons: ['다운로드', '나중에'],
    defaultId: 0,
    cancelId: 1,
    message: `새 버전 출시 - ${info.version}`,
    detail: '내려받은 설치 파일로 앱을 응용 프로그램에 덮어쓰면 됩니다',
  });
  if (response === 0) openExternal(macDownloadUrl());
}

function onProgress(percent: number): void {
  if (status.phase !== 'downloading') return;
  const rounded = Math.floor(percent);
  if (rounded !== status.percent) setStatus({ ...status, percent: rounded });
}

function announceIfJustUpdated(): void {
  if (!process.argv.includes('--updated')) return;
  setStatus({ phase: 'updated', version: app.getVersion() });
  setTimeout(() => {
    if (status.phase === 'updated') setStatus({ phase: 'idle' });
  }, UPDATED_NOTICE_MS);
}

function check(manual: boolean): void {
  manualCheck = manual;
  autoUpdater.checkForUpdates().catch(() => {});
}

export function checkForUpdatesManually(): void {
  if (!app.isPackaged) return;
  check(true);
}

export function setupAutoUpdate(main: () => MainWindow | null): void {
  if (!app.isPackaged) return;
  getMain = main;
  autoUpdater.autoDownload = canInstall;
  autoUpdater.autoInstallOnAppQuit = canInstall;

  autoUpdater.on('update-available', (info) => void onAvailable(info));
  autoUpdater.on('download-progress', (p) => onProgress(p.percent));
  autoUpdater.on('update-downloaded', (info) => setStatus({ phase: 'ready', version: info.version }));
  autoUpdater.on('update-not-available', () => {
    if (manualCheck) void showMessage({ type: 'info', message: '최신 버전을 쓰고 있어요', detail: `버전 ${app.getVersion()}` });
  });
  autoUpdater.on('error', (err) => {
    console.error('[updater]', err);
    if (status.phase === 'downloading') setStatus({ phase: 'idle' });
    else if (status.phase === 'installing') setStatus({ phase: 'ready', version: status.version });
    if (manualCheck) void showMessage({ type: 'warning', message: '업데이트를 확인하지 못했어요', detail: String(err?.message ?? err) });
  });

  announceIfJustUpdated();
  setTimeout(() => check(false), FIRST_CHECK_DELAY_MS);
  setInterval(() => check(false), CHECK_INTERVAL_MS);
}
