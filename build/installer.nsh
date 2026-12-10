; Optional desktop shortcut. Never remove user data.
!include "nsDialogs.nsh"
!ifndef BUILD_UNINSTALLER
  Var DesktopShortcutCheckbox
  Var WantDesktopShortcut
!endif
!macro preInit
  ${If} ${isForAllUsers}
    MessageBox MB_OK|MB_ICONSTOP "TypeEase AI installs for the current user only." /SD IDOK
    SetErrorLevel 2
    Quit
  ${EndIf}
!macroend
!macro customInstallMode
  StrCpy $isForceCurrentInstall "1"
!macroend
; Never force-kill an app that may own the clipboard or have pending database writes.
!macro customCheckAppRunning
  ; electron-builder 26.18 FIND_PROCESS requires this initializer even with a custom check.
  !insertmacro IS_POWERSHELL_AVAILABLE
  ; Give an approved updater restart time to exit gracefully. Never terminate it.
  ${If} ${isUpdated}
    StrCpy $R1 0
    ${Do}
      !insertmacro FIND_PROCESS "${APP_EXECUTABLE_FILENAME}" $R0
      ${If} $R0 != 0
        ${ExitDo}
      ${EndIf}
      Sleep 500
      IntOp $R1 $R1 + 1
    ${LoopWhile} $R1 < 20
  ${EndIf}
  !insertmacro FIND_PROCESS "${APP_EXECUTABLE_FILENAME}" $R0
  ${If} $R0 == 0
    MessageBox MB_OK|MB_ICONEXCLAMATION "Exit TypeEase AI from its system tray menu, then run setup again." /SD IDOK
    SetErrorLevel 2
    Quit
  ${EndIf}
  !insertmacro FIND_PROCESS "TypeEase.Agent.exe" $R0
  ${If} $R0 == 0
    MessageBox MB_OK|MB_ICONEXCLAMATION "The TypeEase AI helper is still running. Exit TypeEase AI before continuing." /SD IDOK
    SetErrorLevel 2
    Quit
  ${EndIf}
!macroend
!macro customPageAfterChangeDir
  Page custom TypeEaseShortcutPage TypeEaseShortcutLeave
!macroend
!macro customHeader
!ifndef BUILD_UNINSTALLER
Function TypeEaseShortcutPage
  nsDialogs::Create 1018
  Pop $0
  ${If} $0 == error
    Abort
  ${EndIf}
  !insertmacro MUI_HEADER_TEXT "Shortcuts" "Choose an optional desktop shortcut."
  ${NSD_CreateCheckbox} 0 10u 100% 14u "Create a TypeEase AI desktop shortcut"
  Pop $DesktopShortcutCheckbox
  nsDialogs::Show
FunctionEnd
Function TypeEaseShortcutLeave
  ${NSD_GetState} $DesktopShortcutCheckbox $WantDesktopShortcut
FunctionEnd
!endif
!macroend
!macro customInstall
  ${If} $WantDesktopShortcut == ${BST_CHECKED}
    CreateShortCut "$DESKTOP\TypeEase AI.lnk" "$INSTDIR\TypeEase AI.exe"
  ${EndIf}
!macroend
!macro customUnInstall
  ${IfNot} ${isUpdated}
    Delete "$DESKTOP\TypeEase AI.lnk"
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "TypeEase AI"
  ${EndIf}
!macroend
