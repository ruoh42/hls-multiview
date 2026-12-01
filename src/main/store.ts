import { app } from 'electron';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { isChannelId } from '../core/channel';
import type { GroupsSnapshot } from '../core/groups';
import { sanitizeSettings } from '../core/settings';
import { FIXED_SCOPES, GROUP_NAME_MAX, includes, type Group, type PanelTab, type Settings, type ViewScope } from '../shared/types';

const STATE_VERSION = 2;
const V1_DEFAULT_GROUP = 'default';
const SAVE_DELAY_MS = 500;

export interface WindowState {
  x: number;
  y: number;
  width: number;
  height: number;
  maximized: boolean;
}

export interface PanelState {
  open: boolean;
  width: number;
  tab: PanelTab;
}

interface SavedState extends GroupsSnapshot {
  window: WindowState | null;
  panel: PanelState;
  chatChannel: string | null;
  settings: Settings;
}

export interface LoadedState extends Partial<Omit<SavedState, 'settings'>> {
  settings?: Partial<Settings>;
}

const file = () => path.join(app.getPath('userData'), 'state.json');

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;
const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isChannel = (v: unknown): v is string => typeof v === 'string' && isChannelId(v);
const channelOrNull = (v: unknown) => (isChannel(v) ? v : null);
const parseChannelList = (v: unknown): string[] => (Array.isArray(v) ? [...new Set(v.filter(isChannel))] : []);

function parseGroups(v: unknown): Group[] {
  if (!Array.isArray(v)) return [];
  const seen = new Set<string>();
  const groups: Group[] = [];
  for (const g of v) {
    if (!isObj(g) || typeof g.id !== 'string' || typeof g.name !== 'string' || seen.has(g.id)) continue;
    seen.add(g.id);
    const channelIds = parseChannelList(g.channelIds);
    groups.push({ id: g.id, name: g.name.trim().slice(0, GROUP_NAME_MAX) || '그룹', channelIds });
  }
  return groups;
}

function parseScope(v: unknown): ViewScope {
  if (isObj(v) && v.kind === 'groups' && Array.isArray(v.groupIds)) {
    const ids = v.groupIds.filter((id): id is string => typeof id === 'string');
    if (ids.length) return { kind: 'groups', groupIds: ids };
  }
  if (isObj(v) && includes(FIXED_SCOPES, v.kind)) return { kind: v.kind };
  return { kind: 'recent' };
}

function parseWindow(v: unknown): WindowState | null {
  if (!isObj(v) || !num(v.x) || !num(v.y) || !num(v.width) || !num(v.height)) return null;
  if (v.width < 400 || v.height < 300) return null;
  return { x: v.x, y: v.y, width: v.width, height: v.height, maximized: v.maximized === true };
}

export function loadState(): LoadedState {
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(file(), 'utf8'));
  } catch {
    return {};
  }
  if (!isObj(raw) || (raw.version !== STATE_VERSION && raw.version !== 1)) return {};
  const panel = isObj(raw.panel) ? raw.panel : {};
  let groups = parseGroups(raw.groups);
  let recent = parseChannelList(raw.recent);
  if (raw.version === 1) {
    recent = [...new Set(groups.flatMap((g) => g.channelIds))];
    groups = groups.filter((g) => g.id !== V1_DEFAULT_GROUP);
  }
  return {
    recent,
    groups,
    scope: parseScope(raw.scope),
    layout: raw.layout === 'focus' ? 'focus' : 'grid',
    mainChannel: channelOrNull(raw.mainChannel),
    window: parseWindow(raw.window),
    panel: {
      open: panel.open !== false,
      width: num(panel.width) ? panel.width : 0,
      tab: panel.tab === 'chat' ? 'chat' : 'list',
    },
    chatChannel: channelOrNull(raw.chatChannel),
    settings: sanitizeSettings(raw.settings),
  };
}

export class StateSaver {
  private timer: NodeJS.Timeout | null = null;
  private pending: string | null = null;
  private lastWritten = '';

  schedule(state: SavedState): void {
    const json = JSON.stringify({ version: STATE_VERSION, ...state }, null, 2);
    if (json === this.lastWritten && !this.pending) return;
    this.pending = json;
    this.timer ??= setTimeout(() => this.flush(), SAVE_DELAY_MS);
  }

  flush(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    if (!this.pending) return;
    const target = file();
    const tmp = target + '.tmp';
    try {
      mkdirSync(path.dirname(target), { recursive: true });
      writeFileSync(tmp, this.pending);
      renameSync(tmp, target);
      this.lastWritten = this.pending;
      this.pending = null;
    } catch (err) {
      console.error('[store] 저장 실패', err);
    }
  }
}
