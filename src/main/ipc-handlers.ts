import { ipcMain, type WebContents } from 'electron';
import { IPC, type UiCommand } from '../shared/ipc';
import {
  FIXED_SCOPES,
  includes,
  isObj,
  LAYOUT_MODES,
  PANEL_TABS,
  RESIZE_PHASES,
  STREAM_ACTIONS,
  WINDOW_ACTIONS,
  type ViewScope,
} from '../shared/types';
import { isChannelId } from '../core/channel';
import { SEARCH_QUERY_MAX } from '../core/search';
import { sanitizeSettings } from '../core/settings';
import type { Controller } from './controller';
import { updateStatus } from './updater';

function isScope(v: unknown): v is ViewScope {
  if (!isObj(v)) return false;
  if (includes(FIXED_SCOPES, v.kind)) return true;
  return (
    v.kind === 'groups' &&
    Array.isArray(v.groupIds) &&
    v.groupIds.length > 0 &&
    v.groupIds.every((id) => typeof id === 'string')
  );
}

const isCount = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;

function parseCommand(c: unknown): UiCommand | null {
  if (!isObj(c)) return null;
  switch (c.type) {
    case 'add-channel':
      return typeof c.input === 'string' ? { type: c.type, input: c.input } : null;
    case 'toolbar-drop':
      return isCount(c.height) ? { type: c.type, height: c.height } : null;
    case 'select-scope':
      return isScope(c.scope) ? { type: c.type, scope: c.scope } : null;
    case 'set-layout':
      return includes(LAYOUT_MODES, c.layout) ? { type: c.type, layout: c.layout } : null;
    case 'stream':
      return includes(STREAM_ACTIONS, c.action) && isChannelId(c.channelId)
        ? { type: c.type, action: c.action, channelId: c.channelId }
        : null;
    case 'player-problem':
      return isChannelId(c.channelId) ? { type: c.type, channelId: c.channelId } : null;
    case 'frame-stats':
      return isCount(c.dropped) && isCount(c.total) && c.dropped <= c.total
        ? { type: c.type, dropped: c.dropped, total: c.total }
        : null;
    case 'panel-tab':
      return includes(PANEL_TABS, c.tab) ? { type: c.type, tab: c.tab } : null;
    case 'select-chat':
      return isChannelId(c.channelId) ? { type: c.type, channelId: c.channelId, open: c.open === true } : null;
    case 'set-settings':
      return { type: c.type, settings: sanitizeSettings(c.settings) };
    case 'panel-resize':
      return includes(RESIZE_PHASES, c.phase) && typeof c.screenX === 'number' && Number.isFinite(c.screenX)
        ? { type: c.type, phase: c.phase, screenX: c.screenX }
        : null;
    case 'group-menu':
      return typeof c.groupId === 'string' ? { type: c.type, groupId: c.groupId } : null;
    case 'rename-group':
      return typeof c.groupId === 'string' && typeof c.name === 'string'
        ? { type: c.type, groupId: c.groupId, name: c.name }
        : null;
    case 'window':
      return includes(WINDOW_ACTIONS, c.action) ? { type: c.type, action: c.action } : null;
    case 'toggle-panel':
    case 'panel-reset-width':
    case 'new-group':
    case 'login':
    case 'account-menu':
    case 'open-settings':
    case 'close-settings':
    case 'update-action':
      return { type: c.type };
    default:
      return null;
  }
}

export function registerIpc(getController: () => Controller | null): void {
  const appUi = (sender: WebContents) => {
    const c = getController();
    return c?.isAppUi(sender) ? c : null;
  };
  const answer = <T>(channel: string, get: (c: Controller) => T, fallback: T) =>
    ipcMain.handle(channel, (e) => {
      const c = appUi(e.sender);
      return c ? get(c) : fallback;
    });

  answer(IPC.getState, (c) => c.uiState(), null);
  answer(IPC.getUpdate, () => updateStatus(), null);
  answer(IPC.getTiles, (c) => c.tilesPayload(), []);

  ipcMain.handle(IPC.searchChannels, (e, query: unknown) => {
    const c = appUi(e.sender);
    const q = typeof query === 'string' ? query.trim().slice(0, SEARCH_QUERY_MAX) : '';
    return c && q ? c.searchChannels(q) : [];
  });

  ipcMain.on(IPC.command, (e, raw: unknown) => {
    const c = appUi(e.sender);
    if (!c) return;
    const cmd = parseCommand(raw);
    if (cmd) c.handle(cmd);
  });
}
