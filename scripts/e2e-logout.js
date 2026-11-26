(async () => {
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const before = document.querySelector('#accountName').textContent;
  document.querySelector('#logoutBtn').click();
  await sleep(1200);
  return {
    before,
    overlayOpen: !document.querySelector('#authOverlay').classList.contains('hidden'),
    accountHidden: document.querySelector('#accountChip').classList.contains('hidden'),
    status: document.querySelector('#statusText').textContent,
    authTab: document.querySelector('.auth-tab.active')?.textContent,
  };
})()
