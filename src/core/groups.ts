import { GROUP_NAME_MAX, type AccountFeed, type Group, type LayoutMode, type ViewScope } from '../shared/types';

export interface GroupsSnapshot {
  recent: string[];
  groups: Group[];
  scope: ViewScope;
  layout: LayoutMode;
  mainChannel: string | null;
}

const newId = () => 'g-' + crypto.randomUUID().slice(0, 8);

export class GroupsModel {
  recent: string[] = [];
  groups: Group[] = [];
  scope: ViewScope = { kind: 'recent' };
  layout: LayoutMode = 'grid';
  mainChannel: string | null = null;
  private feeds: Record<AccountFeed, string[]> = { following: [], subscribed: [] };

  snapshot(): GroupsSnapshot {
    return {
      recent: [...this.recent],
      groups: this.groups.map((g) => ({ ...g, channelIds: [...g.channelIds] })),
      scope: this.scope,
      layout: this.layout,
      mainChannel: this.mainChannel,
    };
  }

  restore(s: Partial<GroupsSnapshot>): void {
    if (s.recent) this.recent = [...s.recent];
    if (s.groups) this.groups = s.groups;
    this.layout = s.layout ?? 'grid';
    this.mainChannel = s.mainChannel ?? null;
    this.setScope(s.scope ?? { kind: 'recent' });
  }

  private selectedGroups(): Group[] {
    const scope = this.scope;
    return scope.kind === 'groups' ? this.groups.filter((g) => scope.groupIds.includes(g.id)) : [];
  }

  visibleChannels(): string[] {
    switch (this.scope.kind) {
      case 'recent':
        return [...this.recent];
      case 'following':
      case 'subscribed':
        return [...this.feeds[this.scope.kind]];
      case 'groups':
        return [...new Set(this.selectedGroups().flatMap((g) => g.channelIds))];
    }
  }

  canRemove(): boolean {
    return this.scope.kind === 'recent' || this.scope.kind === 'groups';
  }

  setFeed(feed: AccountFeed, channelIds: string[]): boolean {
    const prev = this.feeds[feed];
    const next = new Set(channelIds);
    const kept = prev.filter((id) => next.has(id));
    const keptSet = new Set(kept);
    const merged = [...kept, ...channelIds.filter((id) => !keptSet.has(id))];
    if (merged.length === prev.length && merged.every((id, i) => id === prev[i])) return false;
    this.feeds[feed] = merged;
    return this.scope.kind === feed;
  }

  orderedChannels(): string[] {
    const ids = this.visibleChannels();
    if (this.layout !== 'focus') return ids;
    const main = this.currentMain(ids);
    return main ? [main, ...ids.filter((id) => id !== main)] : ids;
  }

  currentMain(ids = this.visibleChannels()): string | null {
    return this.mainChannel && ids.includes(this.mainChannel) ? this.mainChannel : (ids[0] ?? null);
  }

  focusedMain(): string | null {
    return this.layout === 'focus' ? this.currentMain() : null;
  }

  addChannel(channelId: string): 'added' | 'duplicate' {
    const group = this.selectedGroups()[0];
    if (group) {
      if (group.channelIds.includes(channelId)) return 'duplicate';
      group.channelIds.push(channelId);
      if (!this.recent.includes(channelId)) this.recent.unshift(channelId);
      return 'added';
    }
    const wasFeed = this.scope.kind !== 'recent';
    this.scope = { kind: 'recent' };
    if (this.recent.includes(channelId)) return wasFeed ? 'added' : 'duplicate';
    this.recent.unshift(channelId);
    return 'added';
  }

  removeChannel(channelId: string): void {
    if (this.scope.kind === 'recent') {
      this.recent = this.recent.filter((id) => id !== channelId);
      return;
    }
    for (const g of this.selectedGroups()) {
      g.channelIds = g.channelIds.filter((id) => id !== channelId);
    }
  }

  setScope(scope: ViewScope): void {
    if (scope.kind !== 'groups') {
      this.scope = { kind: scope.kind };
      return;
    }
    const ids = scope.groupIds.filter((id) => this.groups.some((g) => g.id === id));
    this.scope = ids.length ? { kind: 'groups', groupIds: ids } : { kind: 'recent' };
  }

  createGroup(): Group {
    const names = new Set(this.groups.map((g) => g.name));
    let n = this.groups.length + 1;
    while (names.has(`그룹 ${n}`)) n++;
    let id = newId();
    while (this.group(id)) id = newId();
    const group: Group = { id, name: `그룹 ${n}`, channelIds: [] };
    this.groups.push(group);
    return group;
  }

  renameGroup(groupId: string, name: string): boolean {
    const group = this.group(groupId);
    const trimmed = name.trim().slice(0, GROUP_NAME_MAX);
    if (!group || !trimmed) return false;
    group.name = trimmed;
    return true;
  }

  deleteGroup(groupId: string): boolean {
    const before = this.groups.length;
    this.groups = this.groups.filter((g) => g.id !== groupId);
    this.setScope(this.scope);
    return this.groups.length < before;
  }

  group(groupId: string): Group | undefined {
    return this.groups.find((g) => g.id === groupId);
  }

  setMembership(channelId: string, groupId: string, member: boolean): void {
    const group = this.group(groupId);
    if (!group) return;
    const has = group.channelIds.includes(channelId);
    if (member && !has) group.channelIds.push(channelId);
    if (!member && has) group.channelIds = group.channelIds.filter((id) => id !== channelId);
  }
}

export function toggleScope(scope: ViewScope, groupId: string): ViewScope {
  if (scope.kind !== 'groups') return { kind: 'groups', groupIds: [groupId] };
  const ids = scope.groupIds.includes(groupId) ? scope.groupIds.filter((id) => id !== groupId) : [...scope.groupIds, groupId];
  return ids.length ? { kind: 'groups', groupIds: ids } : { kind: 'recent' };
}
