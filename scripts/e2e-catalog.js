(async () => {
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  document.querySelector('[data-nav="catalog"]').click();
  await sleep(1800);
  return {
    count: document.getElementById('versionCount').textContent,
    rows: document.querySelectorAll('.version-row').length,
    selected: document.getElementById('previewId').textContent,
    body: document.querySelector('#view-catalog').innerText.slice(0, 2400),
  };
})()
