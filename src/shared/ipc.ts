import type {
  Account,
  AccountFeed,
  FeedStatus,
  FocusStrip,
  Group,
  LayoutMode,
  PanelTab,
  ResizePhase,
  Settings,
  StreamAction,
  StreamInfo,
  ViewScope,
  WindowAction,
} from './types';

export const IPC = {
  getState: 'ui:get-state',
  state: 'ui:state',
  command: 'ui:command',
  notice: 'ui:notice',
  tiles: 'ui:tiles',
  getTiles: 'ui:get-tiles',
  editGroup: 'ui:edit-group',
  settingsShown: 'ui:settings-shown',
  update: 'ui:update',
  getUpdate: 'ui:get-update',
  searchChannels: 'ui:search-channels',
} as const;

export type UpdateStatus =
  | { phase: 'idle' }
  | { phase: 'downloading'; version: string; percent: number }
  | { phase: 'available'; version: string }
  | { phase: 'ready'; version: string }
  | { phase: 'installing'; version: string }
  | { phase: 'updated'; version: string };

export interface UiState {
  groups: Pick<Group, 'id' | 'name'>[];
  scope: ViewScope;
  layout: LayoutMode;
  loggedIn: boolean;
  streams: StreamInfo[];
  panelOpen: boolean;
  panelTab: PanelTab;
  chatChannel: string | null;
  settings: Settings;
  fullScreen: boolean;
  account: Account | null;
  canRemove: boolean;
  feedStatus: Record<AccountFeed, FeedStatus>;
  focusStrip: FocusStrip;
}

export type UiCommand =
  | { type: 'add-channel'; input: string }
  | { type: 'toolbar-drop'; height: number }
  | { type: 'select-scope'; scope: ViewScope }
  | { type: 'set-layout'; layout: LayoutMode }
  | { type: 'stream'; action: StreamAction; channelId: string }
  | { type: 'player-problem'; channelId: string }
  | { type: 'frame-stats'; dropped: number; total: number }
  | { type: 'toggle-panel' }
  | { type: 'panel-tab'; tab: PanelTab }
  | { type: 'select-chat'; channelId: string; open: boolean }
  | { type: 'set-settings'; settings: Partial<Settings> }
  | { type: 'panel-resize'; phase: ResizePhase; screenX: number }
  | { type: 'panel-reset-width' }
  | { type: 'new-group' }
  | { type: 'group-menu'; groupId: string }
  | { type: 'rename-group'; groupId: string; name: string }
  | { type: 'login' }
  | { type: 'account-menu' }
  | { type: 'open-settings' }
  | { type: 'close-settings' }
  | { type: 'update-action' }
  | { type: 'window'; action: WindowAction };
