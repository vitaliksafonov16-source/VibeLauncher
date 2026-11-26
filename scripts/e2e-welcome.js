(async () => {
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const logout = document.getElementById('logoutBtn');
  if (!logout.disabled) {
    logout.click();
    await sleep(800);
  }
  document.getElementById('authLoginTab').click();
  document.getElementById('authUsername').value = 'PixelTester';
  document.getElementById('authPassword').value = 'testpass123';
  document.getElementById('authForm').requestSubmit();
  await sleep(500);
  return {
    welcomeVisible: !document.getElementById('welcomeOverlay').classList.contains('hidden'),
    authVisible: !document.getElementById('authOverlay').classList.contains('hidden'),
    account: document.getElementById('accountName').textContent,
    chars: document.querySelectorAll('#welcomePixel .pixel-char').length,
    greeting: document.getElementById('welcomePixel').innerText,
  };
})()
