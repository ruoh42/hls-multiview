import type { UiState } from '../../shared/ipc';
import { api } from '../common/api';
import { emptyMessage } from '../common/empty';
import { mountGrid } from './player';

const empty = document.getElementById('empty') as HTMLParagraphElement;
const render = mountGrid({
  container: document.getElementById('tiles') as HTMLDivElement,
  empty,
  send: api.send,
});

api.onTiles(render);
void api.getTiles().then(render);

const renderEmpty = (state: UiState | null) => {
  if (state) empty.textContent = emptyMessage(state);
};
api.onState(renderEmpty);
void api.getState().then(renderEmpty);
