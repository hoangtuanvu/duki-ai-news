/**
 * Duki News Extension — Options / Settings Controller
 */

(async () => {
  'use strict';

  const $ = (s) => document.querySelector(s);
  const show = (el) => { if (el) el.hidden = false; };
  const hide = (el) => { if (el) el.hidden = true; };

  // ─── Load saved settings ──────────────────────────────

  const { apiUrl } = await chrome.storage.sync.get({
    apiUrl: 'https://api.dukinews.com',
  });

  const apiUrlInput = $('#api-url');
  if (apiUrlInput) apiUrlInput.value = apiUrl;

  // ─── Save on change ────────────────────────────────────

  apiUrlInput?.addEventListener('change', () => {
    const val = apiUrlInput.value.trim().replace(/\/+$/, '') || 'https://api.dukinews.com';
    apiUrlInput.value = val;
    chrome.storage.sync.set({ apiUrl: val });
  });

  // ─── Test connection ───────────────────────────────────

  const statusEl = $('#connection-status');

  $('#test-connection')?.addEventListener('click', async () => {
    const btn = $('#test-connection');
    btn.disabled = true;
    btn.textContent = 'Testing…';
    hide(statusEl);

    try {
      const base = apiUrlInput.value.trim().replace(/\/+$/, '');
      const res = await fetch(`${base}/health`, { method: 'GET' });
      if (res.ok) {
        statusEl.className = 'status success';
        statusEl.textContent = '✓ Connected successfully';
      } else {
        statusEl.className = 'status error';
        statusEl.textContent = `✗ Server returned ${res.status}`;
      }
    } catch (err) {
      statusEl.className = 'status error';
      statusEl.textContent = `✗ Cannot connect: ${err.message}`;
    } finally {
      show(statusEl);
      btn.disabled = false;
      btn.textContent = 'Test';
    }
  });

  // ─── Chrome shortcuts link ─────────────────────────────

  $('#chrome-shortcuts-link')?.addEventListener('click', (e) => {
    e.preventDefault();
    try {
      chrome.tabs.create({ url: 'chrome://extensions/shortcuts' });
    } catch {
      alert('Go to chrome://extensions/shortcuts in your address bar to change keyboard shortcuts.');
    }
  });

  // ─── Account ───────────────────────────────────────────

  const authed = await dukiApi.isAuthenticated();
  const accountSection = $('#account-section');

  if (authed) {
    show(accountSection);
    const { user } = await dukiApi.getTokens();
    if (user) {
      $('#opts-name').textContent = user.name || user.email?.split('@')[0] || 'User';
      $('#opts-email').textContent = user.email || '';
      $('#opts-avatar').textContent = (user.name || user.email || 'U')[0].toUpperCase();
    }
  }

  $('#opts-logout')?.addEventListener('click', async () => {
    await dukiApi.logout();
    hide(accountSection);
  });
})();
