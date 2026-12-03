import type { UiState } from '../../shared/ipc';
import { includes, PANEL_TABS, type StreamAction, type StreamInfo, type StreamStatus } from '../../shared/types';
import { api } from '../common/api';
import { emptyMessage } from '../common/empty';
import { bindPanelResize } from '../common/resize-handle';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const list = $<HTMLUListElement>('stream-list');
const empty = $<HTMLParagraphElement>('empty');
const chatTabs = $<HTMLElement>('chat-tabs');
const closeBtn = $<HTMLButtonElement>('panel-close');
const tabButtons = [...document.querySelectorAll<HTMLButtonElement>('.panel-tabs button')];

const STATUS_LABEL: Record<StreamStatus, string> = {
  live: '방송중',
  offline: '오프라인',
  loading: '로딩',
  restricted: '제한',
  error: '오류',
  sleeping: '절전',
};

const svg = (body: string) => `<svg viewBox="0 0 24 24" aria-hidden="true">${body}</svg>`;
const ICON = {
  eye: svg('<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>'),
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
  const name = document.createElement('div');
  name.className = 'stream-name';
  name.textContent = displayName(s);
  const title = document.createElement('div');
  title.className = 'stream-title';
  title.textContent = s.status === 'live' ? (s.title ?? '') : STATUS_LABEL[s.status];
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

const viewerFormat = new Intl.NumberFormat('ko-KR');

function viewerCount(s: StreamInfo): HTMLSpanElement {
  const el = document.createElement('span');
  el.className = 'viewers';
  if (s.status === 'live' && s.viewers !== null) {
    const count = viewerFormat.format(s.viewers);
    el.innerHTML = ICON.eye;
    el.append(count);
    el.setAttribute('aria-label', `시청자 ${count}명`);
  }
  return el;
}

const send = (action: StreamAction, channelId: string) => () => api.send({ type: 'stream', action, channelId });
const watch = (channelId: string) => () => api.send({ type: 'select-chat', channelId, open: false });
const openChat = (channelId: string) => () => api.send({ type: 'select-chat', channelId, open: true });

function row(s: StreamInfo, canRemove: boolean): HTMLLIElement {
  const li = document.createElement('li');
  li.className = 'stream' + (s.isMain ? ' is-main' : '');
  li.dataset.status = s.status;

  const actions = document.createElement('div');
  actions.className = 'stream-actions';
  actions.append(iconButton(ICON.reload, '새로고침', send('reload', s.channelId)));
  if (canRemove) {
    const close = iconButton(ICON.close, '닫기', send('remove', s.channelId));
    close.classList.add('danger');
    actions.append(close);
  }

  li.append(streamText(s), viewerCount(s), actions);
  li.addEventListener('click', watch(s.channelId));
  li.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    api.send({ type: 'stream', action: 'menu', channelId: s.channelId });
  });
  return li;
}

const nameOf = (s: StreamInfo) => s.name ?? s.channelId;
const byName = (a: StreamInfo, b: StreamInfo) => nameOf(a).localeCompare(nameOf(b), 'ko');
const listOrder = (streams: StreamInfo[]) =>
  [...streams].sort((a, b) => {
    if (a.viewers !== null && b.viewers !== null) return b.viewers - a.viewers || byName(a, b);
    if (a.viewers !== null || b.viewers !== null) return a.viewers !== null ? -1 : 1;
    return byName(a, b);
  });

function render(state: UiState) {
  document.body.dataset.tab = state.panelTab;
  for (const btn of tabButtons) btn.setAttribute('aria-selected', String(btn.dataset.tab === state.panelTab));

  const streams = listOrder(state.streams);
  list.replaceChildren(...streams.map((s) => row(s, state.canRemove)));
  empty.hidden = state.streams.length > 0;
  empty.textContent = emptyMessage(state);

  chatTabs.replaceChildren(...streams.map((s) => chatTab(s, s.channelId === state.chatChannel, openChat(s.channelId))));
  chatTabs.querySelector<HTMLElement>('[aria-selected="true"]')?.scrollIntoView({ inline: 'nearest', block: 'nearest' });
}

for (const btn of tabButtons) {
  btn.addEventListener('click', () => {
    const tab = btn.dataset.tab;
    if (includes(PANEL_TABS, tab)) api.send({ type: 'panel-tab', tab });
  });
}

chatTabs.addEventListener(
  'wheel',
  (e) => {
    if (Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
    chatTabs.scrollLeft += e.deltaY;
    e.preventDefault();
  },
  { passive: false },
);

closeBtn.addEventListener('click', () => api.send({ type: 'toggle-panel' }));
bindPanelResize($<HTMLDivElement>('resize-handle'));

api.onState(render);
void api.getState().then((s) => s && render(s));
