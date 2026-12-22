# Third-party assets

## CustomSkinLoader v15.1

- File: `resources/skinmod/CustomSkinLoader_Universal-15.1.jar`
- Source: https://github.com/xfl03/MCCustomSkinLoader
- License: GPL-3.0-only (source); official unmodified binary may be used and shared in modpacks with attribution.
- SHA-256: `c8769a38b3cc1da2a7b2f5827d1a53a24cd1ef6d0784b1eb545569f5882a2ffb`
- Purpose: loads the local PNG from VibeLauncher through `CustomSkinLoader/LocalSkin/skins/<username>.png`.

## Quick Skin 4.1.0

- Files: `Quick Skin - Fabric - 26.3-4.1.0.jar`, `Quick Skin - Fabric - 1.21.1-4.1.0.jar` (installed into the user's instances, not bundled in the app).
- Source: https://github.com/The-Plum-Team/Quick-Skin-Mod
- License: see the project repository (`NOASSERTION` per GitHub).
- Purpose: in-game 3D skin model, local skin library and selection GUI; launcher skins are synced to `%APPDATA%\QuickSkin\skins`.

## VibeLauncher UI resource pack

- File: `VibeLauncher-UI.zip` in each instance's `resourcepacks`.
- Generated from the vanilla GUI button/background textures and recoloured to the launcher palette.
- It only styles vanilla GUI buttons/menu background; it is not a full custom client GUI.


## VibeLauncher 5.0 music

- Files: `resources/music/01-menu-of-tomorrow.mp3`, `resources/music/02-nostalgic-digital-exploration.mp3`, `resources/music/03-interface-pulse.mp3`.
- Supplied by the project owner for the 5.0.0 «Express» build; the previous Millida tracks were removed.
- The player also works with any user-imported local audio files; deleting `resources/music` disables only the bundled set.

## MinecraftDefault font

- Files: `ui/fonts/MinecraftDefault-Regular.ttf`, `ui/fonts/MinecraftDefault-Bold.ttf`.
- Supplied for use in this project (the files include Cyrillic glyphs).
- Used only as UI display typography through the local `MinecraftDefault` `@font-face`; no game assets or textures are derived from it.

## VivoAsst: Qwen2.5-1.5B-Instruct GGUF

- Model: `qwen2.5-1.5b-instruct-q4_k_m.gguf` (Q4_K_M quantization, 1,117,320,736 bytes).
- Source: https://huggingface.co/Qwen/Qwen2.5-1.5B-Instruct-GGUF
- Upstream model: Qwen2.5-1.5B-Instruct, https://huggingface.co/Qwen/Qwen2.5-1.5B-Instruct
- License: Apache-2.0.
- Not bundled in the repository or installer; downloaded only when the user enables the VivoAsst option in Setup or clicks the download button in the VivoAsst section. Stored in `<data root>/vivoasst/models/`. The mirror `https://hf-mirror.com/...` is tried if the primary host fails.

## VivoAsst runtime: llama.cpp

- Version: b13522 CPU x64 for Windows (`llama-completion.exe` and its DLLs).
- Source: https://github.com/ggml-org/llama.cpp/releases/tag/b13522
- License: MIT (the archive also includes LLVM/OpenMP runtime binaries under their own licenses).
- Runtime files are not stored in git: `scripts/fetch-vivoasst-runtime.js` downloads them into git-ignored `vendor/vivoasst/llama/`, and the portable/Setup builds copy them into `resources/app/vendor/vivoasst/llama/`.

## Minecraft

Minecraft is a trademark of Mojang Studios/Microsoft. VibeLauncher is not affiliated with Mojang or Microsoft.
