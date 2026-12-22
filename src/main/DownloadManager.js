'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { ensureDir, sha1File, formatBytes } = require('./Util');

class DownloadManager {
  constructor({ logger, http }) {
    this.logger = logger;
    this.http = http;
  }

  async existingFileValid(task, { verifyHashes = true } = {}) {
    try {
      const stat = fs.statSync(task.dest);
      if (task.size && stat.size !== Number(task.size)) return false;
      if (verifyHashes && task.sha1) {
        const hash = await sha1File(task.dest);
        return hash.toLowerCase() === String(task.sha1).toLowerCase();
      }
      return stat.size > 0;
    } catch {
      return false;
    }
  }

  async run(tasks, { concurrency = 4, force = false, verifyHashes = true, signal, onProgress } = {}) {
    const controller = new AbortController();
    const runSignal = signal ? AbortSignal.any([signal, controller.signal]) : controller.signal;
    const unique = [];
    const seen = new Set();
    for (const task of tasks) {
      if (!task || !task.dest) continue;
      const key = path.resolve(task.dest).toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      unique.push(task);
    }
    const total = unique.length;
    const totalBytes = unique.reduce((sum, task) => sum + (Number(task.size) || 0), 0);
    let completed = 0;
    let downloadedBytes = 0;
    let lastEmit = 0;
    let lastMessage = '';
    const startedAt = Date.now();

    const emit = (message, forceEmit = false) => {
      const now = Date.now();
      if (!forceEmit && now - lastEmit < 120) return;
      lastEmit = now;
      lastMessage = message;
      const bytesDone = Math.min(totalBytes, downloadedBytes);
      const percent = total === 0 ? 100 : Math.round((completed / total) * 1000) / 10;
      try {
        onProgress?.({
          completed,
          total,
          percent,
          bytesDone,
          bytesTotal: totalBytes,
          bytesLabel: totalBytes > 0 ? `${formatBytes(bytesDone)} / ${formatBytes(totalBytes)}` : formatBytes(bytesDone),
          message,
          speedBytesPerSecond: downloadedBytes / Math.max(0.25, (now - startedAt) / 1000),
        });
      } catch {}
    };

    if (total === 0) {
      emit('Все файлы уже на месте', true);
      return { total: 0, skipped: 0, downloaded: 0, bytes: 0 };
    }

    emit('Проверка файлов...', true);
    let nextIndex = 0;
    let downloaded = 0;
    let skipped = 0;
    const failures = [];

    const worker = async () => {
      while (true) {
        if (runSignal.aborted) throw runSignal.reason || new Error('Установка отменена');
        const index = nextIndex++;
        if (index >= total) return;
        const task = unique[index];
        const label = task.label || path.basename(task.dest);
        try {
          const valid = !force && await this.existingFileValid(task, { verifyHashes });
          if (valid) {
            skipped++;
            completed++;
            downloadedBytes += Number(task.size) || 0;
            emit(`Проверено: ${label}`);
            continue;
          }
          ensureDir(path.dirname(task.dest));
          emit(`Загрузка: ${label}`);
          let lastChunk = 0;
          await this.http.download(task.url, task.dest, {
            sha1: task.sha1,
            size: task.size,
            signal: runSignal,
            retries: task.retries ?? 5,
            onChunk: (chunk, received, expected) => {
              const delta = Math.max(0, received - lastChunk);
              lastChunk = received;
              downloadedBytes += delta;
              emit(`Загрузка: ${label} (${Math.min(100, Math.round((received / (expected || task.size || received || 1)) * 100))}%)`);
            },
          });
          downloaded++;
          completed++;
          emit(`Готово: ${label}`);
        } catch (error) {
          if (runSignal.aborted) throw error;
          this.logger?.error('download', `Failed to download ${task.url}`, error);
          failures.push({ task, error });
          // A single unavailable file must not cancel all other parallel
          // downloads: finish the rest, then report the failed files together.
          emit(`Ошибка: ${label} — ${error.message}`, true);
        }
      }
    };

    await Promise.all(Array.from({ length: Math.min(concurrency, total) }, () => worker()));
    if (failures.length) {
      emit(`Загрузка завершена с ошибками: ${failures.length} из ${total} файлов не скачано`, true);
      const failed = failures[0];
      const label = failed.task.label || path.basename(failed.task.dest);
      const summary = failures.length === 1
        ? `Не удалось скачать файл ${label}: ${failed.error.message}`
        : `Не удалось скачать ${failures.length} из ${total} файлов. Первый: ${label}: ${failed.error.message}`;
      const error = new Error(summary);
      error.cause = failed.error;
      error.failures = failures;
      throw error;
    }
    emit(`Загрузка завершена: ${downloaded} новых, ${skipped} уже было`, true);
    return { total, skipped, downloaded, bytes: downloadedBytes };
  }
}

module.exports = { DownloadManager };
