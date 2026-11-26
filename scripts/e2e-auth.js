(async () => {
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const logout = document.getElementById('logoutBtn');
  if (!logout.disabled) { logout.click(); await sleep(1000); }
  return {
    authVisible: !document.getElementById('authOverlay').classList.contains('hidden'),
    heading: document.getElementById('authHeading').textContent,
    submit: document.getElementById('authSubmit').textContent,
    body: document.getElementById('authOverlay').innerText,
  };
})()
