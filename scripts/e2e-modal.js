(async () => {
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  document.querySelector('[data-nav="home"]').click();
  await sleep(400);
  document.getElementById('homeManageBtn').click();
  await sleep(500);
  return {
    visible: !document.getElementById('versionModal').classList.contains('hidden'),
    id: document.getElementById('modalId').textContent,
    status: document.getElementById('modalStatus').textContent,
    actions: [...document.querySelectorAll('#versionModal .modal-actions .btn')].map((btn) => `${btn.textContent}:${btn.disabled}`),
  };
})()
