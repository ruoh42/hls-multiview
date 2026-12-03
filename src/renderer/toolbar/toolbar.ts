import type { UiState, UpdateStatus } from '../../shared/ipc';
import { ACCOUNT_FEEDS, GROUP_NAME_MAX, LAYOUT_MODES, VOLUME_MAX, includes, type Account, type FixedScope } from '../../shared/types';
import { toggleScope } from '../../core/groups';
import { api } from '../common/api';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const tabs = $<HTMLElement>('scope-tabs');
const addForm = $<HTMLFormElement>('add-form');
const channelInput = $<HTMLInputElement>('channel-input');
const layoutToggle = $<HTMLElement>('layout-toggle');
const loginBtn = $<HTMLButtonElement>('login-btn');
const accountBtn = $<HTMLButtonElement>('account-btn');
const settingsBtn = $<HTMLButtonElement>('settings-btn');
const updateBtn = $<HTMLButtonElement>('update-btn');
const volumeBox = $<HTMLDivElement>('volume');
const muteBtn = $<HTMLButtonElement>('mute-btn');
const volumeSlider = $<HTMLInputElement>('volume-slider');

const RING_ICON =
  '<svg viewBox="0 0 16 16" aria-hidden="true"><circle class="track" cx="8" cy="8" r="6" /><circle class="bar" cx="8" cy="8" r="6" pathLength="100" /></svg>';
const SPIN_ICON = '<svg class="spin" viewBox="0 0 16 16" aria-hidden="true"><path d="M14 8a6 6 0 1 1-6-6" /></svg>';
const RESTART_ICON =
  '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M13.5 8A5.5 5.5 0 1 1 11.6 3.8" /><path d="M13.5 2.5v3.3h-3.3" /></svg>';
const DOWNLOAD_ICON = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 2.5v8M4.5 7 8 10.5 11.5 7M3 13.5h10" /></svg>';
const CHECK_ICON = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="m3.5 8.5 3 3 6-7" /></svg>';

const speaker = (extra: string) =>
  `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M11 5 6 9H3v6h3l5 4z" />${extra}</svg>`;
const VOLUME_ICONS = {
  off: speaker('<path d="m16 9 5 6" /><path d="m21 9-5 6" />'),
  low: speaker('<path d="M15.5 8.5a5 5 0 0 1 0 7" />'),
  high: speaker('<path d="M15.5 8.5a5 5 0 0 1 0 7" /><path d="M18.5 5.5a9 9 0 0 1 0 13" />'),
};
const FOCUS_ICONS = {
  right:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="3" width="12" height="18" rx="1.5" /><rect x="17.5" y="3" width="3.5" height="5" rx="1" /><rect x="17.5" y="9.5" width="3.5" height="5" rx="1" /><rect x="17.5" y="16" width="3.5" height="5" rx="1" /></svg>',
  bottom:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="3" width="18" height="12" rx="1.5" /><rect x="3" y="17.5" width="5" height="3.5" rx="1" /><rect x="9.5" y="17.5" width="5" height="3.5" rx="1" /><rect x="16" y="17.5" width="5" height="3.5" rx="1" /></svg>',
};
const focusBtn = layoutToggle.querySelector<HTMLButtonElement>('[data-layout="focus"]')!;
let focusIcon = '';

const VOLUME_STEP = 5;
const UNMUTE_VOLUME = 50;

const FIXED_TABS: { kind: FixedScope; label: string; title: string }[] = [
  { kind: 'recent', label: '최근', title: '최근 시청한 방송' },
  { kind: 'following', label: '팔로잉', title: '팔로잉 채널' },
  { kind: 'subscribed', label: '구독', title: '구독 중인 채널' },
];

document.documentElement.dataset.platform = api.platform;

let current: UiState | null = null;
let editingGroupId: string | null = null;

function tabButton(label: string, pressed: boolean, onClick: (e: MouseEvent) => void): HTMLButtonElement {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.textContent = label;
  btn.setAttribute('aria-pressed', String(pressed));
  btn.addEventListener('click', onClick);
  return btn;
}

