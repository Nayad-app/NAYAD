// Only the identifier and preferences belong in web storage.
(() => {
  const key = 'NAYAD_REMEMBERED_LOGIN';
  const field = id => document.getElementById(id);
  const freshForm = field('authLogin')?.cloneNode(true);
  let tabCredential = null;
  let filledFromTab = false;
  function fillMatchingPassword() {
    const secret = field('loginPassword');
    const matches = tabCredential && field('rememberPassword').checked &&
      field('loginPhone').value.trim() === tabCredential.username;
    if (matches && !secret.value) {
      secret.value = tabCredential.password;
      filledFromTab = true;
    } else if (!matches && filledFromTab) {
      if (secret.value === tabCredential?.password) secret.value = '';
      filledFromTab = false;
    }
  }

  document.addEventListener('input', event => {
    if (event.target.id === 'loginPassword') filledFromTab = false;
    if (event.target.id === 'loginPhone' || event.target.id === 'rememberPassword') {
      fillMatchingPassword();
      if (event.target.id === 'rememberPassword' && !event.target.checked) tabCredential = null;
    }
  });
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
    fillMatchingPassword();
  }

  function success(username, password, rememberName, rememberPassword) {
    saved = { username: rememberName ? username : '', rememberPassword };
    try { localStorage.setItem(key, JSON.stringify(saved)); } catch (_) {}
    tabCredential = rememberPassword ? { username, password } : null;
    filledFromTab = false;
    // Remove the submitted form with its values intact for native password managers.
    // Start the next login with a clean, masked form.
    if (freshForm) {
      const next = freshForm.cloneNode(true);
      next.reset();
      field('authLogin').replaceWith(next);
    }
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
