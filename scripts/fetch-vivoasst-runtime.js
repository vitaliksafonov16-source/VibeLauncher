'use strict';

// Downloads the small CPU runtime used by the local VivoAsst model. The runtime
// is not stored in git: the build scripts call this file before packaging and
// keep the result in vendor/vivoasst/llama (git-ignored).
const fs = require('node:fs');
const path = require('node:path');
const AdmZip = require('adm-zip');
const { APP_VERSION } = require('../src/shared/constants');

const RUNTIME = {
  name: 'llama.cpp',
  version: 'b13522',
  license: 'MIT',
  url: 'https://github.com/ggml-org/llama.cpp/releases/download/b13522/llama-b13522-bin-win-cpu-x64.zip',
};

// Only the files required by llama-completion.exe are kept: the rest of the
// upstream archive (server, quantizer, multimodal tools) would add tens of MB.
const RUNTIME_FILE = /^(llama-completion(?:-impl)?\.(?:exe|dll)|llama-common\.dll|llama\.dll|ggml\.dll|ggml-base\.dll|ggml-cpu-[a-z0-9_]+\.dll|libomp\.dll|LICENSE-LLVM-OpenMP)$/i;

async function ensureRuntime({ root = path.join(__dirname, '..'), log = console.log } = {}) {
  const target = path.join(root, 'vendor', 'vivoasst', 'llama');
  const marker = path.join(target, '.runtime.json');
  const binary = path.join(target, 'llama-completion.exe');
  if (fs.existsSync(binary) && fs.existsSync(marker)) {
    try {
      const meta = JSON.parse(fs.readFileSync(marker, 'utf8'));
      if (meta.version === RUNTIME.version && meta.url === RUNTIME.url) {
        log(`[vivoasst] runtime ${RUNTIME.version} already present: ${target}`);
        return { ...meta, path: target, cached: true };
      }
    } catch {}
  }
  fs.mkdirSync(target, { recursive: true });
  log(`[vivoasst] downloading ${RUNTIME.name} ${RUNTIME.version} runtime...`);
  let buffer;
  const localZip = process.env.VIVO_RUNTIME_ZIP;
  if (localZip && fs.existsSync(localZip)) {
    buffer = fs.readFileSync(localZip);
  } else {
    const response = await fetch(RUNTIME.url, {
      redirect: 'follow',
      headers: { 'User-Agent': `VibeLauncher/${APP_VERSION}` },
    });
    if (!response.ok) throw new Error(`Could not download VivoAsst runtime: HTTP ${response.status}`);
    buffer = Buffer.from(await response.arrayBuffer());
  }
  const zip = new AdmZip(buffer);
  const files = [];
  for (const entry of zip.getEntries()) {
    const name = path.basename(entry.entryName);
    if (entry.isDirectory || !RUNTIME_FILE.test(name)) continue;
    fs.writeFileSync(path.join(target, name), entry.getData());
    files.push(name);
  }
  if (!fs.existsSync(binary)) throw new Error('VivoAsst runtime archive did not contain llama-completion.exe');
  const meta = {
    ...RUNTIME,
    files: files.sort(),
    fetchedAt: new Date().toISOString(),
  };
  fs.writeFileSync(marker, JSON.stringify(meta, null, 2), 'utf8');
  fs.writeFileSync(path.join(target, 'THIRD-PARTY.txt'), [
    `${RUNTIME.name} ${RUNTIME.version}`,
    `Source: ${RUNTIME.url}`,
    `License: ${RUNTIME.license} (see https://github.com/ggml-org/llama.cpp/blob/master/LICENSE)`,
    'Bundled files: ' + files.sort().join(', '),
    '',
  ].join('\r\n'), 'utf8');
  log(`[vivoasst] runtime ready (${files.length} files)`);
  return { ...meta, path: target, cached: false };
}

module.exports = { ensureRuntime, RUNTIME, RUNTIME_FILE };

if (require.main === module) {
  ensureRuntime().catch((error) => {
    console.error(`[vivoasst] ${error.message}`);
    process.exit(1);
  });
}