function renderTabs(state: UiState) {
  const { scope } = state;
  const divider = document.createElement('span');
  divider.className = 'tab-divider';
  tabs.replaceChildren(
    ...FIXED_TABS.map(({ kind, label, title }) => {
      const locked = includes(ACCOUNT_FEEDS, kind) && !state.loggedIn;
      const btn = tabButton(label, scope.kind === kind, () => {
        if (!locked) api.send({ type: 'select-scope', scope: { kind } });
      });
      btn.title = locked ? `${title} · 로그인 후 사용할 수 있습니다` : title;
      if (locked) btn.setAttribute('aria-disabled', 'true');
      return btn;
    }),
    divider,
    ...state.groups.map((g) => {
      const btn = tabButton(g.name, scope.kind === 'groups' && scope.groupIds.includes(g.id), (e) =>
        api.send({ type: 'select-scope', scope: e.metaKey || e.ctrlKey ? toggleScope(scope, g.id) : { kind: 'groups', groupIds: [g.id] } }),
      );
      btn.dataset.groupId = g.id;
      btn.title = 'Cmd/Ctrl+클릭: 여러 그룹 함께 보기 · 우클릭: 이름 변경/삭제 · 더블클릭: 이름 변경';
      btn.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        api.send({ type: 'group-menu', groupId: g.id });
      });
      btn.addEventListener('dblclick', () => startEdit(g.id));
      return btn;
    }),
  );
  const newGroup = tabButton('+', false, () => api.send({ type: 'new-group' }));
  newGroup.className = 'new-group';
  newGroup.title = '새 그룹';
  newGroup.removeAttribute('aria-pressed');
  tabs.append(newGroup);
}

function startEdit(groupId: string) {
  const btn = tabs.querySelector<HTMLButtonElement>(`[data-group-id="${CSS.escape(groupId)}"]`);
  if (!btn || editingGroupId) return;
  editingGroupId = groupId;
  const input = document.createElement('input');
  input.className = 'group-name-input';
  input.value = btn.textContent ?? '';
  input.maxLength = GROUP_NAME_MAX;
  const fit = () => (input.size = Math.max(4, input.value.length + 2));
  fit();
  input.setAttribute('aria-label', '그룹 이름');
  btn.replaceWith(input);
  input.focus();
  input.select();

  let done = false;
  const finish = (save: boolean) => {
    if (done) return;
    done = true;
    const name = input.value.trim();
    if (save && name) api.send({ type: 'rename-group', groupId, name });
    editingGroupId = null;
    if (current) renderTabs(current);
  };
  input.addEventListener('input', fit);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') finish(true);
    else if (e.key === 'Escape') finish(false);
  });
  input.addEventListener('blur', () => finish(true));
}

let volumeIcon = '';
let draggingVolume = false;

function renderVolume({ volume, muted }: UiState['settings']) {
  const silent = muted || volume === 0;
  const icon = silent ? VOLUME_ICONS.off : volume < VOLUME_MAX / 2 ? VOLUME_ICONS.low : VOLUME_ICONS.high;
  if (icon !== volumeIcon) muteBtn.innerHTML = volumeIcon = icon;
  const label = silent ? '소리 켜기' : '음소거';
  muteBtn.title = `${label} · 휠로 볼륨 조절`;
  muteBtn.setAttribute('aria-label', label);
  muteBtn.setAttribute('aria-pressed', String(silent));
  volumeBox.classList.toggle('muted', silent);
  if (!draggingVolume) volumeSlider.value = String(volume);
  volumeSlider.title = `볼륨 ${volume}%`;
  volumeSlider.style.setProperty('--fill', `${muted ? 0 : volume}%`);
}

const setVolume = (volume: number) => {
  const v = Math.round(Math.min(VOLUME_MAX, Math.max(0, volume)));
  volumeSlider.style.setProperty('--fill', `${v}%`);
  api.send({ type: 'set-settings', settings: { volume: v, muted: false } });
};

function render(state: UiState) {
  current = state;
  renderVolume(state.settings);
  if (!editingGroupId) renderTabs(state);

  for (const btn of layoutToggle.querySelectorAll<HTMLButtonElement>('button')) {
    btn.setAttribute('aria-checked', String(btn.dataset.layout === state.layout));
  }
  if (state.focusStrip !== focusIcon) focusBtn.innerHTML = FOCUS_ICONS[(focusIcon = state.focusStrip)];

  loginBtn.hidden = state.loggedIn;
  accountBtn.hidden = !state.loggedIn;
  if (state.loggedIn) renderAccount(state.account);
}

let accountKey = '';

