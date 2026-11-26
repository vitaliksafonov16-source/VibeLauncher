(async () => {
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  document.querySelector('[data-nav="settings"]').click();
  await sleep(900);
  return {
    gameDir: document.getElementById('gameDir').value,
    memory: document.getElementById('memoryMb').value,
    javaMode: document.getElementById('javaMode').value,
    dataRoot: document.getElementById('dataRoot').textContent,
    body: document.querySelector('#view-settings').innerText.slice(0, 2600),
  };
})()
