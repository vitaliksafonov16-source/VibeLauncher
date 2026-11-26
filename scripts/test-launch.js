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
const { LaunchManager } = require('../src/main/LaunchManager');

(async () => {
  const root = path.join(__dirname, '..', '.testdata');
  const paths = new AppPaths(root, root);
  const logger = new Logger(paths.logFile());
  const db = new Database(paths.databaseFile, logger);
  const http = new HttpClient({ logger });
  const settings = new SettingsManager({ db, paths, logger }).load();
  const versions = new VersionManager({ paths, logger, http });
  const download = new DownloadManager({ logger, http });
  const java = new JavaManager({ paths, logger, http });
  const install = new InstallManager({ paths, versionManager: versions, downloadManager: download, http, db, logger });
  const launch = new LaunchManager({ paths, versionManager: versions, installManager: install, javaManager: java, logger });
  const versionId = process.argv[2] || 'b1.7.3';

  let logFile = '';
  const result = await launch.launch({
    versionId,
    gameDir: root,
    settings: { ...settings, memoryMb: 2048 },
    account: { username: 'AlphaTester', id: 1 },
    onProgress: (p) => console.log('PROGRESS', JSON.stringify(p)),
    onLog: (data) => {
      logFile = data.logFile;
      const text = String(data.text).trim();
      if (text) console.log('GAME', text.slice(0, 500));
    },
    onExit: (data) => console.log('EXIT', JSON.stringify(data)),
  });
  console.log('LAUNCH_STARTED', JSON.stringify(result));
  const waitMs = Number(process.argv[3] || 18000);
  await new Promise((resolve) => setTimeout(resolve, waitMs));
  if (launch.isRunning()) {
    console.log('STILL_RUNNING_AFTER', waitMs);
    await launch.stop();
    await new Promise((resolve) => setTimeout(resolve, 2000));
  }
  const logPath = logFile || paths.gameLogFile(versionId);
  console.log('LOG_FILE', logPath);
  console.log('LOG_TAIL\n' + fs.readFileSync(logPath, 'utf8').slice(-12000));
  db.close();
})().catch((error) => {
  console.error('LAUNCH_TEST_FAILED', error.stack || error);
  process.exitCode = 1;
});
