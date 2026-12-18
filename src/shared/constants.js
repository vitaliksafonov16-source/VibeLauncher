'use strict';

const APP_NAME = 'VibeLauncher';
const APP_VERSION = '5.1.0';
const APP_BUILD = '5.1.0';
const APP_CHANGELOG = [
  '5.1.0 Express — пиксельные обложки, Яндекс Музыка и сборки Modrinth',
  '• У каждого трека своя пиксельная обложка: встроенные арты и генерация для импортированных',
  '• Плеер с плейлистом, выбором источника и обложками из Яндекс Музыки (приложение и браузер)',
  '• Сборки Modrinth и импортированные .mrpack стали отдельными версиями со своими модами и мирами',
  '• Установка Fabric/Forge и модов идёт в выбранную сборку, не затрагивая остальные',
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
