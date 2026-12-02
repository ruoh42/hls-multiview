import { app, Menu, type MenuItemConstructorOptions } from 'electron';
import { checkForUpdatesManually } from './updater';

export function setupAppMenu(): void {
  if (process.platform !== 'darwin') {
    Menu.setApplicationMenu(null);
    return;
  }
  const windowItems: MenuItemConstructorOptions[] = [
    { role: 'minimize', label: '최소화' },
    { role: 'zoom', label: '확대/축소' },
    { role: 'togglefullscreen', label: '전체 화면' },
  ];
  if (!app.isPackaged) windowItems.push({ type: 'separator' }, { role: 'toggleDevTools', label: '개발자 도구' });
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      {
        label: app.name,
        submenu: [
          { role: 'about', label: `${app.name} 정보` },
          { label: '업데이트 확인…', enabled: app.isPackaged, click: checkForUpdatesManually },
          { type: 'separator' },
          { role: 'hide', label: `${app.name} 가리기` },
          { role: 'hideOthers', label: '기타 가리기' },
          { role: 'unhide', label: '모두 보기' },
          { type: 'separator' },
          { role: 'quit', label: `${app.name} 종료` },
        ],
      },
      {
        label: '편집',
        submenu: [
          { role: 'undo', label: '실행 취소' },
          { role: 'redo', label: '실행 복귀' },
          { type: 'separator' },
          { role: 'cut', label: '잘라내기' },
          { role: 'copy', label: '복사하기' },
          { role: 'paste', label: '붙여넣기' },
          { role: 'selectAll', label: '전체 선택' },
        ],
      },
      { label: '윈도우', submenu: windowItems },
    ]),
  );
}