function renderAccount(account: Account | null) {
  const name = account?.nickname ?? '내 계정';
  const key = `${name}\n${account?.profileImageUrl ?? ''}`;
  if (key === accountKey) return;
  accountKey = key;
  const avatar = document.createElement(account?.profileImageUrl ? 'img' : 'span');
  avatar.className = 'avatar';
  if (avatar instanceof HTMLImageElement) {
    avatar.src = account!.profileImageUrl!;
    avatar.alt = '';
    avatar.referrerPolicy = 'no-referrer';
  } else {
    avatar.textContent = name.slice(0, 1);
  }
  const label = document.createElement('span');
  label.className = 'account-name';
  label.textContent = name;
  accountBtn.replaceChildren(avatar, label);
  accountBtn.setAttribute('aria-label', `${name} · 계정 메뉴`);
}

addForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const input = channelInput.value.trim();
  if (!input) return;
  api.send({ type: 'add-channel', input });
  channelInput.value = '';
});

layoutToggle.addEventListener('click', (e) => {
  const layout = (e.target as HTMLElement).closest('button')?.dataset.layout;
  if (includes(LAYOUT_MODES, layout)) api.send({ type: 'set-layout', layout });
});

muteBtn.addEventListener('click', () => {
  if (!current) return;
  const { volume, muted } = current.settings;
  if (muted || volume === 0) api.send({ type: 'set-settings', settings: { muted: false, volume: volume || UNMUTE_VOLUME } });
  else api.send({ type: 'set-settings', settings: { muted: true } });
});
volumeSlider.addEventListener('pointerdown', () => (draggingVolume = true));
volumeSlider.addEventListener('pointerup', () => (draggingVolume = false));
volumeSlider.addEventListener('lostpointercapture', () => (draggingVolume = false));
volumeSlider.addEventListener('input', () => setVolume(Number(volumeSlider.value)));
volumeBox.addEventListener(
  'wheel',
  (e) => {
    if (!current || e.deltaY === 0) return;
    e.preventDefault();
    setVolume(current.settings.volume + (e.deltaY < 0 ? VOLUME_STEP : -VOLUME_STEP));
  },
  { passive: false },
);

loginBtn.addEventListener('click', () => api.send({ type: 'login' }));
accountBtn.addEventListener('click', () => api.send({ type: 'account-menu' }));
settingsBtn.addEventListener('click', () => api.send({ type: 'open-settings' }));

let noticeTimer = 0;
const defaultPlaceholder = channelInput.placeholder;
api.onNotice((message) => {
  channelInput.placeholder = message;
  channelInput.classList.add('error');
  clearTimeout(noticeTimer);
  noticeTimer = window.setTimeout(() => {
    channelInput.placeholder = defaultPlaceholder;
    channelInput.classList.remove('error');
  }, Math.max(2500, message.length * 120));
});

function updateView(s: UpdateStatus): { icon: string; label: string; title: string } | null {
  switch (s.phase) {
    case 'idle':
      return null;
    case 'downloading':
      return { icon: RING_ICON, label: `업데이트 받는 중 ${s.percent}%`, title: `${s.version} 내려받는 중` };
    case 'available':
      return { icon: DOWNLOAD_ICON, label: `새 버전 ${s.version}`, title: '설치 파일 내려받기' };
    case 'ready':
      return { icon: RESTART_ICON, label: '재시작해서 업데이트', title: `${s.version} 설치 준비 완료 · 누르면 앱이 닫히고 설치 후 다시 열려요` };
    case 'installing':
      return { icon: SPIN_ICON, label: '설치 후 곧 다시 열려요', title: `${s.version} 설치 중` };
    case 'updated':
      return { icon: CHECK_ICON, label: `${s.version} 업데이트 완료`, title: '새 버전으로 다시 시작했어요' };
  }
}

const updateLabel = document.createElement('span');
let updatePhase: UpdateStatus['phase'] = 'idle';

function renderUpdate(s: UpdateStatus | null) {
  const view = s && updateView(s);
  updateBtn.hidden = !view;
  if (!s || !view) return;
  if (s.phase !== updatePhase) {
    updatePhase = s.phase;
    updateBtn.innerHTML = view.icon;
    updateBtn.append(updateLabel);
    updateBtn.disabled = s.phase !== 'ready' && s.phase !== 'available';
  }
  updateLabel.textContent = view.label;
  updateBtn.title = view.title;
  if (s.phase === 'downloading') updateBtn.querySelector<SVGElement>('.bar')!.style.strokeDashoffset = String(100 - s.percent);
}

updateBtn.addEventListener('click', () => api.send({ type: 'update-action' }));
api.onUpdate(renderUpdate);
void api.getUpdate().then(renderUpdate);

api.onEditGroup((groupId) => requestAnimationFrame(() => startEdit(groupId)));

api.onState(render);
void api.getState().then((s) => s && render(s));
