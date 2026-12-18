import { contextBridge, ipcRenderer } from 'electron';
import { IPC, type UiCommand, type UiState, type UpdateStatus } from '../shared/ipc';
import type { ChannelHit } from '../core/search';
import type { Tile } from '../shared/types';

const on =
  <T>(channel: string) =>
  (cb: (value: T) => void): void => {
    ipcRenderer.on(channel, (_e, value: T) => cb(value));
  };

const api = {
  platform: process.platform,
  getState: (): Promise<UiState> => ipcRenderer.invoke(IPC.getState),
  getTiles: (): Promise<Tile[]> => ipcRenderer.invoke(IPC.getTiles),
  send: (cmd: UiCommand): void => ipcRenderer.send(IPC.command, cmd),
  onState: on<UiState>(IPC.state),
  onNotice: on<string>(IPC.notice),
  onEditGroup: on<string>(IPC.editGroup),
  onTiles: on<Tile[]>(IPC.tiles),
  onSettingsShown: on<void>(IPC.settingsShown),
  getUpdate: (): Promise<UpdateStatus | null> => ipcRenderer.invoke(IPC.getUpdate),
  searchChannels: (query: string): Promise<ChannelHit[] | null> => ipcRenderer.invoke(IPC.searchChannels, query),
  onUpdate: on<UpdateStatus>(IPC.update),
};

contextBridge.exposeInMainWorld('chzzk', api);

export type ChzzkApi = typeof api;
