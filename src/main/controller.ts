import { dialog, Menu, nativeTheme, screen, type MenuItemConstructorOptions } from 'electron';
import { USER_STATUS_URL } from '../shared/chzzk';
import { IPC, type UiCommand, type UiState } from '../shared/ipc';
import {
  ACCOUNT_FEEDS,
  DEFAULT_SETTINGS,
  includes,
  type PanelTab,
  type ResizePhase,
  type Settings,
  type StreamAction,
  type Tile,
  type Account,
  type LayoutMode,
  type WindowAction,
} from '../shared/types';
import { AccountFeeds, parseUserStatus } from '../core/account';
import { parseChannelInput } from '../core/channel';
import { channelSearchUrl, parseChannelSearch, type ChannelHit } from '../core/search';
import { GroupsModel } from '../core/groups';
import { focusLayout, focusStrip, gridLayout, type Rect } from '../core/layout';
import { volumeGain } from '../core/settings';
import { StreamManager } from '../core/streams';
import { Auth } from './auth';
import { ChatManager } from './chat';
import { ResourceMonitor, type Pressure } from './resources';
import { fetchLiveJson } from './session';
import { SettingsOverlay } from './settings';
import { StateSaver, type LoadedState } from './store';
import { applyTheme, isDarkTheme, themeBackground } from './theme';
import { runUpdateAction } from './updater';
import { clampPanelWidth, layoutChrome, PANEL_DEFAULT_WIDTH, setChromeBackground, uiViews, windowState, type MainWindow } from './window';

const RECOVER_INTERVAL_MS = 15_000;
const DEGRADE_COOLDOWN_MS = 15_000;
const MAX_QUALITY_PENALTY = 2;
const RESIZE_POLL_MS = 16;
const RESIZE_MAX_MS = 60_000;
const PUSH_DELAY_MS = 100;

export class Controller {
  private model = new GroupsModel();
  private streams: StreamManager;
  private auth: Auth;
  private monitor: ResourceMonitor;
  private chat: ChatManager;
  private feeds: AccountFeeds;
  private panelOpen = true;
  private panelTab: PanelTab = 'list';
  private panelWidth = PANEL_DEFAULT_WIDTH;
  private chatChannel: string | null = null;
  private layoutBeforeSingle: LayoutMode = 'grid';
  private account: Account | null = null;
  private settings: Settings = DEFAULT_SETTINGS;
  private settingsOverlay: SettingsOverlay;
  private resize: { startX: number; startWidth: number; poll: NodeJS.Timeout; startedAt: number } | null = null;
  private area: Rect = { x: 0, y: 0, width: 0, height: 0 };
  private qualityPenalty = 0;
  private lastRecoverAt = 0;
  private lastDegradeAt = 0;
  private pushTimer: NodeJS.Timeout | null = null;
  private lastStateJson = '';
  private lastTilesJson = '';
  private saver = new StateSaver();
  private toolbarDrop = 0;

  constructor(
    private main: MainWindow,
    saved: LoadedState = {},
  ) {
    this.restore(saved);
    this.streams = new StreamManager(fetchLiveJson, () => this.schedulePush());
    this.chat = new ChatManager(main.win);
    this.applyChatPrefs();
    this.settingsOverlay = new SettingsOverlay(main.win);
    this.feeds = new AccountFeeds(
      fetchLiveJson,
      (feed, ids) => {
        if (this.model.setFeed(feed, ids)) this.refresh();
      },
      () => this.schedulePush(),
    );
    this.auth = new Auth((loggedIn, persistent) => {
      if (loggedIn && !persistent) this.notify('재시작 시 로그아웃됩니다');
      this.feeds.setLoggedIn(loggedIn);
      this.streams.refreshAll();
      this.chat.reload();
      if (!loggedIn) this.leaveAccountFeed();
      void this.loadAccount();
      this.pushState();
    });
    void this.auth.ready.then(() => {
      if (!this.auth.loggedIn) this.leaveAccountFeed();
      void this.loadAccount();
    });
    this.monitor = new ResourceMonitor((pressure) => this.onPressure(pressure));
    main.win.on('close', () => {
      this.save();
      this.saver.flush();
    });
    const onThemeUpdated = () => this.applyBackground();
    nativeTheme.on('updated', onThemeUpdated);
    main.win.on('enter-full-screen', () => this.relayout());
    main.win.on('leave-full-screen', () => this.relayout());
    main.win.on('closed', () => {
      nativeTheme.off('updated', onThemeUpdated);
      this.monitor.stop();
      this.streams.stop();
      this.feeds.stop();
    });
    main.win.on('resize', () => this.relayout());
    main.win.on('move', () => this.save());
    this.refresh();
  }

