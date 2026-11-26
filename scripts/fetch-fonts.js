const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const root = path.join(__dirname, '..', 'ui', 'fonts');
fs.mkdirSync(root, { recursive: true });
const cssUrl = 'https://fonts.googleapis.com/css2?family=Pixelify+Sans:wght@400;500;600;700&family=Inter:wght@400;500;600&family=JetBrains+Mono:wght@400;500&display=swap';

(async () => {
  const response = await fetch(cssUrl, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/156.0.0.0 Safari/537.36',
    },
  });
  if (!response.ok) throw new Error(`Google Fonts: HTTP ${response.status}`);
  let css = await response.text();
  const urls = [...new Set([...css.matchAll(/url\((https:\/\/[^)]+\.woff2)\)/g)].map((match) => match[1]))];
  for (const url of urls) {
    const name = `${crypto.createHash('sha1').update(url).digest('hex').slice(0, 12)}.woff2`;
    const font = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' } });
    if (!font.ok) throw new Error(`Font ${url}: HTTP ${font.status}`);
    fs.writeFileSync(path.join(root, name), Buffer.from(await font.arrayBuffer()));
    css = css.replaceAll(url, `./${name}`);
  }
  fs.writeFileSync(path.join(root, 'fonts.css'), css, 'utf8');
  console.log(`fonts: ${urls.length} files, ${fs.statSync(path.join(root, 'fonts.css')).size} bytes css`);
})().catch((error) => { console.error(error); process.exit(1); });
