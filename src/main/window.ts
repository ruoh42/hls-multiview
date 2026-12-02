import { BaseWindow, screen, WebContentsView } from 'electron';
import { GAP, type Rect } from '../core/layout';
import { lockDownLocalView, reloadOnCrash, rendererPage, UI_WEB_PREFERENCES } from './session';
import type { PanelState, WindowState } from './store';
import { themeBackground } from './theme';

const TOOLBAR_HEIGHT = 44;
const PANEL_HEADER_HEIGHT = 88;
const RESIZE_HANDLE_WIDTH = 6;
const PANEL_MIN_WIDTH = 260;
export const PANEL_DEFAULT_WIDTH = 380;

export interface MainWindow {
  win: BaseWindow;
  toolbar: WebContentsView;
  panel: WebContentsView;
  grid: WebContentsView;
}

export function createUiView(name: string, background: string): WebContentsView {
  const view = new WebContentsView({ webPreferences: UI_WEB_PREFERENCES });
  view.setBackgroundColor(background);
  lockDownLocalView(view.webContents);
  reloadOnCrash(view.webContents);
  void view.webContents.loadFile(rendererPage(name));
  return view;
}

function addUiView(win: BaseWindow, name: string): WebContentsView {
  const view = createUiView(name, themeBackground());
  win.contentView.addChildView(view);
  return view;
}

function isOnScreen(s: WindowState): boolean {
  return screen.getAllDisplays().some(({ workArea: a }) => {
    const w = Math.min(s.x + s.width, a.x + a.width) - Math.max(s.x, a.x);
    const h = Math.min(s.y + s.height, a.y + a.height) - Math.max(s.y, a.y);
    return w >= 200 && h >= 100;
  });
}

export function createMainWindow(saved: WindowState | null): MainWindow {
  const bounds = saved && isOnScreen(saved) ? { x: saved.x, y: saved.y, width: saved.width, height: saved.height } : { width: 1600, height: 900 };
  const win = new BaseWindow({
    ...bounds,
    minWidth: 800,
    minHeight: 500,
    title: 'HLS Multiview',
    backgroundColor: themeBackground(),
    frame: false,
  });

  if (saved?.maximized) win.maximize();
  return { win, grid: addUiView(win, 'grid'), toolbar: addUiView(win, 'toolbar'), panel: addUiView(win, 'panel') };
}

export function setChromeBackground({ win, toolbar, panel, grid }: MainWindow, color: string): void {
  win.setBackgroundColor(color);
  for (const view of [toolbar, panel, grid]) view.setBackgroundColor(color);
}

export function windowState(win: BaseWindow): WindowState {
  const b = win.getNormalBounds();
  return { x: b.x, y: b.y, width: b.width, height: b.height, maximized: win.isMaximized() };
}

export function clampPanelWidth(win: BaseWindow, width: number): number {
  const [windowWidth] = win.getContentSize();
  return Math.round(Math.max(PANEL_MIN_WIDTH, Math.min(width, windowWidth * 0.5)));
}

export function layoutChrome(
  { win, toolbar, panel, grid }: MainWindow,
  p: PanelState,
): { streams: Rect; chat: Rect | null } {
  const [width, height] = win.getContentSize();
  const bodyHeight = Math.max(0, height - TOOLBAR_HEIGHT);
  toolbar.setBounds({ x: 0, y: 0, width, height: TOOLBAR_HEIGHT });

  panel.setVisible(p.open);
  const panelWidth = p.open ? clampPanelWidth(win, p.width) : 0;
  let chat: Rect | null = null;
  if (p.open) {
    const x = width - panelWidth;
    panel.setBounds({ x, y: TOOLBAR_HEIGHT, width: panelWidth, height: bodyHeight });
    if (p.tab === 'chat') {
      chat = {
        x: x + RESIZE_HANDLE_WIDTH,
        y: TOOLBAR_HEIGHT + PANEL_HEADER_HEIGHT,
        width: panelWidth - RESIZE_HANDLE_WIDTH,
        height: Math.max(0, bodyHeight - PANEL_HEADER_HEIGHT),
      };
    }
  }
  const streams = { x: 0, y: TOOLBAR_HEIGHT, width: Math.max(0, width - panelWidth - (p.open ? GAP : 0)), height: bodyHeight };
  grid.setBounds(streams);
  return { streams, chat };
}
