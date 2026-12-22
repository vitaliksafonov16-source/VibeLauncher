# VibeLauncher Architecture

## Runtime layers

```text
Electron main process
  ├─ AccountManager / AuthProviderRegistry
  ├─ SettingsManager / Database (SQLite)
  ├─ VersionManager (Mojang manifest)
  ├─ DownloadManager / HttpClient
  ├─ InstallManager
  ├─ JavaManager
  ├─ LaunchManager
  ├─ VivoAsstManager / VivoPlanner
  └─ Ipc handlers
        ↕ contextBridge (preload.js)
Renderer (sandboxed, no Node)
  ├─ auth.js
  ├─ play.js
  ├─ settings.js
  ├─ logs.js
  └─ api.js
```

The renderer has `nodeIntegration: false`, `contextIsolation: true`, a restrictive CSP, no navigation, no new windows, and denied permission requests. All file/network operations happen in the main process; the renderer only calls named IPC methods.

## Module responsibilities

| Module | Responsibility |
|---|---|
| `AppPaths` | Central path layout for data root and game directory |
| `Database` | SQLite schema and migrations (`users`, `sessions`, `settings`, `installed_versions`) |
| `AccountManager` | Registration, login, logout, session persistence, account validation |
| `PasswordHash` | `scrypt` hash + timing-safe verify |
| `auth/AuthProvider` | Provider contract and registry for local/official authentication |
| `auth/LocalVibeAuthProvider` | Current local provider |
| `auth/MicrosoftAuthProvider` | MSAL public-client OAuth/PKCE, protected cache, Xbox/XSTS and Minecraft entitlement/profile validation |
| `SettingsManager` | Validation and persistence of game dir, RAM, Java settings |
| `Logger` | Append-only `launcher.log`, rotation, UI events |
| `LogManager` | Launcher + game log facade used by IPC |
| `HttpClient` | Fetch with timeout, redirects, retry, size/SHA-1 verification |
| `VersionManager` | Manifest download/cache, type normalization, Java major detection |
| `DownloadManager` | Bounded parallel queue, dedupe by destination, progress |
| `JavaManager` | Detect/probe Java, choose compatible major, Adoptium JRE download |
| `InstallManager` | Build install plan, assets/natives, integrity verify, marker |
| `LaunchManager` | Build JVM/game argv, spawn Java, stream logs, stop |
| `MinecraftRules` | Mojang rule evaluation, Maven paths, native classification |
| `Archive` | Traversal-safe ZIP extraction with optional flattening |
| `PackImporter` | `.mcpack`/`.mrpack` overrides extraction; downloads `.mrpack` files from `modrinth.index.json` |
| `BuildManager` | Separate Modrinth/`.mrpack` builds: slug allocation, manifests, legacy `instances/packs` migration, removal |
| `ModpackService` | `.mrpack` index parsing (base version, Fabric/Forge/vanilla loader), installing a pack as its own build |
| `LoaderManager` | Build-aware Fabric/Forge profiles and loader installation for normal versions and separate builds |
| `MusicLibrary` | Built-in/imported local music and generalized SMTC bridge for Spotify, Yandex Music, browsers and other Windows media sessions |
| `auth/AuthProtocol` | Microsoft custom-protocol normalization, cold-start callback queue, direct HKCU registration and Electron fallback |
| `VivoPlanner` | Unified input auto-detection, mod-list parsing, LLM prompt/JSON plan and chat prompt/cleanup with bounded history/logs |
| `VivoAsstManager` | Optional llama.cpp/Qwen runtime status, resumable model download, tuned streaming CPU inference, plan/build and local chat with log context |
| `Ipc` | Narrow, validated IPC API and error serialization |

## Account/session model

