(async () => {
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  if (!document.querySelector('#authOverlay').classList.contains('hidden')) {
    document.querySelector('#authLoginTab').click();
    document.querySelector('#authUsername').value = 'AlphaTester';
    document.querySelector('#authPassword').value = 'testpass123';
    document.querySelector('#authForm').requestSubmit();
    await sleep(1800);
  }
  document.querySelector('.tab[data-tab="play"]').click();
  const search = document.querySelector('#versionSearch');
  search.value = 'a1.2.6';
  search.dispatchEvent(new Event('input', { bubbles: true }));
  await sleep(500);
  document.querySelector('.version-row[data-id="a1.2.6"]')?.click();
  await sleep(3500);
  const before = {
    status: document.querySelector('#factStatus').textContent,
    installText: document.querySelector('#installBtn').textContent,
    disabled: document.querySelector('#installBtn').disabled,
  };
  const startedAt = Date.now();
  document.querySelector('#installBtn').click();
  await sleep(1000);
  const during = document.querySelector('#progressLabel').textContent;
  for (let i = 0; i < 90; i++) {
    await sleep(1000);
    const label = document.querySelector('#progressLabel').textContent;
    if (/завершена/i.test(label) || document.querySelector('#factStatus').textContent === 'Установлена') break;
    if (document.querySelector('#installBtn').disabled === false && i > 5) break;
  }
  return {
    before,
    during,
    elapsed: Math.round((Date.now() - startedAt) / 1000),
    afterStatus: document.querySelector('#factStatus').textContent,
    progress: document.querySelector('#progressLabel').textContent,
    percent: document.querySelector('#progressPercent').textContent,
    launchDisabled: document.querySelector('#launchBtn').disabled,
    toast: document.querySelector('#toast').textContent,
  };
})()
