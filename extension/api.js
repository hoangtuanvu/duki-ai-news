/**
 * Duki News Extension — API Service
 * Auth, article seen tracking, unseen feed, badge counter.
 */

const DEFAULT_API_URL = 'https://api.dukinews.com';

// ─── Config ──────────────────────────────────────────────

async function getApiUrl() {
  const { apiUrl } = await chrome.storage.sync.get({ apiUrl: DEFAULT_API_URL });
  return apiUrl.replace(/\/+$/, '');
}

// ─── Token Management ────────────────────────────────────

async function getTokens() {
  return chrome.storage.local.get(['accessToken', 'refreshToken', 'user']);
}

async function saveTokens(accessToken, refreshToken, user) {
  await chrome.storage.local.set({ accessToken, refreshToken, user });
}

async function clearTokens() {
  await chrome.storage.local.remove(['accessToken', 'refreshToken', 'user']);
}

async function isAuthenticated() {
  const { accessToken } = await getTokens();
  return !!accessToken;
}

// ─── API Request (auto-refresh on 401) ───────────────────

async function apiRequest(path, options = {}) {
  const baseUrl = await getApiUrl();
  const { accessToken } = await getTokens();

  const headers = { 'Content-Type': 'application/json', ...options.headers };
  if (accessToken) headers['Authorization'] = `Bearer ${accessToken}`;

  let response = await fetch(`${baseUrl}${path}`, { ...options, headers });

  if (response.status === 401 && accessToken) {
    const refreshed = await refreshAccessToken();
    if (refreshed) {
      const { accessToken: t } = await getTokens();
      headers['Authorization'] = `Bearer ${t}`;
      response = await fetch(`${baseUrl}${path}`, { ...options, headers });
    }
  }

  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new Error(body.detail || `API error: ${response.status}`);
  }
  return response.json();
}

async function refreshAccessToken() {
  try {
    const baseUrl = await getApiUrl();
    const { refreshToken } = await getTokens();
    if (!refreshToken) return false;

    const res = await fetch(`${baseUrl}/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refresh_token: refreshToken }),
    });
    if (!res.ok) { await clearTokens(); return false; }

    const data = await res.json();
    const prev = await getTokens();
    await saveTokens(data.access_token, data.refresh_token || prev.refreshToken, prev.user);
    return true;
  } catch { await clearTokens(); return false; }
}

// ─── Auth ────────────────────────────────────────────────

async function login(email, password) {
  const baseUrl = await getApiUrl();
  const res = await fetch(`${baseUrl}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || 'Login failed');
  }
  const data = await res.json();
  await saveTokens(data.access_token, data.refresh_token, data.user);
  return data.user;
}

async function logout() {
  await clearTokens();
  await updateBadge(0);
}

// ─── Articles API ────────────────────────────────────────

async function getUnseenArticles(limit = 10, offset = 0) {
  return apiRequest(`/articles/unseen?limit=${limit}&offset=${offset}`);
}

async function markArticleSeen(articleId) {
  return apiRequest(`/articles/${articleId}/mark-seen`, { method: 'POST' });
}

async function getArticle(articleId) {
  return apiRequest(`/articles/${articleId}`);
}

async function getArticleSummary(articleId) {
  return apiRequest(`/articles/${articleId}/summary`);
}

// ─── Unseen Count ────────────────────────────────────────

async function fetchUnseenCount() {
  try {
    const data = await getUnseenArticles(1, 0);
    const items = Array.isArray(data) ? data : data?.items || [];
    // The API doesn't return total directly, so we approximate
    // by checking if there are any unseen articles
    const total = data?.total ?? items.length;
    await chrome.storage.local.set({ unseenCount: total });
    await updateBadge(total);
    return total;
  } catch {
    return 0;
  }
}

// ─── Badge ───────────────────────────────────────────────

async function updateBadge(count) {
  try {
    await chrome.action.setBadgeText({ text: count > 0 ? String(count) : '' });
    await chrome.action.setBadgeBackgroundColor({ color: '#4F46E5' });
  } catch { /* popup context — ignore */ }
}

// ─── Export ──────────────────────────────────────────────

if (typeof globalThis !== 'undefined') {
  globalThis.dukiApi = {
    getApiUrl, getTokens, saveTokens, clearTokens, isAuthenticated,
    apiRequest, login, logout,
    getUnseenArticles, markArticleSeen, getArticle, getArticleSummary,
    fetchUnseenCount, updateBadge,
  };
}
