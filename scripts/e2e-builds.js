(async () => {
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  document.querySelector('[data-nav="builds"]').click();
  await sleep(700);
  return {
    cards: document.querySelectorAll('.build-card').length,
    body: document.querySelector('#view-builds').innerText,
  };
})()
