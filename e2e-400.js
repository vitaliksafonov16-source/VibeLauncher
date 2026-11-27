(async () => {
  document.getElementById('onboardingSkip')?.click();
  document.getElementById('authOverlay')?.classList.add('hidden');
  document.querySelector('#authOverlay')?.classList.add('hidden');
  await new Promise((r) => setTimeout(r, 800));
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true }));
  await new Promise((r) => setTimeout(r, 300));
  const paletteVisible = !document.getElementById('commandPalette')?.classList.contains('hidden');
  const items = [...document.querySelectorAll('#commandList .command-item')];
  const glassUltra = items.find((item) => item.firstChild?.textContent === 'Стекло: ультра');
  glassUltra?.click();
  await new Promise((r) => setTimeout(r, 500));
  document.querySelector('[data-nav="builds"]')?.click();
  await new Promise((r) => setTimeout(r, 500));
  return {
    version: document.getElementById('titlebarBuild')?.textContent,
    paletteVisible,
    glassMode: document.body.dataset.glass,
    glassClass: document.body.classList.contains('glass'),
    packsHead: Boolean(document.querySelector('.packs-head')),
    theme: document.body.dataset.theme,
    cursor: getComputedStyle(document.body).cursor.startsWith('url('),
  };
})()
