import { CHZZK_HOST } from '../../shared/chzzk';
import { parseChannelInput } from '../../core/channel';
import { formatFollowers, SEARCH_QUERY_MAX, type ChannelHit } from '../../core/search';
import { api } from '../common/api';

const DEBOUNCE_MS = 180;
const GAP = 6;
const SHADOW_ROOM = 24;

const isSearchQuery = (text: string) =>
  !!text && !parseChannelInput(text) && !/^https?:\/\//i.test(text) && !text.includes(CHZZK_HOST);

type View = { kind: 'closed' } | { kind: 'hits'; hits: ChannelHit[] } | { kind: 'message'; text: string };

export function setupChannelSearch(opts: {
  form: HTMLFormElement;
  input: HTMLInputElement;
  list: HTMLElement;
  addedChannels: () => Set<string>;
  onPick: (channelId: string) => void;
}) {
  const { form, input, list } = opts;
  let view: View = { kind: 'closed' };
  let active = -1;
  let seq = 0;
  let timer = 0;
  let lastQuery = '';
  let lastHits: ChannelHit[] | null = null;
  let sentHeight = -1;
  let addedKey = '';

  const sendHeight = () => {
    const extra = view.kind === 'closed' ? 0 : Math.max(0, Math.ceil(list.getBoundingClientRect().bottom) + SHADOW_ROOM - document.body.offsetHeight);
    if (extra === sentHeight) return;
    sentHeight = extra;
    api.send({ type: 'toolbar-drop', height: extra });
  };
  new ResizeObserver(sendHeight).observe(list);

  function place() {
    const box = form.getBoundingClientRect();
    list.style.left = `${box.left}px`;
    list.style.top = `${box.bottom + GAP}px`;
    list.style.width = `${box.width}px`;
  }

  function setView(next: View) {
    view = next;
    active = next.kind === 'hits' && next.hits.length > 0 ? 0 : -1;
    render();
  }

  const currentQuery = () => input.value.trim().slice(0, SEARCH_QUERY_MAX);

  function render() {
    list.hidden = view.kind === 'closed';
    input.setAttribute('aria-expanded', String(view.kind === 'hits'));
    if (view.kind === 'closed') {
      list.replaceChildren();
      input.removeAttribute('aria-activedescendant');
      sendHeight();
      return;
    }
    place();
    if (view.kind === 'message') {
      const msg = document.createElement('div');
      msg.className = 'search-message';
      msg.textContent = view.text;
      list.replaceChildren(msg);
    } else {
      const added = opts.addedChannels();
      addedKey = [...added].join();
      list.replaceChildren(...view.hits.map((hit, i) => row(hit, i, added.has(hit.channelId))));
    }
    highlight();
    sendHeight();
  }

  function row(hit: ChannelHit, index: number, added: boolean): HTMLElement {
    const el = document.createElement('div');
    el.className = 'search-row';
    el.id = `search-row-${index}`;
    el.setAttribute('role', 'option');
    el.classList.toggle('added', added);

    const avatar = document.createElement('span');
    avatar.className = 'search-avatar';
    const initial = document.createElement('span');
    initial.textContent = hit.name.slice(0, 1);
    avatar.append(initial);
    if (hit.imageUrl) {
      const img = document.createElement('img');
      img.alt = '';
      img.referrerPolicy = 'no-referrer';
      img.src = hit.imageUrl;
      img.addEventListener('load', () => initial.remove());
      img.addEventListener('error', () => img.remove());
      avatar.append(img);
    }
    avatar.classList.toggle('live', hit.live);

    const text = document.createElement('span');
    text.className = 'search-text';
    const top = document.createElement('span');
    top.className = 'search-top';
    const name = document.createElement('span');
    name.className = 'search-name';
    name.textContent = hit.name;
    top.append(name);
    if (hit.mark) {
      const mark = document.createElement('img');
      mark.className = 'search-mark';
      mark.src = hit.mark.url;
      mark.alt = mark.title = hit.mark.label;
      mark.referrerPolicy = 'no-referrer';
      mark.addEventListener('error', () => mark.remove());
      top.append(mark);
    }
    if (hit.followers !== null) {
      const followers = document.createElement('span');
      followers.className = 'search-followers';
      followers.textContent = `팔로워 ${formatFollowers(hit.followers)}`;
      top.append(followers);
    }
    const sub = document.createElement('span');
    sub.className = 'search-sub';
    if (hit.live) {
      sub.classList.add('live');
      sub.textContent = hit.liveTitle ?? '라이브 중';
      sub.title = sub.textContent;
    } else {
      sub.textContent = '오프라인';
    }
    text.append(top, sub);

    el.append(avatar, text);
    if (added) {
      const tag = document.createElement('span');
      tag.className = 'search-tag';
      tag.textContent = '보는 중';
      el.append(tag);
    }
    el.addEventListener('pointerdown', (e) => e.preventDefault());
    el.addEventListener('pointermove', () => {
      if (active !== index) {
        active = index;
        highlight();
      }
    });
    el.addEventListener('click', () => pick(hit));
    return el;
  }

  function highlight() {
    const rows = list.querySelectorAll<HTMLElement>('.search-row');
    rows.forEach((r, i) => r.setAttribute('aria-selected', String(i === active)));
    const current = rows[active];
    if (current) {
      input.setAttribute('aria-activedescendant', current.id);
      current.scrollIntoView({ block: 'nearest' });
    } else {
      input.removeAttribute('aria-activedescendant');
    }
  }

  function pick(hit: ChannelHit) {
    opts.onPick(hit.channelId);
    input.value = '';
    close();
  }

  function close() {
    clearTimeout(timer);
    seq++;
    setView({ kind: 'closed' });
  }

  async function search(query: string) {
    const mine = ++seq;
    const hits = query === lastQuery && lastHits ? lastHits : await api.searchChannels(query);
    if (mine !== seq) return;
    if (!hits) return setView({ kind: 'message', text: '검색에 실패했습니다' });
    lastQuery = query;
    lastHits = hits;
    setView(hits.length ? { kind: 'hits', hits } : { kind: 'message', text: '검색 결과가 없습니다' });
  }

  function onType() {
    const query = currentQuery();
    clearTimeout(timer);
    if (!isSearchQuery(query)) return close();
    timer = window.setTimeout(() => void search(query), DEBOUNCE_MS);
  }

  input.setAttribute('role', 'combobox');
  input.setAttribute('aria-autocomplete', 'list');
  input.setAttribute('aria-controls', list.id);
  input.setAttribute('aria-expanded', 'false');
  input.addEventListener('input', onType);
  input.addEventListener('focus', onType);
  input.addEventListener('blur', close);
  input.addEventListener('keydown', (e) => {
    if (e.isComposing) return;
    if (e.key === 'Escape') {
      if (view.kind !== 'closed') e.preventDefault();
      return close();
    }
    if (view.kind !== 'hits' || (e.key !== 'ArrowDown' && e.key !== 'ArrowUp')) return;
    e.preventDefault();
    const n = view.hits.length;
    active = (active + (e.key === 'ArrowDown' ? 1 : -1) + n) % n;
    highlight();
  });
  window.addEventListener('resize', () => view.kind !== 'closed' && place());

  return {
    submit(): boolean {
      const query = currentQuery();
      if (!isSearchQuery(query)) return false;
      if (view.kind === 'hits' && query === lastQuery && view.hits[active]) pick(view.hits[active]);
      else {
        clearTimeout(timer);
        void search(query);
      }
      return true;
    },
    refresh() {
      if (view.kind === 'hits' && [...opts.addedChannels()].join() !== addedKey) render();
    },
  };
}