  private restore(saved: LoadedState): void {
    this.model.restore(saved);
    if (saved.panel) {
      this.panelOpen = saved.panel.open;
      this.panelTab = saved.panel.tab;
      if (saved.panel.width > 0) this.panelWidth = saved.panel.width;
    }
    this.chatChannel = saved.chatChannel ?? null;
    this.settings = { ...DEFAULT_SETTINGS, ...saved.settings };
  }

  private save(): void {
    this.saver.schedule(() => ({
      ...this.model.snapshot(),
      window: windowState(this.main.win),
      panel: { open: this.panelOpen, width: this.panelWidth, tab: this.panelTab },
      chatChannel: this.chatChannel,
      settings: this.settings,
    }));
  }

  isAppUi(sender: Electron.WebContents): boolean {
    return uiViews(this.main).some((v) => v.webContents === sender) || sender === this.settingsOverlay.webContents;
  }

  uiState(): UiState {
    const main = this.model.focusedMain();
    return {
      groups: this.model.groups.map(({ id, name }) => ({ id, name })),
      scope: this.model.scope,
      layout: this.model.layout,
      loggedIn: this.auth.loggedIn,
      streams: this.model.orderedChannels().map((channelId) => ({
        channelId,
        ...this.streams.info(channelId),
        isMain: channelId === main,
      })),
      panelOpen: this.panelOpen,
      panelTab: this.panelTab,
      chatChannel: this.chatChannel,
      settings: this.settings,
      fullScreen: this.main.win.isFullScreen(),
      account: this.auth.loggedIn ? this.account : null,
      canRemove: this.model.canRemove(),
      feedStatus: { ...this.feeds.status },
      focusStrip: focusStrip(this.area),
    };
  }

  handle(cmd: UiCommand): void {
    switch (cmd.type) {
      case 'add-channel': {
        const channelId = parseChannelInput(cmd.input);
        if (!channelId) return this.notify('올바른 채널 ID 또는 주소가 아닙니다');
        if (this.model.addChannel(channelId) === 'duplicate') return this.notify('이미 추가된 채널입니다');
        return this.refresh();
      }
      case 'toolbar-drop':
        this.toolbarDrop = cmd.height;
        return this.relayout();
      case 'select-scope': {
        const feed = includes(ACCOUNT_FEEDS, cmd.scope.kind) ? cmd.scope.kind : null;
        if (feed && !this.auth.loggedIn) return;
        this.model.setScope(cmd.scope);
        if (feed) this.feeds.refreshIfStale(feed);
        return this.refresh();
      }
      case 'set-layout':
        return this.setLayout(cmd.layout);
      case 'stream':
        return this.streamAction(cmd.action, cmd.channelId);
      case 'player-problem':
        this.lastTilesJson = '';
        return this.streams.playerProblem(cmd.channelId);
      case 'frame-stats':
        return this.monitor.reportFrames(cmd.dropped, cmd.total);
      case 'new-group': {
        const group = this.model.createGroup();
        this.model.setScope({ kind: 'groups', groupIds: [group.id] });
        this.refresh();
        return this.main.toolbar.webContents.send(IPC.editGroup, group.id);
      }
      case 'group-menu':
        return this.showGroupMenu(cmd.groupId);
      case 'rename-group':
        if (this.model.renameGroup(cmd.groupId, cmd.name)) this.pushState();
        return;
      case 'login':
        return this.auth.openLoginWindow(this.main.win);
      case 'account-menu':
        return this.showAccountMenu();
      case 'toggle-panel':
        this.panelOpen = !this.panelOpen;
        return this.refresh();
      case 'panel-tab':
        this.panelTab = cmd.tab;
        if (cmd.tab === 'chat' && !this.chatChannel) this.chatChannel = this.model.orderedChannels()[0] ?? null;
        return this.relayout();
      case 'select-chat':
        return this.selectChat(cmd.channelId, cmd.open);
      case 'set-settings':
        return this.applySettings(cmd.settings);
      case 'panel-resize':
        return this.onPanelResize(cmd.phase, cmd.screenX);
      case 'panel-reset-width':
        this.panelWidth = PANEL_DEFAULT_WIDTH;
        return this.relayout();
      case 'open-settings':
        return this.settingsOverlay.open();
      case 'close-settings':
        this.settingsOverlay.close();
        return this.main.toolbar.webContents.focus();
      case 'window':
        return this.windowAction(cmd.action);
      case 'update-action':
        return runUpdateAction();
    }
  }

