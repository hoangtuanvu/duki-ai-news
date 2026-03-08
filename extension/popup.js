/**
 * Duki News Extension — Popup Controller
 * Unseen article feed, mark-as-seen, badge count.
 */

(async () => {
  'use strict';

  const $    = (s) => document.querySelector(s);
  const $$   = (s) => document.querySelectorAll(s);
  const show = (el) => { if (el) el.hidden = false; };
  const hide = (el) => { if (el) el.hidden = true; };

  const loginScreen = $('#screen-login');
  const feedScreen  = $('#screen-feed');

  const loginForm  = $('#login-form');
  const loginEmail = $('#login-email');
  const loginPw    = $('#login-password');
  const loginErr   = $('#login-error');
  const loginBtn   = $('#login-btn');

  const feedList    = $('#feed-list');
  const feedLoading = $('#feed-loading');
  const feedEmpty   = $('#feed-empty');

  const unseenCount = $('#unseen-count');
  const userName    = $('#user-name');
  const userAvatar  = $('#user-avatar');

  const toast    = $('#toast');
  const toastMsg = $('#toast-msg');

  // ─── Init ──────────────────────────────────────────────

  const authed = await dukiApi.isAuthenticated();
  if (authed) {
    await showFeed();
  } else {
    showScreen(loginScreen);
  }

  // ─── Screen Management ────────────────────────────────

  function showScreen(screen) {
    [loginScreen, feedScreen].forEach(s => hide(s));
    show(screen);
  }

  async function showFeed() {
    showScreen(feedScreen);
    loadUserInfo();
    await loadArticles();
  }

  // ─── Login ─────────────────────────────────────────────

  loginForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    hide(loginErr);
    setLoading(loginBtn, true);

    try {
      await dukiApi.login(loginEmail.value.trim(), loginPw.value);
      await showFeed();
    } catch (err) {
      loginErr.textContent = err.message || 'Login failed';
      show(loginErr);
    } finally {
      setLoading(loginBtn, false);
    }
  });

  // ─── Load Articles ────────────────────────────────────

  async function loadArticles() {
    show(feedLoading);
    hide(feedEmpty);
    feedList.innerHTML = '';

    try {
      const data = await dukiApi.getUnseenArticles(15, 0);
      const articles = Array.isArray(data) ? data : data?.items || [];

      hide(feedLoading);

      if (articles.length === 0) {
        show(feedEmpty);
        updateUnseenBadge(0);
        return;
      }

      updateUnseenBadge(articles.length);

      for (const article of articles) {
        feedList.appendChild(renderArticle(article));
      }
    } catch (err) {
      hide(feedLoading);
      showToast(err.message || 'Failed to load feed');
    }
  }

  function renderArticle(article) {
    const item = document.createElement('div');
    item.className = 'feed-item';
    item.dataset.id = article.id;

    const sourceName = article.source?.name || article.source_name || '';
    const timeAgo = formatTimeAgo(article.published_at || article.created_at);
    const title = article.title || 'Untitled';
    const summary = (article.extractive_summary || '').slice(0, 120);
    const trustScore = article.source?.health_score ?? article.trust_score;

    let trustBadge = '';
    if (trustScore != null) {
      const pct = Math.round(trustScore * 100);
      const cls = pct >= 80 ? 'trust-high' : pct >= 50 ? 'trust-med' : 'trust-low';
      trustBadge = `<span class="trust-badge ${cls}">${pct}%</span>`;
    }

    item.innerHTML = `
      <div class="feed-item-header">
        <span class="feed-item-source">${escapeHtml(sourceName)}</span>
        ${trustBadge}
        <span class="feed-item-time">${timeAgo}</span>
      </div>
      <div class="feed-item-title">${escapeHtml(title)}</div>
      ${summary ? `<div class="feed-item-summary">${escapeHtml(summary)}…</div>` : ''}
      <div class="feed-item-actions">
        <button class="btn btn-sm btn-mark" title="Mark as read">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="20 6 9 17 4 12"/></svg>
          Mark read
        </button>
        ${article.url ? `<a class="btn btn-sm btn-link-out" href="${escapeHtml(article.url)}" target="_blank" rel="noopener noreferrer">Open →</a>` : ''}
      </div>
    `;

    // Mark as read handler
    item.querySelector('.btn-mark')?.addEventListener('click', async (e) => {
      e.stopPropagation();
      const btn = e.currentTarget;
      btn.disabled = true;
      btn.textContent = '…';
      try {
        await dukiApi.markArticleSeen(article.id);
        item.classList.add('feed-item-read');
        setTimeout(() => {
          item.style.height = item.offsetHeight + 'px';
          requestAnimationFrame(() => {
            item.style.height = '0';
            item.style.opacity = '0';
            item.style.margin = '0';
            item.style.padding = '0';
            item.style.overflow = 'hidden';
          });
          setTimeout(() => item.remove(), 300);
        }, 200);

        // Update badge
        const remaining = feedList.querySelectorAll('.feed-item:not(.feed-item-read)').length - 1;
        updateUnseenBadge(Math.max(0, remaining));
        if (remaining <= 0) show(feedEmpty);
      } catch (err) {
        btn.disabled = false;
        btn.textContent = 'Mark read';
        showToast(err.message || 'Failed to mark as read');
      }
    });

    return item;
  }

  function updateUnseenBadge(count) {
    if (count > 0) {
      unseenCount.textContent = count > 99 ? '99+' : count;
      show(unseenCount);
    } else {
      hide(unseenCount);
    }
    dukiApi.updateBadge(count);
  }

  // ─── User Info ─────────────────────────────────────────

  async function loadUserInfo() {
    const { user } = await dukiApi.getTokens();
    if (user) {
      userName.textContent = user.name || user.email?.split('@')[0] || 'User';
      userAvatar.textContent = (user.name || user.email || 'U')[0].toUpperCase();
    }
  }

  // ─── Event Listeners ──────────────────────────────────

  $('#refresh-btn')?.addEventListener('click', loadArticles);
  $('#open-settings')?.addEventListener('click', () => chrome.runtime.openOptionsPage());
  $('#open-settings-login')?.addEventListener('click', () => chrome.runtime.openOptionsPage());

  $('#logout-btn')?.addEventListener('click', async () => {
    await dukiApi.logout();
    showScreen(loginScreen);
  });

  $('#open-web')?.addEventListener('click', async () => {
    const apiUrl = await dukiApi.getApiUrl();
    const webUrl = apiUrl.replace('api.', '').replace('/api', '') || 'https://dukinews.com';
    chrome.tabs.create({ url: webUrl });
  });

  // Keyboard: Escape to close
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') window.close();
  });

  // ─── Helpers ───────────────────────────────────────────

  function setLoading(btn, loading) {
    if (!btn) return;
    const text = btn.querySelector('.btn-text');
    const spin = btn.querySelector('.btn-loading');
    if (loading) {
      btn.disabled = true;
      if (text) text.hidden = true;
      if (spin) spin.hidden = false;
    } else {
      btn.disabled = false;
      if (text) text.hidden = false;
      if (spin) spin.hidden = true;
    }
  }

  function showToast(message) {
    toastMsg.textContent = message;
    show(toast);
    setTimeout(() => hide(toast), 3000);
  }

  function escapeHtml(s) {
    const d = document.createElement('span');
    d.textContent = s;
    return d.innerHTML;
  }

  function formatTimeAgo(dateStr) {
    if (!dateStr) return '';
    const now = Date.now();
    const past = new Date(dateStr).getTime();
    const diff = Math.max(0, now - past);
    const mins = Math.floor(diff / 60000);
    if (mins < 1) return 'now';
    if (mins < 60) return `${mins}m`;
    const hours = Math.floor(mins / 60);
    if (hours < 24) return `${hours}h`;
    const days = Math.floor(hours / 24);
    if (days < 7) return `${days}d`;
    return `${Math.floor(days / 7)}w`;
  }
})();
