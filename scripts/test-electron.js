console.log(JSON.stringify(process.versions, null, 2));
try {
  const s = require('node:sqlite');
  const db = new s.DatabaseSync(':memory:');
  db.exec('CREATE TABLE t(a TEXT)');
  db.prepare('INSERT INTO t VALUES (?)').run('sqlite-ok');
  console.log('SQLITE_RESULT', db.prepare('SELECT a FROM t').get().a);
} catch (error) {
  console.error('SQLITE_ERROR', error);
  process.exitCode = 2;
}