  async searchChannels(query: string): Promise<ChannelHit[] | null> {
    try {
      return parseChannelSearch(await fetchLiveJson(channelSearchUrl(query)));
    } catch {
      return null;
    }
  }

  private setLayout(layout: LayoutMode): void {
    if (layout === 'single' && this.model.layout !== 'single') this.layoutBeforeSingle = this.model.layout;
    if (this.model.layout === 'grid' && layout !== 'grid' && this.chatChannel) this.model.mainChannel = this.chatChannel;
    this.model.layout = layout;
    this.refresh();
  }

  private async loadAccount(): Promise<void> {
    if (!this.auth.loggedIn) {
      this.account = null;
      return;
    }
    try {
      this.account = parseUserStatus(await fetchLiveJson(USER_STATUS_URL));
    } catch {
      this.account = null;
    }
    this.pushState();
  }

  private showAccountMenu(): void {
    const name = this.account?.nickname;
    Menu.buildFromTemplate([
      ...(name ? [{ label: name, enabled: false }, { type: 'separator' as const }] : []),
      { label: '로그아웃', click: () => void this.auth.logout() },
    ]).popup({ window: this.main.win });
  }

  private leaveAccountFeed(): void {
    if (!includes(ACCOUNT_FEEDS, this.model.scope.kind)) return;
    this.model.setScope({ kind: 'recent' });
    this.refresh();
  }

  private windowAction(action: WindowAction): void {
    const { win } = this.main;
    switch (action) {
      case 'fullscreen':
        return win.setFullScreen(!win.isFullScreen());
      case 'exit-fullscreen':
        if (win.isFullScreen()) win.setFullScreen(false);
        return;
    }
  }

  private applyBackground(): void {
    const color = themeBackground();
    setChromeBackground(this.main, color);
    this.chat.setBackground(color);
    this.applyChatPrefs();
  }

  private applyChatPrefs(): void {
    this.chat.setPrefs({ dark: isDarkTheme(), scale: this.settings.chatScale, cleanBot: this.settings.cleanBot });
  }

  private applySettings(partial: Partial<Settings>): void {
    const prev = this.settings;
    const next = { ...prev, ...partial };
    this.settings = next;
    this.applyChatPrefs();
    if (next.theme !== prev.theme) applyTheme(next.theme);
    if (!next.autoDegrade && prev.autoDegrade) {
      this.qualityPenalty = 0;
      while (this.streams.wakeOne(this.model.orderedChannels()));
    }
    this.pushState();
  }

  private selectChat(channelId: string, open: boolean, watch = true): void {
    if (!this.model.visibleChannels().includes(channelId)) return;
    if (watch && this.model.layout !== 'grid') this.focusOn(channelId);
    else this.chatChannel = channelId;
    if (open) {
      this.panelOpen = true;
      this.panelTab = 'chat';
    }
    this.relayout();
  }

