; electron-builder's installer keeps a copy of itself, as large as the download, for an updater that this
; app does not have, and never removes it. It is deleted as soon as the app is installed.
!macro customInstall
  Delete "$LOCALAPPDATA\${APP_INSTALLER_STORE_FILE}"
  RMDir "$LOCALAPPDATA\living-chess-book-updater"
!macroend
