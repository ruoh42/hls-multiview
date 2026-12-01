import type { UiState } from '../../shared/ipc';
import { includes, PANEL_TABS, type StreamAction, type StreamInfo, type StreamStatus } from '../../shared/types';
import { api } from '../common/api';
import { emptyMessage } from '../common/empty';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const list = $<HTMLUListElement>('stream-list');
const empty = $<HTMLParagraphElement>('empty');
const audioFollow = $<HTMLInputElement>('audio-follow');
const chatTabs = $<HTMLElement>('chat-tabs');
const handle = $<HTMLDivElement>('resize-handle');
const tabButtons = [...document.querySelectorAll<HTMLButtonElement>('.panel-tabs button')];

const STATUS_LABEL: Record<StreamStatus, string> = {
  live: 'LIVE',
  offline: '오프라인',
  loading: '로딩',
  restricted: '제한',
  error: '오류',
  sleeping: '휴면',
};

const svg = (body: string) => `<svg viewBox="0 0 24 24" aria-hidden="true">${body}</svg>`;
const ICON = {
  soundOn: svg('<path d="M11 5 6 9H3v6h3l5 4z"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M18.5 5.5a9 9 0 0 1 0 13"/>'),
  soundOff: svg('<path d="M11 5 6 9H3v6h3l5 4z"/><path d="m22 9-6 6"/><path d="m16 9 6 6"/>'),
  main: svg('<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M15 4v16"/><path d="M15 12h6"/>'),
  reload: svg('<path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><path d="M21 3v5h-5"/>'),
  close: svg('<path d="M18 6 6 18"/><path d="m6 6 12 12"/>'),
};

const displayName = (s: StreamInfo) => s.name ?? s.channelId.slice(0, 8) + '…';

function iconButton(icon: string, label: string, onClick: () => void): HTMLButtonElement {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'icon-btn';
  btn.title = label;
  btn.setAttribute('aria-label', label);
  btn.innerHTML = icon;
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    onClick();
  });
  return btn;
}

function streamText(s: StreamInfo): HTMLDivElement {
  const badge = document.createElement('span');
  badge.className = 'badge';
  badge.dataset.status = s.status;
  badge.textContent = STATUS_LABEL[s.status];
  const nameText = document.createElement('span');
  nameText.textContent = displayName(s);
  const name = document.createElement('div');
  name.className = 'stream-name';
  name.append(badge, nameText);
  const title = document.createElement('div');
  title.className = 'stream-title';
  title.textContent = s.title ?? '';
  title.title = s.title ?? '';
  const text = document.createElement('div');
  text.className = 'stream-text';
  text.append(name, title);
  return text;
}

function chatTab(s: StreamInfo, selected: boolean, onClick: () => void): HTMLButtonElement {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.setAttribute('role', 'tab');
  btn.setAttribute('aria-selected', String(selected));
  btn.dataset.status = s.status;
  btn.textContent = displayName(s);
  btn.title = s.title ?? '';
  btn.addEventListener('click', onClick);
  return btn;
}

function soundButton(s: StreamInfo, onClick: () => void): HTMLButtonElement {
  const btn = iconButton(s.muted ? ICON.soundOff : ICON.soundOn, s.muted ? '소리 켜기' : '소리 끄기', onClick);
  btn.setAttribute('aria-pressed', String(!s.muted));
  return btn;
}


const send = (action: StreamAction, channelId: string) => () => api.send({ type: 'stream', action, channelId });
const openChat = (channelId: string) => () => api.send({ type: 'select-chat', channelId, open: true });

function row(s: StreamInfo, canRemove: boolean): HTMLLIElement {
  const li = document.createElement('li');
  li.className = 'stream' + (s.isMain ? ' is-main' : '');

  const main = iconButton(ICON.main, '메인으로 크게 보기', send('promote', s.channelId));
  main.setAttribute('aria-pressed', String(s.isMain));
  const close = iconButton(ICON.close, '방송 닫기', send('remove', s.channelId));
  close.classList.add('danger');
  const actions = document.createElement('div');
  actions.className = 'stream-actions';
  actions.append(
    soundButton(s, send(s.muted ? 'unmute' : 'mute', s.channelId)),
    main,
    iconButton(ICON.reload, '새로고침', send('reload', s.channelId)),
  );
  if (canRemove) actions.append(close);

  li.append(streamText(s), actions);
  li.title = '클릭하면 이 방송의 채팅을 엽니다';
  li.addEventListener('click', openChat(s.channelId));
  li.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    api.send({ type: 'stream', action: 'menu', channelId: s.channelId });
  });
  return li;
}

function render(state: UiState) {
  document.body.dataset.tab = state.panelTab;
  for (const btn of tabButtons) btn.setAttribute('aria-selected', String(btn.dataset.tab === state.panelTab));
  audioFollow.checked = state.settings.audioFollowsChat;

  list.replaceChildren(...state.streams.map((s) => row(s, state.canRemove)));
  empty.hidden = state.streams.length > 0;
  empty.textContent = emptyMessage(state);

  chatTabs.replaceChildren(...state.streams.map((s) => chatTab(s, s.channelId === state.chatChannel, openChat(s.channelId))));
  chatTabs.querySelector<HTMLElement>('[aria-selected="true"]')?.scrollIntoView({ inline: 'nearest', block: 'nearest' });
}

for (const btn of tabButtons) {
  btn.addEventListener('click', () => {
    const tab = btn.dataset.tab;
    if (includes(PANEL_TABS, tab)) api.send({ type: 'panel-tab', tab });
  });
}
audioFollow.addEventListener('change', () => api.send({ type: 'set-settings', settings: { audioFollowsChat: audioFollow.checked } }));

chatTabs.addEventListener(
  'wheel',
  (e) => {
    if (Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
    chatTabs.scrollLeft += e.deltaY;
    e.preventDefault();
  },
  { passive: false },
);

handle.addEventListener('pointerdown', (e) => {
  handle.setPointerCapture(e.pointerId);
  document.body.classList.add('resizing');
  api.send({ type: 'panel-resize', phase: 'start', screenX: e.screenX });
});
handle.addEventListener('pointermove', (e) => {
  if (handle.hasPointerCapture(e.pointerId)) api.send({ type: 'panel-resize', phase: 'move', screenX: e.screenX });
});
const endResize = (e: PointerEvent) => {
  if (!document.body.classList.contains('resizing')) return;
  document.body.classList.remove('resizing');
  api.send({ type: 'panel-resize', phase: 'end', screenX: e.screenX });
};
handle.addEventListener('pointerup', endResize);
handle.addEventListener('lostpointercapture', endResize);
handle.addEventListener('dblclick', () => api.send({ type: 'panel-reset-width' }));

api.onState(render);
void api.getState().then((s) => s && render(s));