  private focusOn(channelId: string): void {
    this.chatChannel = channelId;
    this.model.mainChannel = channelId;
    this.streams.wake(channelId);
  }

  private audioChannel(): string | null {
    return this.model.layout === 'grid' ? this.chatChannel : this.model.focusedMain();
  }

  private onPanelResize(phase: ResizePhase, screenX: number): void {
    const stop = () => {
      if (!this.resize) return;
      clearInterval(this.resize.poll);
      this.resize = null;
    };
    if (phase === 'start') {
      stop();
      const poll = setInterval(() => {
        if (!this.resize || Date.now() - this.resize.startedAt > RESIZE_MAX_MS) return stop();
        this.resizeTo(screen.getCursorScreenPoint().x);
      }, RESIZE_POLL_MS);
      this.resize = { startX: screenX, startWidth: this.panelWidth, poll, startedAt: Date.now() };
      return;
    }
    if (!this.resize) return;
    this.resizeTo(screenX);
    if (phase === 'end') stop();
  }

  private resizeTo(screenX: number): void {
    if (!this.resize) return;
    const width = clampPanelWidth(this.main.win, this.resize.startWidth + (this.resize.startX - screenX));
    if (width === this.panelWidth) return;
    this.panelWidth = width;
    this.relayout();
  }

  private streamAction(action: StreamAction, channelId: string): void {
    if (!this.model.visibleChannels().includes(channelId)) return;
    switch (action) {
      case 'reload':
        return this.streams.reload(channelId);
      case 'wake':
        return this.streams.wake(channelId);
      case 'promote':
        this.focusOn(channelId);
        if (this.model.layout === 'grid') this.model.layout = 'focus';
        return this.refresh();
      case 'toggle-single':
        if (this.model.layout === 'single') return this.setLayout(this.layoutBeforeSingle);
        this.focusOn(channelId);
        return this.setLayout('single');
      case 'remove':
        if (!this.model.canRemove()) return;
        this.model.removeChannel(channelId);
        return this.refresh();
      case 'menu':
        return this.showMenu(channelId);
    }
  }

  private showMenu(channelId: string): void {
    const groupItems: MenuItemConstructorOptions[] = this.model.groups.length
      ? this.model.groups.map((g) => ({
          label: g.name,
          type: 'checkbox',
          checked: g.channelIds.includes(channelId),
          click: (item) => {
            this.model.setMembership(channelId, g.id, item.checked);
            this.refresh();
          },
        }))
      : [{ label: '그룹이 없습니다', enabled: false }];
    const closeItems: MenuItemConstructorOptions[] = this.model.canRemove()
      ? [{ type: 'separator' }, { label: '방송 닫기', click: () => this.streamAction('remove', channelId) }]
      : [];
    Menu.buildFromTemplate([
      { label: '크게 보기', click: () => this.streamAction('promote', channelId) },
      { label: '채팅창 열기', click: () => this.selectChat(channelId, true, false) },
      { label: '새로고침', click: () => this.streamAction('reload', channelId) },
      { type: 'separator' },
      { label: '그룹', submenu: groupItems },
      ...closeItems,
    ]).popup({ window: this.main.win });
  }

  private showGroupMenu(groupId: string): void {
    const group = this.model.group(groupId);
    if (!group) return;
    Menu.buildFromTemplate([
      { label: '이름 변경', click: () => this.main.toolbar.webContents.send(IPC.editGroup, groupId) },
      { label: '그룹 삭제', click: () => void this.confirmDeleteGroup(groupId) },
    ]).popup({ window: this.main.win });
  }

  private async confirmDeleteGroup(groupId: string): Promise<void> {
    const group = this.model.group(groupId);
    if (!group) return;
    if (group.channelIds.length > 0) {
      const { response } = await dialog.showMessageBox(this.main.win, {
        type: 'warning',
        buttons: ['삭제', '취소'],
        defaultId: 1,
        cancelId: 1,
        message: `'${group.name}' 그룹을 삭제할까요?`,
        detail: `방송 ${group.channelIds.length}개가 그룹에서 제외됩니다.`,
      });
      if (response !== 0) return;
    }
    if (this.model.deleteGroup(groupId)) this.refresh();
  }

