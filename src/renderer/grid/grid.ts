import type { UiState } from '../../shared/ipc';
import { api } from '../common/api';
import { emptyMessage } from '../common/empty';
import { bindPanelResize } from '../common/resize-handle';
import { mountGrid } from './player';

const empty = document.getElementById('empty') as HTMLParagraphElement;
const handle = document.getElementById('resize-handle') as HTMLDivElement;
const panelOpen = document.getElementById('panel-open') as HTMLButtonElement;
const fullscreenBtn = document.getElementById('fullscreen') as HTMLButtonElement;

const icon = (body: string) => `<svg viewBox="0 0 24 24" aria-hidden="true">${body}</svg>`;
const ENTER_FULLSCREEN = icon('<path d="M4 9V4h5"/><path d="M20 9V4h-5"/><path d="M4 15v5h5"/><path d="M20 15v5h-5"/>');
const EXIT_FULLSCREEN = icon('<path d="M9 4v5H4"/><path d="M15 4v5h5"/><path d="M9 20v-5H4"/><path d="M15 20v-5h5"/>');
let fullScreen: boolean | null = null;
const render = mountGrid({
  container: document.getElementById('tiles') as HTMLDivElement,
  empty,
  send: api.send,
});

api.onTiles(render);
void api.getTiles().then(render);

const renderState = (state: UiState | null) => {
  if (!state) return;
  empty.textContent = emptyMessage(state);
  handle.hidden = !state.panelOpen || state.fullScreen;
  panelOpen.hidden = state.panelOpen || state.fullScreen;
  if (state.fullScreen !== fullScreen) {
    fullScreen = state.fullScreen;
    fullscreenBtn.innerHTML = fullScreen ? EXIT_FULLSCREEN : ENTER_FULLSCREEN;
    fullscreenBtn.setAttribute('aria-label', fullScreen ? '전체화면 종료' : '전체화면');
  }
};
api.onState(renderState);
void api.getState().then(renderState);

bindPanelResize(handle);
panelOpen.addEventListener('click', () => api.send({ type: 'toggle-panel' }));
fullscreenBtn.addEventListener('click', () => api.send({ type: 'window', action: 'fullscreen' }));
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') api.send({ type: 'window', action: 'exit-fullscreen' });
});
