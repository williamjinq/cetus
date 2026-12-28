# Windows x64 portable build

Extract the entire Cetus ZIP into a local folder and launch `Cetus.exe`. Settings and conversations live in `%APPDATA%\dev.cetus.app`. The portable build is unsigned. Install a supported native agent CLI on PATH.

The main window uses Windows window controls. Workspace terminals and the composer's local command mode use PowerShell. The packaged control CLI is `resources\bin\cetus.exe`. With Cetus running, `resources\bin\cetus.exe version` checks the connection to the backend. External agent sessions receive the CLI on their PATH.

The macOS speech and meeting capture helpers, Accessibility-based context, modifier-only launcher gestures and automatic updates are unavailable in this build.

## Build on macOS

Use the repository's Node and pnpm toolchain, Rust, MinGW-w64 and zip. Install the Rust target with `rustup target add x86_64-pc-windows-gnu` and MinGW-w64 with `brew install mingw-w64`. From the repository root, run:

```sh
pnpm install --frozen-lockfile
pnpm app:windows
```

The archive is written to `backend/target/electron/Cetus-<version>-windows-x64.zip`.

## Check the extracted build

Start Cetus and run the following from the extracted folder in PowerShell:

```powershell
.\resources\bin\cetus.exe ping
.\resources\bin\cetus.exe version
.\resources\bin\cetus.exe cron list
```
