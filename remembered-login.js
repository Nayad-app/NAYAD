// Only the identifier and preferences belong in web storage.
(() => {
  const key = 'NAYAD_REMEMBERED_LOGIN';
  const field = id => document.getElementById(id);
  const freshForm = field('authLogin')?.cloneNode(true);
  let tabCredential = null;
  let restored = false;
  let lastName = field('loginPhone').value;
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(key)) || {}; } catch (_) {}

  function forgetPassword() {
    tabCredential = null;
    field('loginPassword').value = '';
    field('rememberPassword').checked = false;
    if (saved.rememberPassword) {
      saved.rememberPassword = false;
      try { localStorage.setItem(key, JSON.stringify(saved)); } catch (_) {}
    }
  }

  function handleEdit(event) {
    if (event.target.id === 'loginPhone' && event.target.value !== lastName) {
      lastName = event.target.value;
      forgetPassword();
    } else if (event.target.id === 'rememberPassword' && !event.target.checked) {
      forgetPassword();
    }
  }
  document.addEventListener('input', handleEdit);
  document.addEventListener('change', handleEdit);

  function restore() {
    if (restored) return;
    restored = true;
    const name = field('loginPhone');
    if (!name.value && typeof saved.username === 'string') name.value = saved.username;
    field('rememberMe').checked = Boolean(saved.username);
    field('rememberPassword').checked = saved.rememberPassword === true;
    lastName = name.value;
    if (saved.rememberPassword && tabCredential && name.value === tabCredential.username) {
      field('loginPassword').value = tabCredential.password;
    }
  }

  function success(username, password, rememberName, rememberPassword) {
    saved = { username: rememberName ? username : '', rememberPassword };
    try { localStorage.setItem(key, JSON.stringify(saved)); } catch (_) {}
    tabCredential = rememberPassword ? { username, password } : null;
    lastName = '';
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
