import type { BaseWindow, WebContents, WebContentsView } from 'electron';
import { IPC } from '../shared/ipc';
import { createUiView } from './window';

export class SettingsOverlay {
  private view: WebContentsView | null = null;
  private shown = false;

  constructor(private win: BaseWindow) {}

  get webContents(): WebContents | null {
    return this.view?.webContents ?? null;
  }

  get isOpen(): boolean {
    return this.shown;
  }

  open(): void {
    const view = (this.view ??= createUiView('settings', '#00000000'));
    this.shown = true;
    this.layout();
    view.setVisible(true);
    view.webContents.focus();
    view.webContents.send(IPC.settingsShown);
  }

  close(): void {
    this.shown = false;
    this.view?.setVisible(false);
  }

  layout(): void {
    if (!this.view || !this.shown) return;
    this.win.contentView.addChildView(this.view);
    const [width, height] = this.win.getContentSize();
    this.view.setBounds({ x: 0, y: 0, width, height });
  }
}
