'use strict';

const { spawnSync } = require('node:child_process');

const AUTH_PROTOCOL = 'msal1169d87d-0ba9-4adb-bedc-38bc35d394ce';

// Windows/browsers deliver the callback in slightly different shapes: quoted
// arguments, upper-case scheme letters, a trailing slash after the host, or a
// URL embedded in a larger switch. Normalize before checking or passing it on.
function normalizeAuthUrl(value) {
  if (typeof value !== 'string') return '';
  let text = value.replace(/^\uFEFF/, '').trim();
  if (!text) return '';
  const quote = text[0];
  if ((quote === '"' || quote === "'") && text.endsWith(quote)) {
    text = text.slice(1, -1).trim();
  }
  const prefix = `${AUTH_PROTOCOL}://`;
  const index = text.toLowerCase().indexOf(prefix);
  if (index < 0) return '';
  text = text.slice(index).trim();
  // Drop trailing quotes that some shells leave around command-line arguments.
  text = text.replace(/^["']+|["']+$/g, '');
  return text;
}

function extractAuthUrl(args) {
  for (const arg of Array.isArray(args) ? args : []) {
    const url = normalizeAuthUrl(arg);
    if (url) return url;
  }
  return '';
}

function parseAuthUrl(value) {
  const normalized = normalizeAuthUrl(value);
  if (!normalized) return null;
  let url;
  try {
    url = new URL(normalized);
  } catch {
    return null;
  }
  if (url.protocol.toLowerCase() !== `${AUTH_PROTOCOL}:`) return null;
  const host = url.hostname.toLowerCase();
  const pathName = url.pathname.replace(/^\/+/, '').replace(/\/+$/, '').toLowerCase();
  if (host !== 'auth' && !(host === '' && pathName === 'auth')) return null;
  return url;
}

function buildProtocolCommand(execPath, extraArgs = []) {
  const parts = [execPath, ...extraArgs, '%1'].map((part) => `"${String(part).replace(/"/g, '\\"')}"`);
  return parts.join(' ');
}

function registerWindowsProtocol(protocol, execPath, extraArgs = [], { spawn = spawnSync, onError } = {}) {
  const root = `HKCU\\Software\\Classes\\${protocol}`;
  const command = buildProtocolCommand(execPath, extraArgs);
  const commands = [
    ['add', root, '/ve', '/d', `URL:VibeLauncher`, '/f'],
    ['add', root, '/v', 'URL Protocol', '/d', '', '/f'],
    ['add', `${root}\\DefaultIcon`, '/ve', '/d', execPath, '/f'],
    ['add', `${root}\\shell\\open\\command`, '/ve', '/d', command, '/f'],
  ];
  for (const args of commands) {
    try {
      const result = spawn('reg.exe', args, { windowsHide: true, encoding: 'utf8' });
      if (!result || result.status !== 0) {
        const detail = result?.stderr?.trim() || result?.error?.message || `reg.exe exit ${result?.status ?? 'null'}`;
        onError?.(`${args[1]} ${args[2] || ''}`.trim() + `: ${detail}`);
        return false;
      }
    } catch (error) {
      onError?.(`${args[1]}: ${error.message}`);
      return false;
    }
  }
  return true;
}

// Routes custom-protocol callbacks into the Microsoft provider. Callbacks can
// arrive before services exist (process.argv / open-url during cold start) or
// before a sign-in started (queued and retried after startup).
function createAuthBridge({ getMicrosoft, logger, onUnhandled } = {}) {
  const queue = [];
  const seen = new Set();

  const attempt = (url, source) => {
    const microsoft = getMicrosoft?.();
    if (typeof microsoft?.handleRedirectUrl !== 'function') return false;
    let handled = false;
    try {
      handled = Boolean(microsoft.handleRedirectUrl(url));
    } catch (error) {
      logger?.warn?.(`Microsoft auth callback failed (${source}): ${error.message}`);
      return false;
    }
    if (handled) {
      logger?.info?.(`Microsoft auth callback handled (${source})`);
      return true;
    }
    return false;
  };

  const enqueue = (rawUrl, source = 'callback') => {
    const url = normalizeAuthUrl(rawUrl);
    if (!url) return false;
    if (attempt(url, source)) return true;
    if (!seen.has(url)) {
      seen.add(url);
      queue.push({ url, source });
      logger?.warn?.(`Microsoft auth callback queued (${source}): no pending sign-in yet`);
    }
    return false;
  };

  const handleArgs = (args, source = 'argv') => {
    let found = false;
    for (const arg of Array.isArray(args) ? args : []) {
      const url = normalizeAuthUrl(arg);
      if (!url) continue;
      found = true;
      enqueue(url, source);
    }
    return found;
  };

  // Flush is async because a callback can arrive on a cold start (the user
  // clicked the browser link after the launcher was restarted). In that case
  // the provider completes the stored PKCE exchange instead of only matching
  // an in-memory pending promise.
  const flush = async (source = 'flush') => {
    let handled = 0;
    const items = queue.splice(0);
    for (const item of items) {
      let ok = attempt(item.url, `${source}:${item.source}`);
      if (!ok) {
        const microsoft = getMicrosoft?.();
        if (typeof microsoft?.handleColdStartRedirect === 'function') {
          try {
            const result = await microsoft.handleColdStartRedirect(item.url);
            if (result) {
              ok = true;
              logger?.info?.(`Microsoft auth callback handled (${source}:${item.source}:cold-start)`);
            }
          } catch (error) {
            logger?.warn?.(`Microsoft auth cold-start callback failed (${source}): ${error.message}`);
          }
        }
      }
      if (ok) {
        handled += 1;
        seen.delete(item.url);
        continue;
      }
      seen.delete(item.url);
      try {
        onUnhandled?.({ url: item.url, source: item.source });
      } catch {}
      logger?.warn?.(`Microsoft auth callback dropped (${item.source}): sign-in was not pending in this process`);
    }
    return handled;
  };

  const size = () => queue.length;

  return { enqueue, handleArgs, flush, size };
}

module.exports = {
  AUTH_PROTOCOL,
  normalizeAuthUrl,
  extractAuthUrl,
  parseAuthUrl,
  buildProtocolCommand,
  registerWindowsProtocol,
  createAuthBridge,
};
