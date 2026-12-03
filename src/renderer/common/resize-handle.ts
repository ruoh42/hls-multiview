import { api } from './api';

export function bindPanelResize(handle: HTMLElement): void {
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
}
