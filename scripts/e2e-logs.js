(async () => {
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  document.querySelector('[data-nav="console"]').click();
  await sleep(1500);
  return {
    title: document.getElementById('logTitle').textContent,
    length: document.getElementById('logContent').textContent.length,
    items: [...document.querySelectorAll('.log-item')].map((item) => item.innerText).slice(0, 6),
  };
})()
