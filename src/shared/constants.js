'use strict';

const APP_NAME = 'VibeLauncher';
const APP_VERSION = '5.5.0';
const APP_BUILD = '5.5.0';
const APP_CHANGELOG = [
  '5.5.0 Express — Spotify, другие источники музыки и локальный ИИ-помощник VivoAsst',
  '• Плеер: Spotify (приложение и веб), Яндекс Музыка, браузеры, VLC, AIMP, MusicBee и любые системные медиа-сессии Windows',
  '• Выбор источника и конкретной сессии, бейджи сервисов, обложки и управление из мини-плеера',
  '• VivoAsst — необязательный open-source помощник на Qwen2.5-1.5B-Instruct (Apache-2.0) и llama.cpp (MIT)',
  '• Собирает настоящие отдельные сборки по описанию или по списку модов через Modrinth: Fabric/Forge + моды',
  '• Единое поле ввода: VivoAsst сам определяет, описание это или список модов',
  '• Чат с Виво: разбор ошибок и логов, советы по модам и обсуждение Minecraft',
  '• Модель (~1.1 ГБ) скачивается только по галочке в установщике или по кнопке в разделе VivoAsst',
  '5.0.1 Express — пиксельный интерфейс, плеер в шапке и новые настройки',
  '• Полностью переработанный фиолетовый интерфейс со стеклянными панелями',
  '• Быстрое переключение вкладок: ленивый рендер, кеш и меньше анимаций',
  '• Плавная установка модов и сборок — тяжёлые операции больше не блокируют окно',
  '• Экономия памяти: остановленные таймеры, очистка списков и кешей',
  '• Новый мини-плеер с эквалайзером и тремя треками VibeLauncher',
  '• Поиск по лаунчеру, карточки серверов и быстрые действия на главной',
  '• Каталог, контент, скины и настройки сохранены и ускорены',
  '4.0.0 Demo — темы, стекло, панорама и персонализация',
  '• Экран аккаунта, установщик и личные PNG-скины',
  '• Вход Microsoft, Ely.by и автономные аккаунты с быстрым выбором',
  '• Fabric + Sodium + Iris и Forge в выбранную сборку',
  '• Modrinth-зависимости и импорт .mcpack/.mrpack',
  '3.0.0 — стабильная база лаунчера',
  '• Каталог версий Mojang, установка и проверка целостности',
  '• Отдельные папки instances для модов, шейдеров и миров',
  '• Мини-плеер, темы и анимации',
].join('\n');

const MANIFEST_URL = 'https://piston-meta.mojang.com/mc/game/version_manifest_v2.json';
const RESOURCES_BASE = 'https://resources.download.minecraft.net';
const LIBRARIES_BASE = 'https://libraries.minecraft.net';
const USER_AGENT = `${APP_NAME}/${APP_BUILD} (+https://localhost)`;
const VERSION_TYPES = {
  release: 'Release',
  snapshot: 'Snapshot',
  old_beta: 'Beta',
  old_alpha: 'Alpha',
};

module.exports = {
  APP_NAME,
  APP_VERSION,
  APP_BUILD,
  APP_CHANGELOG,
  MANIFEST_URL,
  RESOURCES_BASE,
  LIBRARIES_BASE,
  USER_AGENT,
  VERSION_TYPES,
};
