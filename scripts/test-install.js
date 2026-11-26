const fs = require('node:fs');
const path = require('node:path');
const { AppPaths } = require('../src/main/AppPaths');
const { Logger } = require('../src/main/Logger');
const { Database } = require('../src/main/Database');
const { HttpClient } = require('../src/main/HttpClient');
const { SettingsManager } = require('../src/main/SettingsManager');
const { VersionManager } = require('../src/main/VersionManager');
const { DownloadManager } = require('../src/main/DownloadManager');
const { JavaManager } = require('../src/main/JavaManager');
const { InstallManager } = require('../src/main/InstallManager');

(async () => {
  const root = path.join(__dirname, '..', '.testdata');
  fs.mkdirSync(root, { recursive: true });
  const paths = new AppPaths(root, root);
  paths.ensureBase();
  const logger = new Logger(paths.logFile(), { onLine: (line) => { if (line.level === 'error' || line.level === 'warn') console.log(`[${line.level}] ${line.scope}: ${line.message}`); } });
  const db = new Database(paths.databaseFile, logger);
  const http = new HttpClient({ logger });
  const settings = new SettingsManager({ db, paths, logger }).load();
  const versions = new VersionManager({ paths, logger, http });
  const download = new DownloadManager({ logger, http });
  const java = new JavaManager({ paths, logger, http });
  const install = new InstallManager({ paths, versionManager: versions, downloadManager: download, http, db, logger });
  const versionId = process.argv[2] || 'b1.7.3';
  await versions.load();
  console.log('manifest versions', versions.versions.length, 'java major', versions.javaMajor(await versions.getDetails(versionId, { gameDir: root })));
  let lastBucket = -1;
  const result = await install.install({
    versionId,
    gameDir: root,
    force: false,
    onProgress: (p) => {
      const bucket = p.percent === undefined ? -1 : Math.floor(p.percent / 10);
      if (bucket !== lastBucket || p.stage === 'done' || p.stage === 'error') {
        lastBucket = bucket;
        console.log(`[${p.stage}] ${p.percent ?? 0}% ${p.message || ''} ${p.bytesLabel || ''}`);
      }
    },
  });
  console.log('INSTALL_OK', JSON.stringify({ versionId: result.versionId, files: result.files, bytes: result.bytes, javaMajor: result.javaMajor }));
  const verify = await install.verify({ versionId, gameDir: root });
  console.log('VERIFY', JSON.stringify({ ok: verify.ok, issues: verify.issues.slice(0, 5), checked: verify.checked }));
  const required = versions.javaMajor(await versions.getDetails(versionId, { gameDir: root }));
  const runtime = await java.resolve({ requiredMajor: required, settings });
  console.log('JAVA_OK', JSON.stringify({ major: runtime.major, version: runtime.version, path: runtime.path, source: runtime.source }));
  db.close();
})().catch((error) => {
  console.error('TEST_FAILED', error.stack || error);
  process.exitCode = 1;
});
