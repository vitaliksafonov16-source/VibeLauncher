(async () => {
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const username = 'AlphaTester';
  const password = 'testpass123';

  document.querySelector('#authRegisterTab').click();
  document.querySelector('#authUsername').value = username;
  document.querySelector('#authPassword').value = password;
  document.querySelector('#authConfirm').value = password;
  document.querySelector('#authForm').requestSubmit();
  await sleep(2500);

  if (!document.querySelector('#authOverlay').classList.contains('hidden')) {
    const error = document.querySelector('#authError').textContent;
    if (/занят/i.test(error)) {
      document.querySelector('#authLoginTab').click();
      document.querySelector('#authUsername').value = username;
      document.querySelector('#authPassword').value = password;
      document.querySelector('#authForm').requestSubmit();
      await sleep(2500);
    }
  }

  const search = document.querySelector('#versionSearch');
  search.value = '1.20.4';
  search.dispatchEvent(new Event('input', { bubbles: true }));
  await sleep(400);
  const row = document.querySelector('.version-row[data-id="1.20.4"]');
  if (row) row.click();
  await sleep(3500);

  return {
    overlayOpen: !document.querySelector('#authOverlay').classList.contains('hidden'),
    authError: document.querySelector('#authError').textContent,
    account: document.querySelector('#accountName').textContent,
    selectedId: document.querySelector('#detailId').textContent,
    detailType: document.querySelector('#detailType').textContent,
    status: document.querySelector('#factStatus').textContent,
    java: document.querySelector('#factJava').textContent,
    progress: document.querySelector('#progressLabel').textContent,
    body: document.body.innerText.slice(0, 5000),
  };
})()
