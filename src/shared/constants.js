'use strict';

const APP_NAME = 'VibeLauncher';
const APP_VERSION = '4.0.0';
const APP_BUILD = '4.0.0';
const APP_CHANGELOG = [
  'Beta-Test 2.0.0 — account screen, installer and personal skins',
  '• Вход Microsoft, Ely.by и автономные аккаунты с быстрым выбором последних сессий',
  '• Личная библиотека PNG-скинов и установка на активный Microsoft-профиль',
  '• Fabric + Sodium + Iris и Forge устанавливаются в выбранную сборку',
  '• Локальный скин через CustomSkinLoader и мини-плеер с музыкой Millida',
  '• Голова надетого скина в аккаунте, скин Ely.by без обязательного мода',
  '• Modrinth-зависимости, совместимость Sodium/Iris и импорт .mcpack/.mrpack',
  '• Активные кнопки установки и понятная ошибка, если JAR занят запущенной игрой',
  '• Кастомный setup с дизайном лаунчера и живым прогрессом установки',
  '• Переключение Fabric/Forge/Vanilla с проверкой модов и тумблером mods.off',
  '• Windows setup с фирменной иконкой; пользовательские данные хранятся отдельно',
  '1.6.0 — Microsoft authentication diagnostics',
  '• Диагностика Microsoft OAuth, Xbox Live, XSTS и Minecraft Services',
  '• Безопасный вывод HTTP-статуса и очищенного сообщения Minecraft Services',
  '• Проверка лицензии Minecraft Java Edition только после успешной авторизации',
  '1.5.0 — design update',
  '• Новый интерфейс по макету: тёмно-зелёная тема, боковая навигация, кастомный заголовок',
  '• Экран загрузки с пиксельными сердцами и анимациями',
  '• Анимированное приветствие после входа: «привет "ник"» пиксельным шрифтом',
  '• Вход через Ely.by (Yggdrasil) и автоматический authlib-injector для игры на серверах Ely.by',
  '• Отдельная папка instances для каждой версии: моды, шейдеры, ресурспаки и миры не смешиваются',
  '• Каталог Modrinth: поиск и установка модов, шейдеров и ресурспаков сразу в папку выбранной версии',
  '• Разделы: Главная, Мои сборки, Каталог, Контент, Консоль, Настройки',
  '• Управление версией, установка, проверка целостности и запуск в единой панели',
  '• Быстрый старт списка версий из кеша и ленивый рендер каталога',
  '• Плавные переходы, hover/press-анимации и параллакс пейзажа',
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
