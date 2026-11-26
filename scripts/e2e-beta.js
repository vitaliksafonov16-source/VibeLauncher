(async () => {
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const providers = [...document.querySelectorAll('.auth-provider')].map((button) => button.textContent.trim());
  const recent = [...document.querySelectorAll('.auth-recent-item')].map((button) => button.innerText);
  document.querySelector('[data-nav="skins"]').click();
  await sleep(350);
  const skinState = {
    selectedView: document.querySelector('.view.active')?.dataset.view,
    emptyState: !document.getElementById('skinEmpty').classList.contains('hidden'),
    skinCount: document.querySelectorAll('.skin-card').length,
    userContent: document.getElementById('skinEmpty').innerText,
  };
  return {
    authVisible: !document.getElementById('authOverlay').classList.contains('hidden'),
    providers,
    recent,
    versionLabel: document.getElementById('titlebarBuild').textContent,
    skinState,
  };
})()
