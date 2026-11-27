# План миграции на Rust/Tauri

## Этап 1 — каркас (готово в ветке)

- [x] Tauri 2 + Rust.
- [x] Окно 1280×800.
- [x] Чтение data 4.0.0.
- [x] SQLite-аккаунты только чтение.
- [x] Настройки, версии, Java.
- [x] Alpha UI.

## Этап 2 — аккаунты

- [ ] SQLite users/sessions.
- [ ] scrypt-хеши (RustCrypto).
- [ ] Вход/регистрация.
- [ ] Ely.by.
- [ ] Microsoft OAuth через WebView/loopback.
- [ ] Восстановление сессии.

## Этап 3 — Minecraft

- [ ] Mojang version manifest.
- [ ] Скачивание client/libraries/assets.
- [ ] SHA-1 проверка.
- [ ] Java runtime.
- [ ] Аргументы legacy/modern.
- [ ] Запуск процесса и логи.

## Этап 4 — загрузчики

- [ ] Fabric Meta.
- [ ] Fabric profile.
- [ ] Forge installer.
- [ ] Переключение Fabric/Forge/Vanilla.
- [ ] Проверка модов.

## Этап 5 — контент

- [ ] Modrinth API.
- [ ] Зависимости и конфликты.
- [ ] `.mrpack`.
- [ ] Отдельные папки сборок.
- [ ] Скины/CustomSkinLoader/Quick Skin.

## Этап 6 — UI

- [ ] Перенос тем и стекла.
- [ ] Плеер.
- [ ] Онбординг.
- [ ] Обновлятор.
- [ ] Тесты.

## Этап 7 — релиз

- [ ] Подпись.
- [ ] Установщик.
- [ ] Сравнение RAM/CPU с 4.0.0.
- [ ] Релиз 5.0.0.
