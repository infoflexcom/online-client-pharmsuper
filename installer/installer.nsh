; Custom NSIS lifecycle hooks. Keep uninstallation non-destructive: the
; installer must never remove the application data directory or database.
!macro customUnInstall
  ; Deliberately do not delete %ProgramData%\Infoflex or user data.
!macroend
