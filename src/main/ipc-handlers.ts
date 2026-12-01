import { ipcMain } from 'electron';
import { IPC, type UiCommand } from '../shared/ipc';
import {
  FIXED_SCOPES,
  includes,
  LAYOUT_MODES,
  PANEL_TABS,
  RESIZE_PHASES,
  STREAM_ACTIONS,
  WINDOW_ACTIONS,
  type ViewScope,
} from '../shared/types';
import { isChannelId } from '../core/channel';
import { sanitizeSettings } from '../core/settings';
import type { Controller } from './controller';

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;
const isChannel = (v: unknown): v is string => typeof v === 'string' && isChannelId(v);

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

function parseCommand(c: unknown): UiCommand | null {
  if (!isObj(c)) return null;
  switch (c.type) {
    case 'add-channel':
      return typeof c.input === 'string' ? { type: c.type, input: c.input } : null;
    case 'select-scope':
      return isScope(c.scope) ? { type: c.type, scope: c.scope } : null;
    case 'set-layout':
      return includes(LAYOUT_MODES, c.layout) ? { type: c.type, layout: c.layout } : null;
    case 'stream':
      return includes(STREAM_ACTIONS, c.action) && isChannel(c.channelId)
        ? { type: c.type, action: c.action, channelId: c.channelId }
        : null;
    case 'player-problem':
      return isChannel(c.channelId) ? { type: c.type, channelId: c.channelId } : null;
    case 'panel-tab':
      return includes(PANEL_TABS, c.tab) ? { type: c.type, tab: c.tab } : null;
    case 'select-chat':
      return isChannel(c.channelId) ? { type: c.type, channelId: c.channelId, open: c.open === true } : null;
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
    case 'logout':
    case 'open-settings':
    case 'close-settings':
      return { type: c.type };
    default:
      return null;
  }
}

export function registerIpc(getController: () => Controller | null): void {
  ipcMain.handle(IPC.getState, (e) => {
    const c = getController();
    return c?.isAppUi(e.sender) ? c.uiState() : null;
  });

  ipcMain.handle(IPC.getTiles, (e) => {
    const c = getController();
    return c?.isAppUi(e.sender) ? c.tilesPayload() : [];
  });

  ipcMain.on(IPC.command, (e, raw: unknown) => {
    const c = getController();
    if (!c?.isAppUi(e.sender)) return;
    const cmd = parseCommand(raw);
    if (cmd) c.handle(cmd);
  });
}
