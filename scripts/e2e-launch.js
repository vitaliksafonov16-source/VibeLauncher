(async () => {
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const save = await window.vibe.settings.save({ gameDir: 'C:/Users/USERR/OneDrive/Документы/deepseek-harness/default-workspace/VibeLauncher/.testdata' });
  if (!save.ok) return { stage: 'settings', error: save.error };

  document.querySelector('.tab[data-tab="play"]').click();
  const search = document.querySelector('#versionSearch');
  search.value = '1.20.4';
  search.dispatchEvent(new Event('input', { bubbles: true }));
  await sleep(400);
  document.querySelector('.version-row[data-id="1.20.4"]')?.click();
  await sleep(4000);

  const before = {
    status: document.querySelector('#factStatus').textContent,
    launchDisabled: document.querySelector('#launchBtn').disabled,
    installText: document.querySelector('#installBtn').textContent,
    account: document.querySelector('#accountName').textContent,
  };
  document.querySelector('#launchBtn').click();
  await sleep(12000);
  const state = await window.vibe.launch.state();
  return {
    before,
    launchInfo: document.querySelector('#launchInfo').textContent,
    progress: document.querySelector('#progressLabel').textContent,
    launchState: state,
    logs: document.querySelector('#logContent').textContent.slice(0, 1500),
  };
})()
