(async () => {
  document.getElementById('onboardingSkip')?.click();
  document.getElementById('authOverlay')?.classList.add('hidden');
  document.querySelector('#authOverlay')?.classList.add('hidden');
  await new Promise((r) => setTimeout(r, 800));
  document.querySelector('[data-nav="settings"]')?.click();
  await new Promise((r) => setTimeout(r, 250));
  document.querySelector('[data-settings="personalization"]')?.click();
  await new Promise((r) => setTimeout(r, 250));
  document.querySelector('#themeGrid [data-theme="ocean"]')?.click();
  await new Promise((r) => setTimeout(r, 400));
  const root = getComputedStyle(document.documentElement);
  return {
    version: document.getElementById('titlebarBuild')?.textContent,
    theme: document.body.dataset.theme,
    accent: root.getPropertyValue('--accent').trim(),
    muted: root.getPropertyValue('--accent-muted').trim(),
    cursor: getComputedStyle(document.body).cursor,
    themeCards: document.querySelectorAll('#themeGrid .theme-card').length,
    navBg: getComputedStyle(document.querySelector('.nav-item.active') || document.body).backgroundColor,
    playerBg: getComputedStyle(document.querySelector('.player-play') || document.body).backgroundColor,
    authHidden: document.getElementById('authOverlay')?.classList.contains('hidden'),
  };
})()