- `users.password_hash` stores `scrypt$N$r$p$salt$hash`.
- Login creates a 32-byte random token. Only SHA-1 of the token is stored in `sessions.token_hash`.
- The raw token is written to `config/session.json` with restrictive mode and used on next startup.
- Sessions expire after 30 days; expired rows are removed.
- Multiple accounts can exist, one active session at a time.
- Local accounts are not Microsoft accounts and carry no Minecraft license.
- Ely.by has a separate `config/elyby-session.json`.
- Microsoft MSAL cache and Minecraft session data are encrypted with Electron `safeStorage` in `config/microsoft-session.json`; passwords and tokens never enter renderer IPC. When OS-backed encryption is unavailable, Microsoft credentials are not persisted. Pending PKCE state is stored separately in `config/microsoft-pending.json` (expires with the callback timeout) so a protocol callback can finish a cold-started launcher or second instance; it is cleared after success, cancel or timeout.
- Microsoft startup restoration silently refreshes MSAL tokens and revalidates Xbox/Minecraft before enabling launch. Failed restoration leaves the encrypted session intact and requires sign-in.

## Install pipeline

1. Download/read version metadata from the manifest URL.
2. Download the asset index (if present) and read it.
3. Build a plan:
   - client jar;
   - allowed non-native libraries;
   - native classifiers (exact Windows x64);
   - all asset objects;
4. Run the plan with 4 independent workers. For each file: size check, SHA-1 check, then skip or download to a stable `.part` with HTTP `Range` resume, idle timeout and retries; worker failures are aggregated without cancelling other files.
5. Extract native jars into `versions/<id>/natives` (flat) and category subdirectories (`java`, `lwjgl`, `jna`, `netty`).
6. Materialize `map_to_resources` / `virtual` assets.
7. Write `vibelauncher-install.json`, which records hashes and file counts.
8. `verify` re-hashes every planned file and checks natives.

Old versions that lack explicit download descriptors get a Maven URL built from the coordinate; the same code handles old `natives` maps.

## Launch pipeline

1. Require an active account and an installed version.
2. Pick Java:
   - manual path if valid;
   - otherwise detect installed runtimes;
   - exact major preferred, older versions require Java 8;
   - download Temurin JRE if allowed.
3. Build argv:
   - modern `arguments.jvm` + `default-user-jvm`; legacy `minecraftArguments`;
   - memory args;
   - `-cp` and a comprehensive `-Djava.library.path` (flat + category dirs);
   - game placeholders (`auth_player_name`, `auth_session`, `game_directory`, `game_assets`, etc.).
   - Microsoft uses the verified Minecraft UUID, Minecraft access token, Xbox XUID and `user_type=msa`; it never falls back to an offline UUID.
4. Spawn `java.exe` with cwd = game directory, capture stdout/stderr to `logs/<version>-<timestamp>.log`.
5. Emit progress/log/exit events to the renderer; stop uses `taskkill /T /F`.

Local/offline UUID is derived from `OfflinePlayer:<username>` with RFC 4122 version/variant bits. Its access token is `0`; no Microsoft endpoint is impersonated. Launch command logs redact the access token.

## IPC contract

Every handler returns one of:

```json
{ "ok": true, "data": ... }
{ "ok": false, "error": { "code": "...", "message": "..." } }
```

API groups: `auth`, `versions`, `install`, `launch`, `settings`, `logs`, `music`, `vivo`, `app`.
Events: `install:progress`, `launch:progress`, `launch:log`, `launch:exit`, `java:progress`, `app:log`, `auth:microsoft-progress`, `pack:progress`, `vivo:progress`.

## UI modularity

Each view owns its DOM and state; `app.js` wires navigation, account state, and events. Replacing the UI with Figma output means replacing `ui/` and keeping the same preload/IPC contract.

## Data root

- Packaged build: `data` next to `VibeLauncher.exe` when writable; otherwise a writable fallback under `%APPDATA%`, `%LOCALAPPDATA%`, home, or temp.
- Development: `.runtime` in the project root.
- `VIBE_DATA_DIR` overrides the data root. `VIBE_USER_DATA` overrides Electron's own userData (cache/lock) separately. Both are intended for tests/portable diagnostics.
