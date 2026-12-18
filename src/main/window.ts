import { BaseWindow, screen, WebContentsView } from 'electron';
import type { Rect } from '../core/layout';
import { lockDownLocalView, reloadOnCrash, rendererPage, UI_WEB_PREFERENCES } from './session';
import type { PanelState, WindowState } from './store';
import { isDarkTheme, themeBackground } from './theme';

const TOOLBAR_HEIGHT = 44;
const PANEL_HEADER_HEIGHT = 88;
const PANEL_BORDER_WIDTH = 1;
const PANEL_MIN_WIDTH = 260;
export const PANEL_DEFAULT_WIDTH = 380;
const isMac = process.platform === 'darwin';

const titleBarOverlay = (background: string) => ({
  color: background,
  symbolColor: isDarkTheme() ? '#f4f4f5' : '#18181b',
  height: TOOLBAR_HEIGHT - 1,
});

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

const TRANSPARENT = '#00000000';

function addUiView(win: BaseWindow, name: string, background = themeBackground()): WebContentsView {
  const view = createUiView(name, background);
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
    titleBarStyle: 'hidden',
    ...(isMac ? { trafficLightPosition: { x: 16, y: 15 } } : { titleBarOverlay: titleBarOverlay(themeBackground()) }),
  });

  if (saved?.maximized) win.maximize();
  return { win, grid: addUiView(win, 'grid'), toolbar: addUiView(win, 'toolbar', TRANSPARENT), panel: addUiView(win, 'panel') };
}

export const uiViews = ({ toolbar, panel, grid }: MainWindow): WebContentsView[] => [toolbar, panel, grid];

export function setChromeBackground(main: MainWindow, color: string): void {
  main.win.setBackgroundColor(color);
  if (!isMac) main.win.setTitleBarOverlay(titleBarOverlay(color));
  for (const view of [main.panel, main.grid]) view.setBackgroundColor(color);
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
  fullScreen: boolean,
  toolbarDrop = 0,
): { streams: Rect; chat: Rect | null } {
  const [width, height] = win.getContentSize();
  const toolbarHeight = fullScreen ? 0 : TOOLBAR_HEIGHT;
  const panelOpen = p.open && !fullScreen;
  const bodyHeight = Math.max(0, height - toolbarHeight);
  toolbar.setVisible(!fullScreen);
  const drop = fullScreen ? 0 : Math.max(0, Math.min(toolbarDrop, height - TOOLBAR_HEIGHT));
  if (drop > 0 && win.contentView.children.at(-1) !== toolbar) {
    win.contentView.addChildView(toolbar);
    toolbar.webContents.focus();
  }
  toolbar.setBounds({ x: 0, y: 0, width, height: TOOLBAR_HEIGHT + drop });

  panel.setVisible(panelOpen);
  const panelWidth = panelOpen ? clampPanelWidth(win, p.width) : 0;
  let chat: Rect | null = null;
  if (panelOpen) {
    const x = width - panelWidth;
    panel.setBounds({ x, y: toolbarHeight, width: panelWidth, height: bodyHeight });
    if (p.tab === 'chat') {
      chat = {
        x: x + PANEL_BORDER_WIDTH,
        y: toolbarHeight + PANEL_HEADER_HEIGHT,
        width: panelWidth - PANEL_BORDER_WIDTH,
        height: Math.max(0, bodyHeight - PANEL_HEADER_HEIGHT),
      };
    }
  }
  const streams = { x: 0, y: toolbarHeight, width: Math.max(0, width - panelWidth), height: bodyHeight };
  grid.setBounds(streams);
  return { streams, chat };
}
