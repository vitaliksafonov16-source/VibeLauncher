const fs = require('node:fs');
const path = require('node:path');
const { APP_BUILD } = require('../src/shared/constants');

const out = path.join(__dirname, '..', '.cache');
fs.mkdirSync(out, { recursive: true });

async function get(url) {
  const response = await fetch(url, { headers: { 'User-Agent': `VibeLauncher/${APP_BUILD}` } });
  if (!response.ok) throw new Error(`${response.status} ${url}`);
  return response.json();
}

(async () => {
  const manifest = await get('https://piston-meta.mojang.com/mc/game/version_manifest_v2.json');
  fs.writeFileSync(path.join(out, 'manifest.json'), JSON.stringify(manifest, null, 2));
  console.log('latest', manifest.latest);
  console.log('count', manifest.versions.length);
  const types = {};
  for (const v of manifest.versions) types[v.type] = (types[v.type] || 0) + 1;
  console.log('types', types);
  const picks = [
    manifest.versions[0],
    manifest.versions.find((v) => v.id === '1.20.4'),
    manifest.versions.find((v) => v.id === '1.12.2'),
    manifest.versions.find((v) => v.id === '1.7.10'),
    manifest.versions.find((v) => v.id === 'b1.7.3'),
    manifest.versions.find((v) => v.id === 'a1.2.6'),
    manifest.versions.find((v) => v.id === 'rd-132211'),
  ];
  for (const pick of picks) {
    if (!pick) continue;
    const data = await get(pick.url);
    fs.writeFileSync(path.join(out, `${pick.id}.json`), JSON.stringify(data, null, 2));
    console.log(pick.id, {
      type: data.type,
      mainClass: data.mainClass,
      assets: data.assets,
      assetIndex: data.assetIndex && data.assetIndex.id,
      javaVersion: data.javaVersion,
      minecraftArguments: data.minecraftArguments,
      argumentKeys: data.arguments && Object.keys(data.arguments),
      libraries: data.libraries.length,
      downloads: Object.keys(data.downloads || {}),
      complianceLevel: data.complianceLevel,
    });
  }
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
