<p align="center">
  <img src="build/icon.png" width="96" alt="VibeLauncher">
</p>

<h1 align="center">VibeLauncher 5.0.0 «Express»</h1>

<p align="center">
  <b>Твой мир. Совсем рядом.</b><br>
  Автономный Minecraft-лаунчер для Windows 10/11 x64: аккаунты, скины, сборки, моды, музыка и своя атмосфера.
</p>

<p align="center">
  <img alt="Version" src="https://img.shields.io/badge/version-5.0.0-a855f7?style=flat-square">
  <img alt="Platform" src="https://img.shields.io/badge/platform-Windows%2010%2F11%20x64-4A7DB5?style=flat-square">
  <img alt="Electron" src="https://img.shields.io/badge/Electron-45.2.3-2B2E3A?style=flat-square">
  <img alt="Node" src="https://img.shields.io/badge/Node-22%2B-339933?style=flat-square">
  <img alt="License" src="https://img.shields.io/badge/license-MIT-C9ED87?style=flat-square">
  <img alt="Status" src="https://img.shields.io/badge/status-stable-a855f7?style=flat-square">
</p>

<p align="center">
  <a href="https://github.com/vitaliksafonov16-source/VibeLauncher/releases/latest">
    <img alt="Download setup" src="https://img.shields.io/badge/Скачать-Setup-a855f7?style=for-the-badge">
  </a>
  <a href="https://github.com/vitaliksafonov16-source/VibeLauncher">
    <img alt="GitHub" src="https://img.shields.io/badge/GitHub-Репозиторий-11140F?style=for-the-badge">
  </a>
</p>

---

## 5.0.0 «Express»

Полностью переработанные скорость и внешний вид: фиолетовый стеклянный интерфейс, быстрые вкладки, плавная установка модов и обновлённый мини-плеер с тремя треками.

- **Тема и персонализация.** Весь интерфейс следует выбранной теме и акцентному цвету: кнопки, панели, ползунки, сердца прогресса, переключатели, индикаторы и приветствие. Выбор темы, акцента, стекла и анимаций сохраняется сразу, без нажатия «Сохранить».
- **Музыкальный свет.** Фон приложения пульсирует в такт музыке: реальный спектр через Web Audio, а если анализ недоступен — плавный синтетический пульс. При включённом «Меньше анимаций» свет выключается.
- **Тёмное стекло без нативного акрила.** Окно непрозрачное, стеклянные панели и пресеты «мягкое / матовое / ультра / выкл» рисуются в CSS.
- **Мини-плеер.** Треки `Menu of Tomorrow`, `Nostalgic Digital Exploration` и `Interface Pulse`, импорт MP3/OGG/WAV/FLAC/M4A, перемотка, громкость и режим «Я» с медиасессией Windows (включая Яндекс Музыку).
- **Скины.** Голова надетого скина показывается в сайдбаре, карточке аккаунта, на главной и в правой колонке. Для локального/Ely.by аккаунта берётся скин из выбранной сборки, затем последний применённый скин, затем самый новый скин из библиотеки.

---

## Главная

<p align="center">
  <img src="docs/screenshots/home.png" alt="Главная VibeLauncher" width="920">
  <br>
  <sub><b>Главная</b> — выбранная сборка, hero-карточка, быстрые действия, правая колонка с аккаунтом и мини-плеер внизу.</sub>
</p>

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
  <br><sub><b>Мои сборки</b> — установленные версии, отдельные modpack-папки и быстрый запуск.</sub>
</td>
</tr>
<tr>
<td width="50%">
  <img src="docs/screenshots/modrinth.png" alt="Modrinth" width="100%">
  <br><sub><b>Modrinth</b> — моды, шейдеры, ресурспаки и сборки с проверкой зависимостей.</sub>
</td>
<td width="50%">
  <img src="docs/screenshots/skins.png" alt="Скины" width="100%">
  <br><sub><b>Скины</b> — библиотека PNG, Ely.by, Microsoft, Quick Skin и мини-плеер.</sub>
</td>
</tr>
<tr>
<td colspan="2" align="center">
  <img src="docs/screenshots/settings.png" alt="Настройки" width="62%">
  <br><sub><b>Настройки</b> — темы, акцент, стекло, память, Java и папка игры.</sub>
</td>
</tr>
</table>

---

## Возможности

### 🎨 Темы, которые меняют всё

- **Vibe** — фиолетовый экспресс (тема по умолчанию);
- **Amethyst** — глубокий аметист;
- **Ocean** — холодный синий;
- **Ember** — тёплый закат;
- **Sakura** — розовый и мягкий;
- **Mono** — чёрно-белый.

Плюс свой акцентный цвет: кнопки, вкладки, навигация, плеер, ползунки, сердца, индикаторы и иконка окна подстраиваются под тему.

