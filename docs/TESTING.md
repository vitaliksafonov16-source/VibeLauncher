# Testing VibeLauncher 5.5.1

## Automated

```powershell
npm test
node scripts\check-syntax.js
```

`npm test` runs 118 Node tests in `test/` (Node's built-in test runner):

- account registration, duplicate rejection, login failure, session restore/logout;
- multiple accounts, input validation, `scrypt` hashes, offline UUID version/variant;
- Microsoft OAuth flow, callback URL variants, cold-start queue, persisted PKCE cold-start/second-instance completion, protocol registration, no-blocking manual fallback and manual callback paste;
- Mojang rule evaluation, version ranges, Maven paths, native classification and launch argv;
- settings persistence and validation, skins, `.mcpack`/`.mrpack`, separate Modrinth/Fabric/Forge builds;
- generalized music sources/SMTC and the player UI contract;
- VivoAsst input auto-detection, planner/prompt/chat helpers, log/crash-report context, bounded chat prompt/context, CPU thread selection, streaming progress, model download failures and build rollback;
- resumable `HttpClient` downloads (`Range`, stalls, size/SHA-1), transient OneDrive/FS read retries during hashing/validation, `.part` preservation and `DownloadManager` per-file failure isolation.

## Real install / verify / launch

The scripts below use `.testdata` and expect network access to Mojang, `libraries.minecraft.net`, `resources.download.minecraft.net` and Adoptium/GitHub.

```powershell
node scripts\test-install.js b1.7.3
node scripts\test-launch.js b1.7.3 18000
```

`test-install.js` downloads the manifest, installs the version, verifies every planned file's SHA-1, then resolves/downloads Java. `test-launch.js` starts Minecraft, prints stdout/stderr, waits N ms, stops it, and prints the log tail.

Verified locally:

| Version | Install + SHA-1 verify | Java | Launch result |
|---|---|---|---|
| `b1.7.3` | pass (760 files) | 8 | LWJGL/OpenAL initialized, process running |
| `a1.2.6` | pass (760 files) | 8 | LWJGL/OpenAL initialized, process running |
| `1.6.4` | pass (1139 files) | 8 | virtual assets, LWJGL/OpenAL |
| `1.12.2` | pass (1340 files) | 8 | LWJGL 2.9.4, sound engine, window loop |
| `1.17.1` | pass (3096 files) | 17 | Render thread; Java 16 manifest resolved to Java 17 |
| `1.20.4` | pass (3878 files) | 17 | OpenGL window, resource reload |
| `26.3` | pass (5214 files) | 25 | SDL window, OpenGL renderer |
| `rd-132211` | pass (760 files) | 8 | client starts; early RubyDung texture loader fails inside the client |

The long `process running` result is expected: the test intentionally stops the game after the wait.

## UI smoke test

Dev build:

```powershell
node scripts\run-electron.js --no-sandbox --disable-gpu --e2e .
```

This registers/logs in `AlphaTester`, selects `1.20.4`, captures `e2e.png`, and exits. Other modes:

```powershell
node scripts\run-electron.js --no-sandbox --disable-gpu --e2e-launch .
node scripts\run-electron.js --no-sandbox --disable-gpu --e2e-settings .
node scripts\run-electron.js --no-sandbox --disable-gpu --e2e-logs .
```

`--e2e-launch` clicks the real Launch button and waits for the running state.

## Packaged test

```powershell
npm run build
node scripts\run-packaged.js
```

`run-packaged.js` uses `.package-test` for data and captures `packaged-smoke.png` inside the packaged app folder. It exits 0 when the packaged `VibeLauncher.exe` starts, loads the real manifest, and renders the UI.

## Notes

- `--no-sandbox` is only needed in the restricted CI/desktop environment used for these runs. A normal end-user launch does not need it.
- `VIBE_DATA_DIR` / `VIBE_USER_DATA` are test-only overrides; the packaged app normally uses `data` next to the executable, falling back to `%APPDATA%\VibeLauncher`.
- `VIBE_SMOKE` and `VIBE_E2E_SCRIPT` are development/test hooks. The E2E hook is disabled in packaged builds; the screenshot hook is used only by `run-packaged.js`.
