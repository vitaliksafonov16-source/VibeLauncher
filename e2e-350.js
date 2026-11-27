(async () => {
  document.getElementById('onboardingSkip')?.click();
  await new Promise((r) => setTimeout(r, 900));
  document.querySelector('[data-nav="settings"]')?.click();
  await new Promise((r) => setTimeout(r, 300));
  document.querySelector('[data-settings="personalization"]')?.click();
  await new Promise((r) => setTimeout(r, 300));
  const ocean = document.querySelector('#themeGrid [data-theme="ocean"]');
  ocean?.click();
  await new Promise((r) => setTimeout(r, 400));
  const style = getComputedStyle(document.documentElement);
  return {
    version: document.getElementById('titlebarBuild')?.textContent,
    theme: document.body.dataset.theme,
    accent: style.getPropertyValue('--accent').trim(),
    muted: style.getPropertyValue('--accent-muted').trim(),
    cursor: getComputedStyle(document.body).cursor,
    cursorAsset: [...document.styleSheets].some((s) => { try { return [...s.cssRules].some((r) => String(r.cssText || '').includes('cursor.png')); } catch { return false; } }),
    themeCards: document.querySelectorAll('#themeGrid .theme-card').length,
    personalization: document.querySelector('[data-settings-panel="personalization"]')?.classList.contains('active'),
    playBg: getComputedStyle(document.querySelector('.nav-item.active') || document.body).backgroundColor,
  };
})()