### 🧊 Жидкое стекло

- пресеты **выключено / мягкое / матовое / ультра**;
- CSS-blur с подсветкой граней и тенями на непрозрачном окне;
- включается в **Настройки → Персонализация** и сохраняется сразу.

### 🌌 Музыкальный фон

- три радиальных пятна света за интерфейсом реагируют на бас, середину и высокие частоты;
- реальный анализатор Web Audio, синтетический пульс как запасной вариант;
- уважает настройку «Меньше анимаций».

### 🎵 Мини-плеер и SMTC

- встроенные треки `Menu of Tomorrow`, `Nostalgic Digital Exploration`, `Interface Pulse`;
- импорт MP3/OGG/WAV/FLAC/M4A, перемотка, громкость, следующий/предыдущий трек;
- режим **«Я»** подхватывает медиасессию Windows, включая Яндекс Музыку.

### 🧬 Quick Skin, CustomSkinLoader и аватар

- Quick Skin 4.1.0 для 26.3 и 1.21.1: 3D-модель и выбор скина прямо в игре;
- локальные скины через CustomSkinLoader;
- аватар в сайдбаре, карточке аккаунта, на главной и в правой колонке — голова надетого скина.

### ⚡ Скорость и память

- ленивый рендер и кеш вкладок: главная, сборки, каталог, Modrinth и скины не перерисовываются без изменений;
- асинхронное сканирование контента, SHA-1 и разбор JAR — окно не замирает при установке модов;
- параллельный поиск Java с кешем;
- установка Java и повторные загрузки устойчивы к OneDrive/EPERM: переименование с повтором, копирование как запасной путь, очистка недокачанных архивов;
- настройки чинятся по полям и больше не сбрасывают тему из-за удалённой Java или недоступной папки.

### 🖼 Панорама твоего мира

- выбери скриншот вручную;
- или нажми **«Последний скриншот»** — лаунчер возьмёт свежий кадр из `.minecraft/screenshots`;
- панорама появляется на главной вместо стандартной сцены.

### 🎬 Обучение при первом запуске

Четыре анимированных экрана с рассказом о лаунчере, автопереключением и финальным выбором темы. Показывается один раз.

### 🧩 Выборочные моды и загрузчики

У каждого `.jar` в **Контенте** есть переключатель:

- **ВКЛ** — мод активен;
- **ВЫКЛ** — файл переименован в `.jar.disabled`, но не удалён.

Есть общий тумблер `mods ⇄ mods.off`. Fabric ⇄ Forge ⇄ Vanilla переключаются из окна версии: совместимые моды остаются, несовместимые показываются списком и после подтверждения переносятся в `mods.incompatible`.

### 📦 Сборки в один клик

В Modrinth есть раздел **«Сборки»**: `.mrpack` скачивается и импортируется в отдельную папку `instances/packs/...` с собственным `pack.json`.

### 🔔 Обновления через GitHub

Лаунчер проверяет релизы GitHub, показывает баннер и умеет запускать setup в режиме обновления. Репозиторий задаётся в настройках. Command Palette открывается по `Ctrl+K`.

### 💻 Установщик

Setup находит существующую установку, предлагает обновить её с сохранением `data` или удалить, умеет ставить лаунчер в выбранную папку и создаёт ярлыки.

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
npm run version:set -- 5.0.1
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
- Скины принимаются как PNG любого разумного размера; для Microsoft изображение нормализуется до 64×64/64×32.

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
2. Создай GitHub Release с тегом `v5.0.1`.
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

Покрыты аккаунты, хеши, сессии, Ely.by, Microsoft-последовательность, правила Minecraft, аргументы запуска, настройки, скины, аватар из скина, импорт пакетов и перенос Java-рантайма.

---

## Известные ограничения

- Только **Windows 10/11 x64**.
- Сборки **не подписаны** — SmartScreen может предупредить.
- GUI Minecraft под тему лаунчера **не реализован**; есть только ресурспак кнопок/фона.
- Автоматическая 6-сторонняя панорама требует отдельного мода. Сейчас доступен выбор скриншота и «последний скриншот».
- Импорт `.mrpack` создаёт отдельную папку сборки в `instances/packs/`; обычные моды/шейдеры ставятся в `instances/<version>/`.
- Quick Skin и CustomSkinLoader требуют Fabric/Forge. Чистая ваниль без загрузчика не поддерживается.
- Обновления проверяются при запуске и по таймеру; GitHub не даёт push-уведомления в закрытое приложение.

---

## Лицензия

MIT. См. [LICENSE](LICENSE).

<p align="center">
  <sub>Сделано с любовью к Minecraft и нормальному интерфейсу.</sub>
</p>
