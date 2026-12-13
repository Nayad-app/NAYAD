// Only the identifier and preferences belong in web storage.
(() => {
  const key = 'NAYAD_REMEMBERED_LOGIN';
  const field = id => document.getElementById(id);
  let restored = false;
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(key)) || {}; } catch (_) {}

  function restore() {
    if (restored) return;
    restored = true;
    const name = field('loginPhone');
    if (!name.value && typeof saved.username === 'string') name.value = saved.username;
    field('rememberMe').checked = Boolean(saved.username);
    field('rememberPassword').checked = saved.rememberPassword === true;
  }

  function success(username, password, rememberName, rememberPassword) {
    saved = { username: rememberName ? username : '', rememberPassword };
    try { localStorage.setItem(key, JSON.stringify(saved)); } catch (_) {}
    restored = false;
    // Browsers without PasswordCredential handle the standard login form themselves.
    if (rememberPassword && typeof window.PasswordCredential === 'function' && navigator.credentials?.store) {
      try {
        const credential = new PasswordCredential({ id: username, password });
        navigator.credentials.store(credential).catch(() => {});
      } catch (_) {}
    }
  }

  window.__nayadRememberLogin = { restore, success };
})();
