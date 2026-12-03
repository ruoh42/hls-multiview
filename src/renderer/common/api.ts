import type { ChzzkApi } from '../../preload/ui';
import type { UiState } from '../../shared/ipc';

declare global {
  interface Window {
    chzzk: ChzzkApi;
  }
}

export const api = window.chzzk;

export function subscribeState(render: (state: UiState) => void): void {
  api.onState(render);
  void api.getState().then((s) => s && render(s));
}

export function whenChanged(pick: (state: UiState) => unknown, render: (state: UiState) => void): (state: UiState) => void {
  let last = '';
  return (state) => {
    const key = JSON.stringify(pick(state));
    if (key === last) return;
    last = key;
    render(state);
  };
}
