<p align="center">
  <img src="build/icon.png" width="96" alt="VibeLauncher">
</p>

<h1 align="center">VibeLauncher</h1>

<p align="center">
  <b>Твой мир. Совсем рядом.</b><br>
  Уютный Minecraft-лаунчер для Windows: аккаунты, скины, сборки, моды, музыка и своя атмосфера.
</p>

<p align="center">
  <img alt="Version" src="https://img.shields.io/badge/version-4.0.0-94CA62?style=flat-square">
  <img alt="Platform" src="https://img.shields.io/badge/platform-Windows%2010%2F11%20x64-4A7DB5?style=flat-square">
  <img alt="Electron" src="https://img.shields.io/badge/Electron-45.2.3-2B2E3A?style=flat-square">
  <img alt="Node" src="https://img.shields.io/badge/Node-22%2B-339933?style=flat-square">
  <img alt="License" src="https://img.shields.io/badge/license-MIT-C9ED87?style=flat-square">
  <img alt="Status" src="https://img.shields.io/badge/status-beta-F2C14E?style=flat-square">
</p>

<p align="center">
  <a href="https://github.com/vitaliksafonov16-source/VibeLauncher/releases/latest">
    <img alt="Download setup" src="https://img.shields.io/badge/Скачать-Setup-94CA62?style=for-the-badge">
  </a>
  <a href="https://github.com/vitaliksafonov16-source/VibeLauncher">
    <img alt="GitHub" src="https://img.shields.io/badge/GitHub-Репозиторий-11140F?style=for-the-badge">
  </a>
</p>

---

## Главная

<p align="center">
  <img src="docs/screenshots/home.png" alt="Главная VibeLauncher" width="920">
  <br>
  <sub><b>Главная</b> — выбранная сборка, сердце-прогресс, быстрые действия и мини-плеер внизу.</sub>
</p>

VibeLauncher — не просто список версий. Это лаунчер, в котором приятно находиться:

- свой **pixel-интерфейс** и кастомный titlebar;
- **6 тем** и любой акцентный цвет;
- **жидкое стекло** в духе macOS;
- **свой курсор**, который меняет цвет вместе с темой;
- обучение при первом запуске;
- панорама из твоего мира;
- аккаунты, скины, моды, сборки и музыка в одном месте.

---

## Скриншоты

<table>
<tr>
<td width="50%">
  <img src="docs/screenshots/catalog.png" alt="Каталог версий" width="100%">
  <br><sub><b>Каталог</b> — все версии Minecraft, фильтры, поиск и статус установки.</sub>
</td>
<td width="50%">
  <img src="docs/screenshots/builds.png" alt="Мои сборки" width="100%">
  <br><sub><b>Мои сборки</b> — установленные версии и быстрый запуск в один клик.</sub>
</td>
</tr>
<tr>
<td width="50%">
  <img src="docs/screenshots/modrinth.png" alt="Modrinth" width="100%">
  <br><sub><b>Modrinth</b> — моды, шейдеры, ресурспаки и сборки с проверкой зависимостей.</sub>
</td>
<td width="50%">
  <img src="docs/screenshots/skins.png" alt="Скины" width="100%">
  <br><sub><b>Скины</b> — библиотека PNG, Ely.by, Microsoft и Quick Skin с 3D-моделью.</sub>
</td>
</tr>
<tr>
<td width="50%">
  <img src="docs/screenshots/settings.png" alt="Настройки" width="100%">
  <br><sub><b>Настройки</b> — память, Java, папка игры и персонализация.</sub>
</td>
<td width="50%">
  <img src="docs/screenshots/logs.png" alt="Логи" width="100%">
  <br><sub><b>Логи</b> — вывод лаунчера и Minecraft без поиска по папкам.</sub>
</td>
</tr>
</table>

<p align="center">
  <img src="docs/screenshots/welcome.png" alt="Экран приветствия" width="920">
  <br>
  <sub><b>Первый вход</b> — аккаунты VibeLauncher, Ely.by и Microsoft на одном экране.</sub>
