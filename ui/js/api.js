const vibe = window.vibe;

export class ApiError extends Error {
  constructor(message, code = 'ERROR', diagnostic = null) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.diagnostic = diagnostic;
  }
}

export async function call(promise) {
  let result;
  try {
    result = await promise;
  } catch (error) {
    throw new ApiError(error.message || String(error));
  }
  if (!result || result.ok !== true) {
    throw new ApiError(
      result?.error?.message || 'Неизвестная ошибка',
      result?.error?.code || 'ERROR',
      result?.error?.diagnostic || null,
    );
  }
  return result.data;
}

export function formatBytes(bytes) {
  const value = Number(bytes);
  if (!Number.isFinite(value) || value <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const index = Math.min(units.length - 1, Math.floor(Math.log(value) / Math.log(1024)));
  return `${(value / 1024 ** index).toFixed(index === 0 ? 0 : 1)} ${units[index]}`;
}

export function formatDate(value) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString('ru-RU', { day: '2-digit', month: 'short', year: 'numeric' });
}

export function formatDateTime(value) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

export function debounce(fn, delay = 120) {
  let timer;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), delay);
  };
}

export { vibe };
