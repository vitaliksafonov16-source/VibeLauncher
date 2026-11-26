const fs = require('node:fs');
const path = require('node:path');
const out = path.join(__dirname, '..', '.cache');
async function get(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${r.status} ${url}`);
  return r.json();
}
(async () => {
  for (const id of ['pre-1.6', '1.7.10', '1.12', '12', '36']) {
    const v = fs.existsSync(path.join(out, `${id}.json`)) ? null : null;
    // find index URL from cached version JSONs by assetIndex id
    let url;
    for (const f of fs.readdirSync(out)) {
      if (!f.endsWith('.json') || f === 'manifest.json') continue;
      try {
        const j = JSON.parse(fs.readFileSync(path.join(out, f), 'utf8'));
        if (j.assetIndex && j.assetIndex.id === id) { url = j.assetIndex.url; break; }
      } catch {}
    }
    if (!url) { console.log('no url for', id); continue; }
    const data = await get(url);
    fs.writeFileSync(path.join(out, `assets-${id}.json`), JSON.stringify(data, null, 2));
    console.log(id, { virtual: data.virtual, map_to_resources: data.map_to_resources, objects: Object.keys(data.objects).length });
  }
})();