</p>

<p align="center">
  <img src="docs/screenshots/setup.png" alt="VibeLauncher Setup" width="920">
  <br>
  <sub><b>Setup</b> — собственный WPF-установщик в стиле лаунчера, с прогрессом и панорамой.</sub>
</p>

---

## Фишки Beta 3.0

### 🎨 Темы, которые меняют всё

- **Forest** — тот самый зелёный;
- **Ocean** — холодный синий;
- **Amethyst** — фиолетовый;
- **Ember** — тёплый закат;
- **Sakura** — розовый;
- **Mono** — чёрно-белый.

Плюс свой акцентный цвет: кнопки, вкладки, навигация, плеер, ползунки и иконка окна подстраиваются под тему.

### 🧊 Жидкое стекло

- нативный **acrylic** на Windows 11;
- CSS-blur с подсветкой граней и тенями;
- включается в **Настройки → Персонализация**.

### 🖼 Панорама твоего мира

- выбери скриншот вручную;
- или нажми **«Последний скриншот»** — лаунчер возьмёт свежий кадр из `.minecraft/screenshots`;
- панорама появляется на главной вместо стандартной сцены.

### 🎬 Обучение при первом запуске

Четыре анимированных экрана с рассказом о лаунчере, автопереключением и финальным выбором темы. Показывается один раз.

### 🧩 Выборочные моды

У каждого `.jar` в **Контенте** есть переключатель:

- **ВКЛ** — мод активен;
- **ВЫКЛ** — файл переименован в `.jar.disabled`, но не удалён.

Есть и общий тумблер `mods ⇄ mods.off`.

### 🔁 Fabric ⇄ Forge ⇄ Vanilla

Переключение загрузчика прямо из окна версии:

- совместимые моды остаются;
- несовместимые показываются списком;
- после подтверждения переносятся в `mods.incompatible`;
- при отмене ничего не меняется.

### 📦 Сборки в один клик

В Modrinth есть раздел **«Сборки»**: `.mrpack` скачивается и импортируется в выбранную сборку.

### ☁️ Аккаунты в облаке

Пароли не уходят в облако: синхронизируется только `scrypt`-хеш.

```text
%OneDrive%\VibeLauncher\accounts-cloud.json
```

На другом устройстве с тем же OneDrive можно войти по нику и паролю. Это не серверная авторизация — подробности и ограничения ниже.

### 🔔 Обновления через GitHub

Лаунчер проверяет релизы GitHub, показывает баннер и умеет запускать setup в режиме обновления. Репозиторий задаётся в настройках.

### 🎵 Мини-плеер и SMTC

- встроенные треки Millida;
- импорт MP3/OGG/WAV/FLAC/M4A;
- перемотка, громкость, следующий трек;
- режим **«Я»** подхватывает медиасессию Windows, включая Яндекс Музыку.

### 🧬 Quick Skin и CustomSkinLoader

- Quick Skin 4.1.0 для 26.3 и 1.21.1;
- 3D-модель и выбор скина прямо в игре;
- локальные скины через CustomSkinLoader;
- аватар в лаунчере — голова надетого скина.

---

## Быстрый старт

### Готовая сборка

