# VibeLauncher: обновления через GitHub

## 1. Что публиковать

В GitHub Releases:

- тег версии, например `v5.0.0`;
- установщик `VibeLauncher-5.0.0-Setup.exe`;
- файл `latest.json`.

Пример `latest.json`:

```json
{
  "version": "5.0.0",
  "channel": "stable",
  "published_at": "2026-12-13T00:00:00Z",
  "notes": "VibeLauncher 5.0.0 Express — скорость, новый дизайн и музыка",
  "url": "https://github.com/OWNER/REPO/releases/download/v5.0.0/VibeLauncher-5.0.0-Setup.exe",
  "sha256": "СХЕШ_УСТАНОВЩИКА",
  "minimum_version": "5.0.0"
}
```

`url` и `sha256` обязательны: лаунчер должен скачать именно проверенный файл.

## 2. Проверка версии в лаунчере

Добавить `src/main/UpdateService.js`:

```js
const LATEST = 'https://api.github.com/repos/OWNER/REPO/releases/latest';

async function check(currentVersion) {
  const response = await fetch(LATEST, {
    headers: {
      'Accept': 'application/vnd.github+json',
      'User-Agent': 'VibeLauncher-Updater',
    },
  });
  if (!response.ok) throw new Error(`GitHub ${response.status}`);
  const release = await response.json();
  const version = String(release.tag_name || '').replace(/^v/, '');
  return {
    version,
    newer: compareVersions(version, currentVersion) > 0,
    url: release.assets?.find((a) => a.name.endsWith('-Setup.exe'))?.browser_download_url,
    notes: release.body || '',
    publishedAt: release.published_at,
  };
}
```

Проверять:

- при запуске лаунчера;
- раз в 6 часов, пока лаунчер открыт;
- вручную по кнопке «Проверить обновление».

Кэшировать ответ на диск, иначе GitHub API быстро упрётся в лимит **60 запросов/час** без токена. Токен в клиент не встраивать.

## 3. Уведомление

При `newer === true`:

- показать баннер в лаунчере: «Доступна версия 5.0.0»;
- кнопки «Что нового», «Обновить», «Позже»;
- не блокировать игру;
- для критических обновлений добавить `mandatory`.

## 4. Само обновление

1. Скачать установщик во временную папку.
2. Проверить SHA-256.
3. Запустить установщик в режиме обновления:

```text
VibeLauncher-5.0.0-Setup.exe /S /D=C:\Users\...\AppData\Local\VibeLauncher
```

4. Setup находит установку, распаковывает файлы, **не трогает `data`**.
5. После выхода запустить новую версию.
6. Если лаунчер запущен — попросить закрыть его или закрыть автоматически после подтверждения.

Наш setup уже умеет:

- находить установку в `%LOCALAPPDATA%\VibeLauncher` и `Program Files`;
- обновлять поверх;
- вручную выбирать папку;
- делать backup `data` через «Сброс».

## 5. «В реальном времени» для всех старых версий

GitHub сам по себе не умеет пушить уведомления в приложение. Варианты:

### Вариант A — просто и надёжно

Лаунчер проверяет GitHub при каждом запуске и раз в 30–60 минут. Все, кто запускает старую версию, увидят баннер максимум через час. Для закрытого лаунчера — при следующем запуске.

### Вариант B — почти реальное время

1. GitHub Actions на событие `release` вызывает webhook.
2. Webhook принимает маленький backend: Cloudflare Worker, Supabase Edge Function или свой сервер.
3. Backend хранит последнюю версию и рассылает событие через WebSocket/SSE.
4. Лаунчер подписывается на `wss://...` и показывает баннер сразу.
5. Backend всё равно нужен: GitHub не даёт клиентам push-канал.

### Вариант C — уведомления для закрытого приложения

Нужен установленный компонент/служба или Windows Toast через сервер. Это уже отдельное приложение-обновлятор, а не просто GitHub API.

## 6. Безопасность

- Подписать установщик код-сертификатом, иначе SmartScreen будет предупреждать.
- Публиковать SHA-256 и проверять его перед запуском.
- Не хранить GitHub-токен в лаунчере.
- Не позволять серверу присылать произвольный URL: только доверенный домен GitHub Releases.
- Для beta/stable использовать отдельные `latest.json` или поле `channel`.

## 7. Порядок внедрения

1. Создать публичный репозиторий и первый Release.
2. Добавить `latest.json` и SHA-256.
3. Добавить `UpdateService` с проверкой версии.
4. Добавить баннер и кнопку ручной проверки.
5. Добавить скачивание и запуск setup с `/S /D=...`.
6. Добавить GitHub Actions/webhook, если нужен push.
7. Подписать установщик и включить проверку подписи.