  private onPressure(pressure: Pressure): void {
    if (!this.settings.autoDegrade) return;
    const now = Date.now();
    const order = this.model.orderedChannels();
    if (pressure === 'high') {
      if (now - this.lastDegradeAt < DEGRADE_COOLDOWN_MS) return;
      this.lastDegradeAt = this.lastRecoverAt = now;
      if (this.qualityPenalty < MAX_QUALITY_PENALTY) {
        this.qualityPenalty++;
        this.schedulePush();
      } else {
        const audio = this.audioChannel();
        this.streams.sleepOne(new Set(audio ? [audio] : []), order);
      }
      return;
    }
    if (pressure !== 'low' || now - this.lastRecoverAt < RECOVER_INTERVAL_MS) return;
    if (this.streams.sleepingCount() > 0) {
      this.streams.wakeOne(order);
    } else if (this.qualityPenalty > 0) {
      this.qualityPenalty--;
      this.schedulePush();
    } else {
      return;
    }
    this.lastRecoverAt = now;
  }

  private refresh(): void {
    const visible = this.model.visibleChannels();
    this.streams.sync(visible);
    this.chat.retain(visible);
    if (this.chatChannel && !visible.includes(this.chatChannel)) this.chatChannel = null;
    if (this.panelTab === 'chat' && !this.chatChannel) this.chatChannel = this.model.orderedChannels()[0] ?? null;
    this.relayout();
  }

  private relayout(): void {
    const panel = { open: this.panelOpen, width: this.panelWidth, tab: this.panelTab };
    const { streams, chat } = layoutChrome(this.main, panel, this.main.win.isFullScreen(), this.toolbarDrop);
    this.area = streams;
    if (chat) {
      this.chat.setBounds(chat);
      this.chat.show(this.chatChannel);
    }
    this.chat.setVisible(chat !== null);
    this.settingsOverlay.layout();
    const ids = this.model.orderedChannels();
    this.streams.layout(ids, this.layoutRects(ids.length));
    this.pushState();
  }

  private layoutRects(count: number): Rect[] {
    switch (this.model.layout) {
      case 'grid':
        return gridLayout(count, this.area);
      case 'focus':
        return focusLayout(count, this.area);
      case 'single':
        return count > 0 ? [this.area] : [];
    }
  }

  private pushState(): void {
    if (this.pushTimer) {
      clearTimeout(this.pushTimer);
      this.pushTimer = null;
    }
    this.save();
    const state = this.uiState();
    const stateJson = JSON.stringify(state);
    if (stateJson !== this.lastStateJson) {
      this.lastStateJson = stateJson;
      for (const view of uiViews(this.main)) view.webContents.send(IPC.state, state);
      const settingsWc = this.settingsOverlay.webContents;
      if (settingsWc && !settingsWc.isDestroyed()) settingsWc.send(IPC.state, state);
    }
    const tiles = this.tilesPayload();
    const tilesJson = JSON.stringify(tiles);
    if (tilesJson !== this.lastTilesJson) {
      this.lastTilesJson = tilesJson;
      this.main.grid.webContents.send(IPC.tiles, tiles);
    }
  }

  tilesPayload(): Tile[] {
    const order = this.model.orderedChannels();
    return this.streams.tiles(order, {
      origin: this.area,
      mainChannel: this.model.focusedMain(),
      audioChannel: this.audioChannel(),
      focusLayout: this.model.layout === 'focus',
      showAudioRing: this.model.layout === 'grid' && order.length > 1,
      qualityPenalty: this.qualityPenalty,
      maxQuality: this.settings.maxQuality,
      volume: volumeGain(this.settings),
    });
  }

  private schedulePush(): void {
    this.pushTimer ??= setTimeout(() => this.pushState(), PUSH_DELAY_MS);
  }

  private notify(message: string): void {
    this.main.toolbar.webContents.send(IPC.notice, message);
  }
}