1. Скачай **Setup** из [Releases](https://github.com/vitaliksafonov16-source/VibeLauncher/releases/latest).
2. Запусти установщик.
3. Выбери папку и нажми **«Установить»**.
4. Войди в аккаунт или создай локальный.
5. Установи версию и запускай.

Setup ставит лаунчер в `%LOCALAPPDATA%\VibeLauncher`, создаёт ярлыки и не удаляет `data` при обновлении.

### Из исходников

```powershell
npm install
npm start
```

Требования: **Windows 10/11 x64**, **Node.js 22+**.

### Сборка

```powershell
# portable
npm run build

# WPF setup
npm run build:setup
```

Новая версия:

```powershell
npm run version:set -- 3.0.1
npm run build
npm run build:setup
```

---

## Аккаунты

| Тип | Вход | Особенности |
|---|---|---|
| **VibeLauncher** | логин + пароль | локальный аккаунт, `scrypt`-хеш |
| **Ely.by** | Ely.by | `authlib-injector`, скин без мода |
| **Microsoft** | браузер | MSAL + Xbox Live + проверка лицензии |

- Пароли локальных аккаунтов хранятся как `scrypt`-хеш.
- Microsoft-токены шифруются Electron `safeStorage`.
- В renderer токены не передаются.
- Облачная синхронизация использует только хеш, не пароль.

> **Безопасность:** локальные аккаунты — для одиночной игры. Для настоящей защиты используй Microsoft или Ely.by.

---

## Моды и загрузчики

- Fabric, Forge, Sodium, Iris и Fabric API — из раздела Modrinth.
- Обязательные зависимости Modrinth скачиваются автоматически.
- Конфликты `incompatible` проверяются до установки.
- Старые конфликтующие JAR заменяются.
- Каждая версия хранит свои `mods`, `shaderpacks`, `resourcepacks`, `saves`, `config`.

```text
instances/<version>/
├── mods/
├── mods.off/            # выключенные моды
├── mods.incompatible/   # перенесённые при смене загрузчика
├── shaderpacks/
├── resourcepacks/
├── saves/
└── config/
```

---

## Пакеты

- `.mcpack` — ZIP с `mods/config/resourcepacks`; Bedrock-пак кладётся в resourcepacks.
- `.mrpack` — читает `modrinth.index.json`, скачивает файлы и overrides.
- Сборки из Modrinth — кнопка **«Установить»** в разделе **«Сборки»**.

---

## Технологии

```text
Electron 45        UI и окно
Node.js 22+        main-процесс
SQLite             аккаунты, сессии, настройки
MSAL               Microsoft OAuth
authlib-injector   Ely.by
Modrinth API v2    моды и сборки
CustomSkinLoader   локальные скины
Quick Skin         3D-скины в игре
```

---

## Структура

```text
main.js                 Electron main
preload.js              contextBridge API
src/main/               сервисы лаунчера
src/shared/constants.js версия и константы
ui/                     HTML/CSS/JS интерфейс
installer/              WPF setup
resources/              музыка и скины
docs/                   документация и скриншоты
test/                   тесты
```

---

## Обновления

Подробная инструкция: [docs/GITHUB_UPDATE.md](docs/GITHUB_UPDATE.md).

Коротко:

1. Собери новый Setup.
2. Создай GitHub Release с тегом `v3.0.1`.
3. Прикрепи `.exe` и `latest.json`.
4. Укажи репозиторий в **Настройки → Загрузки**.

```text
vitaliksafonov16-source/VibeLauncher
```

---

## Тесты

```powershell
npm test
```

Покрыты аккаунты, хеши, сессии, Ely.by, Microsoft-последовательность, правила Minecraft, аргументы запуска, настройки, скины и импорт пакетов.

---

## Известные ограничения

- Только **Windows 10/11 x64**.
- Сборки **не подписаны** — SmartScreen может предупредить.
- GUI Minecraft под тему лаунчера **не реализован**; есть только ресурспак кнопок/фона.
- Автоматическая 6-сторонняя панорама требует отдельного мода. Сейчас доступен выбор скриншота и «последний скриншот».
- Облачные аккаунты — это OneDrive-файл с хешами, а не защищённый auth-сервер.
- Импорт `.mrpack` идёт в **текущую** сборку, а не создаёт отдельный инстанс.
- Quick Skin и CustomSkinLoader требуют Fabric/Forge. Чистая ваниль без загрузчика не поддерживается.
- Обновления проверяются при запуске и по таймеру; GitHub не даёт push-уведомления в закрытое приложение.

---

## Лицензия

MIT. См. [LICENSE](LICENSE).

<p align="center">
  <sub>Сделано с любовью к Minecraft и нормальному интерфейсу.</sub>
</p>
