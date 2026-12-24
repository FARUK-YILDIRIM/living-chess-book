import { Menu, type BrowserWindow, type MenuItemConstructorOptions } from 'electron';
import { translate, type Language, type MessageKey } from '../src/app/i18n.ts';

type Role = NonNullable<MenuItemConstructorOptions['role']>;

/**
 * The menu that carries the usual keys, such as copy, zoom and full screen. macOS shows it in its
 * menu bar. Elsewhere it stays hidden, since the app has its controls on its own page, but its keys
 * work. Reloading is left out: it would throw away an analysis under way.
 */
export function setMenu(language: Language, window: BrowserWindow, isDevelopment: boolean): void {
  const item = (role: Role, key: MessageKey, more: MenuItemConstructorOptions = {}): MenuItemConstructorOptions => ({ role, label: translate(language, key), ...more });
  const line: MenuItemConstructorOptions = { type: 'separator' };
  const isMac = process.platform === 'darwin';

  const template: MenuItemConstructorOptions[] = [
    ...(isMac
      ? [
          {
            label: 'Living Chess Book',
            submenu: [
              item('about', 'About Living Chess Book'),
              line,
              item('hide', 'Hide Living Chess Book'),
              item('hideOthers', 'Hide others'),
              item('unhide', 'Show all'),
              line,
              item('quit', 'Quit Living Chess Book'),
            ],
          },
        ]
      : []),
    {
      label: translate(language, 'Edit'),
      submenu: [item('undo', 'Undo'), item('redo', 'Redo'), line, item('cut', 'Cut'), item('copy', 'Copy'), item('paste', 'Paste'), item('selectAll', 'Select all')],
    },
    {
      label: translate(language, 'View'),
      submenu: [
        item('resetZoom', 'Actual size'),
        item('zoomIn', 'Zoom in'),
        // The key with a plus on it needs Shift on many keyboards, so the bare key counts too.
        item('zoomIn', 'Zoom in', { accelerator: 'CommandOrControl+=', visible: false }),
        item('zoomOut', 'Zoom out'),
        line,
        item('togglefullscreen', 'Full screen'),
        ...(isDevelopment ? [{ role: 'toggleDevTools' as const }] : []),
      ],
    },
    {
      label: translate(language, 'Window'),
      submenu: [item('minimize', 'Minimize'), item('close', 'Close')],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
  if (!isMac) window.setMenuBarVisibility(false);
}
