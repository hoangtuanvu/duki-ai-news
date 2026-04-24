const API_BASE = import.meta.env.VITE_API_URL || ''

let accessToken: string | null = localStorage.getItem('accessToken')
let refreshToken: string | null = localStorage.getItem('refreshToken')

// Callback invoked when the session is fully signed out (e.g. token expired).
// Register with setOnLogout() so the auth store / router can react.
let _onLogout: (() => void) | null = null
export function setOnLogout(cb: () => void) {
  _onLogout = cb
}

export function setTokens(access: string, refresh: string) {
  accessToken = access
  refreshToken = refresh
  localStorage.setItem('accessToken', access)
  localStorage.setItem('refreshToken', refresh)
}

export function clearTokens() {
  accessToken = null
  refreshToken = null
  localStorage.removeItem('accessToken')
  localStorage.removeItem('refreshToken')
  localStorage.removeItem('user')
  _onLogout?.()
}

// ── Client-side summary cache ─────────────────────────────────────────────
// Keyed by `${articleId}:${angle}:${language}`.
// Shared across Feed analyze panel, ArticleModal, and ArticlePage so that a
// summary generated in any view is instantly available in the others.
const _summaryCache = new Map<string, string>()

export function getSummaryCache(articleId: string, angle: string, language: string): string | null {
  return _summaryCache.get(`${articleId}:${angle}:${language}`) ?? null
}

export function setSummaryCache(articleId: string, angle: string, language: string, text: string) {
  if (text) _summaryCache.set(`${articleId}:${angle}:${language}`, text)
}

export function getStoredUser() {
  const raw = localStorage.getItem('user')
  return raw ? JSON.parse(raw) : null
}

export function setStoredUser(user: { id: string; email: string; name?: string }) {
  localStorage.setItem('user', JSON.stringify(user))
}

// Single shared promise to prevent concurrent token refresh races.
// Multiple concurrent 401 responses all await the same refresh instead of
// each triggering an independent (and conflicting) refresh request.
let _refreshPromise: Promise<boolean> | null = null

async function refreshAccessToken(): Promise<boolean> {
  if (!refreshToken) return false
  try {
    // Send the token in the POST body — NOT as a URL query parameter.
    // Tokens in URLs appear in server access logs, browser history, and proxy
    // cache headers, creating unnecessary exposure vectors.
    const res = await fetch(`${API_BASE}/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refresh_token: refreshToken }),
    })
    if (!res.ok) { clearTokens(); return false }
    const data = await res.json()
    accessToken = data.access_token
    localStorage.setItem('accessToken', data.access_token)
    return true
  } catch { clearTokens(); return false }
}

export async function api(path: string, options: RequestInit = {}): Promise<any> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string> || {}),
  }
  if (accessToken) headers['Authorization'] = `Bearer ${accessToken}`

  let res = await fetch(`${API_BASE}${path}`, { ...options, headers })

  if (res.status === 401 && accessToken) {
    // Deduplicate concurrent refresh: reuse any in-flight refresh promise
    if (!_refreshPromise) {
      _refreshPromise = refreshAccessToken().finally(() => { _refreshPromise = null })
    }
    const ok = await _refreshPromise
    if (ok) {
      headers['Authorization'] = `Bearer ${accessToken}`
      res = await fetch(`${API_BASE}${path}`, { ...options, headers })
    }
  }

  if (!res.ok) {
    const body = await res.json().catch(() => ({}))
    const detail = body.detail
    const message = typeof detail === 'string' ? detail : (detail?.message ?? `API error: ${res.status}`)
    const err: any = new Error(message)
    err.status = res.status
    if (res.status === 429 && typeof detail === 'object') {
      err.code = 'INSUFFICIENT_CREDITS'
      err.credits_balance = detail?.credits_balance ?? 0
      err.resets_at = detail?.resets_at ?? null
    }
    throw err
  }
  return res.json()
}

// Auth
export async function login(email: string, password: string) {
  const data = await api('/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email, password }),
  })
  setTokens(data.access_token, data.refresh_token)
  setStoredUser(data.user)
  return data.user
}

export async function register(email: string, password: string, name?: string) {
  const data = await api('/auth/register', {
    method: 'POST',
    body: JSON.stringify({ email, password, name }),
  })
  // If email verification is required, don't store tokens
  if (data.email_verification_required) {
    return { email_verification_required: true, message: data.message }
  }
  setTokens(data.access_token, data.refresh_token)
  setStoredUser(data.user)
  return data.user
}

export function logout() {
  clearTokens()
  localStorage.removeItem('user')
}

// Articles
export async function getUnseenArticles(
  limit = 20, offset = 0, trustMin = 0,
  sortBy = 'date', sortOrder = 'desc', sourceId?: string, topic?: string,
) {
  let url = `/api/v1/articles/unseen?limit=${limit}&offset=${offset}&trust_min=${trustMin}&sort_by=${sortBy}&sort_order=${sortOrder}`
  if (sourceId) url += `&source_id=${encodeURIComponent(sourceId)}`
  if (topic) url += `&topic=${encodeURIComponent(topic)}`
  return api(url)
}

export async function getUnseenTopicCounts() {
  return api('/api/v1/articles/unseen-topic-counts')
}

export async function getUnseenCount(): Promise<number> {
  const data = await api('/api/v1/articles/unseen-count')
  return data.unseen_count as number
}

export async function getArticle(id: string) {
  return api(`/api/v1/articles/${encodeURIComponent(id)}`)
}

export async function markSeen(articleId: string, method = 'web') {
  return api(`/api/v1/articles/${encodeURIComponent(articleId)}/mark-seen`, {
    method: 'POST',
    body: JSON.stringify({ method, device: 'web' }),
  })
}

export async function bulkMarkSeen(articleIds: string[]) {
  return api('/api/v1/articles/bulk-seen', {
    method: 'POST',
    body: JSON.stringify(articleIds),
  })
}

export async function toggleBookmark(articleId: string) {
  return api(`/api/v1/articles/${encodeURIComponent(articleId)}/bookmark`, { method: 'POST' })
}

export async function getBookmarks(limit = 20, offset = 0) {
  return api(`/api/v1/articles/bookmarks/list?limit=${limit}&offset=${offset}`)
}

export async function searchArticles(query: string, limit = 20) {
  return api(`/api/v1/articles/search/query?q=${encodeURIComponent(query)}&limit=${limit}`)
}

export async function getArticleSummary(articleId: string, angle = 'summary', language = 'en') {
  return api(`/api/v1/articles/${encodeURIComponent(articleId)}/summary?angle=${angle}&language=${language}`)
}

export async function getArticleAnchors(articleId: string) {
  return api(`/api/v1/articles/${encodeURIComponent(articleId)}/anchors`)
}

export async function askAboutArticle(articleId: string, question: string, language = 'en') {
  return api(`/api/v1/articles/${encodeURIComponent(articleId)}/ask`, {
    method: 'POST',
    body: JSON.stringify({ question, language }),
  })
}

export async function askAboutArticleStream(
  articleId: string,
  question: string,
  onChunk: (chunk: string) => void,
  onDone: () => void,
  onError: (error: string) => void,
  language = 'en',
) {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  if (accessToken) headers['Authorization'] = `Bearer ${accessToken}`
  const res = await fetch(`${API_BASE}/api/v1/articles/${encodeURIComponent(articleId)}/ask-stream`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ question, language }),
  })
  if (!res.ok) {
    const body = await res.json().catch(() => ({}))
    throw new Error(body.detail || `API error: ${res.status}`)
  }
  const reader = res.body!.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })
    const lines = buffer.split('\n')
    buffer = lines.pop()!
    for (const line of lines) {
      if (!line.startsWith('data: ')) continue
      const data = JSON.parse(line.slice(6))
      if (data.error) { onError(data.error); return }
      if (data.chunk) onChunk(data.chunk)
      if (data.done) { onDone(); return }
    }
  }
}

export async function getArticleSummaryStream(
  articleId: string,
  angle: string,
  onChunk: (chunk: string) => void,
  onDone: () => void,
  onError: (error: string) => void,
  language = 'en',
  force = false,
) {
  const headers: Record<string, string> = {}
  if (accessToken) headers['Authorization'] = `Bearer ${accessToken}`
  const res = await fetch(`${API_BASE}/api/v1/articles/${encodeURIComponent(articleId)}/summary-stream?angle=${angle}&language=${language}${force ? '&force=1' : ''}`, {
    headers,
  })
  if (!res.ok) {
    const body = await res.json().catch(() => ({}))
    throw new Error(body.detail || `API error: ${res.status}`)
  }
  const reader = res.body!.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })
    const lines = buffer.split('\n')
    buffer = lines.pop()!
    for (const line of lines) {
      if (!line.startsWith('data: ')) continue
      const data = JSON.parse(line.slice(6))
      if (data.error) { onError(data.error); return }
      if (data.chunk) onChunk(data.chunk)
      if (data.done) { onDone(); return }
    }
  }
}

// Sources
export async function getSources() {
  return api('/api/v1/sources')
}

export async function createSource(url: string, feedUrl?: string, name?: string) {
  return api('/api/v1/sources', {
    method: 'POST',
    body: JSON.stringify({ url, feed_url: feedUrl, name }),
  })
}

export async function getSourceHealth(sourceId: string) {
  return api(`/api/v1/sources/${encodeURIComponent(sourceId)}/health`)
}

export async function triggerIngestion(sourceId: string) {
  return api(`/api/v1/sources/${encodeURIComponent(sourceId)}/ingest`, { method: 'POST' })
}

export async function deleteSource(sourceId: string) {
  return api(`/api/v1/sources/${encodeURIComponent(sourceId)}`, { method: 'DELETE' })
}

export async function unsubscribeSource(sourceId: string) {
  return api(`/api/v1/sources/${encodeURIComponent(sourceId)}/unsubscribe`, { method: 'DELETE' })
}

export interface SourceLimitStatus {
  count: number
  limit: number | null
  is_free: boolean
  at_limit: boolean
}

export async function getSourceLimitStatus(): Promise<SourceLimitStatus> {
  return api('/api/v1/sources/limit-status')
}

export async function updateSource(sourceId: string, data: { name?: string; url?: string; feed_url?: string; is_active?: boolean; fetch_interval_minutes?: number }) {
  return api(`/api/v1/sources/${encodeURIComponent(sourceId)}`, {
    method: 'PUT',
    body: JSON.stringify(data),
  })
}

// NewsForge
export async function generateDraft(prompt: string, sourceArticleIds: string[] = []) {
  return api('/api/v1/generate', {
    method: 'POST',
    body: JSON.stringify({ prompt, source_article_ids: sourceArticleIds }),
  })
}

export async function listGenerationJobs(limit = 20) {
  return api(`/api/v1/generation_jobs?limit=${limit}`)
}

export async function getGenerationJob(jobId: string) {
  return api(`/api/v1/generation_jobs/${encodeURIComponent(jobId)}`)
}

export async function reviewGenerationJob(jobId: string, action: string, diff?: string) {
  return api(`/api/v1/generation_jobs/${encodeURIComponent(jobId)}/review`, {
    method: 'PUT',
    body: JSON.stringify({ action, diff }),
  })
}

export async function publishGenerationJob(jobId: string) {
  return api(`/api/v1/generation_jobs/${encodeURIComponent(jobId)}/publish`, {
    method: 'POST',
  })
}

export async function suggestNewsforgeTitles(draft: string): Promise<{ titles: string[] }> {
  return api('/api/v1/newsforge/suggest-titles', {
    method: 'POST',
    body: JSON.stringify({ draft }),
  })
}

export async function suggestNewsforgeSeoDescript(draft: string): Promise<{ description: string }> {
  return api(`/api/v1/newsforge/suggest-seo?draft=${encodeURIComponent(draft.slice(0, 3000))}`)
}

export async function searchArticlesForNewsforge(
  q: string,
  limit = 10
): Promise<Array<{ id: string; title: string; source_name: string | null; published_at: string | null }>> {
  return api(`/api/v1/newsforge/search-articles?q=${encodeURIComponent(q)}&limit=${limit}`)
}

// Personalization
export async function getPreferences() {
  return api('/api/v1/personalization/preferences')
}

export async function updatePreferences(prefs: {
  preferred_topics?: string[]
  blocked_topics?: string[]
  preferred_source_ids?: string[]
  blocked_source_ids?: string[]
  topic_priorities?: Record<string, number>
  personalization_enabled?: boolean
  min_trust_score?: number
  prefer_streaming?: boolean
  preferred_summary_language?: string
  font_size?: string
  content_density?: string
  feed_layout?: string
  auto_mark_read_seconds?: number
  summary_length_pref?: string
  highlight_keywords?: string[]
  daily_reading_goal?: number
  // Email notification preferences
  email_digest_enabled?: boolean
  email_digest_hour?: number
  email_breaking_news_enabled?: boolean
  email_streak_alerts_enabled?: boolean
  email_weekly_report_enabled?: boolean
}) {
  return api('/api/v1/personalization/preferences', {
    method: 'PUT',
    body: JSON.stringify(prefs),
  })
}

export async function reportDwellTime(articleId: string, dwellSeconds: number) {
  return api('/api/v1/personalization/dwell', {
    method: 'POST',
    body: JSON.stringify({ article_id: articleId, dwell_seconds: dwellSeconds }),
  })
}

export async function sendPersonalizationFeedback(
  articleId: string,
  action: 'more_like_this' | 'less_like_this' | 'hide_source',
) {
  return api('/api/v1/personalization/feedback', {
    method: 'POST',
    body: JSON.stringify({ article_id: articleId, action }),
  })
}

export async function getSuggestedTopics(): Promise<{ suggestions: { topic: string; read_count: number }[] }> {
  return api('/api/v1/personalization/suggested-topics')
}

export interface SuggestedSourceItem {
  id: string
  name: string | null
  url: string
  health_score: number | null
  matched_topics: string[]
  article_count: number
}

export async function getSuggestedSources(limit = 8): Promise<{ suggestions: SuggestedSourceItem[]; based_on_topics: string[] }> {
  return api(`/api/v1/personalization/suggested-sources?limit=${limit}`)
}

export interface DiscoverySourceItem {
  id: string
  url: string
  feed_url: string | null
  name: string
  description: string | null
  topics: string[]
  matched_topics: string[]
  quality_score: number | null
  language: string
  verified: boolean
}

export async function getDiscoverySources(
  limit = 8,
  lang?: string,
): Promise<{ sources: DiscoverySourceItem[]; based_on_topics: string[]; pool_total: number }> {
  const params = new URLSearchParams({ limit: String(limit) })
  if (lang) params.set('lang', lang)
  return api(`/api/v1/discovery/sources?${params}`)
}

export async function getActivitySummary(days = 30) {
  return api(`/api/v1/personalization/activity-summary?days=${days}`)
}

export async function analyzeInterestProfile(lang = 'en'): Promise<{
  topic_distribution: { topic: string; pct: number }[]
  suggest_add: string[]
  suggest_remove: string[]
  insight: string
  total_articles_analyzed: number
}> {
  return api(`/api/v1/personalization/analyze-profile?lang=${encodeURIComponent(lang)}`, { method: 'POST' })
}

export async function getSmartDigest() {
  return api('/api/v1/personalization/smart-digest')
}

// Reading Streak
export async function getReadingStreak() {
  return api('/api/v1/personalization/reading-streak')
}

// AI Usage
export async function getAiUsage() {
  return api('/api/v1/personalization/usage')
}

// Pricing (public)
export async function getPricing() {
  return api('/api/v1/pricing')
}

// Profile
export async function getMe() {
  return api('/auth/me')
}

export async function updateProfile(data: { name?: string; email?: string }) {
  return api('/auth/profile', {
    method: 'PUT',
    body: JSON.stringify(data),
  })
}

// Onboarding
export async function completeOnboarding(data: { preferred_topics: string[]; blocked_topics?: string[] }) {
  return api('/auth/onboarding', {
    method: 'POST',
    body: JSON.stringify(data),
  })
}

// Admin
export async function adminGetSources() {
  return api('/api/v1/admin/sources')
}

export async function makeAdmin(adminKey: string) {
  return api('/auth/make-admin', {
    method: 'POST',
    body: JSON.stringify({ admin_key: adminKey }),
  })
}

export async function adminAddSource(url: string, feedUrl?: string, name?: string) {
  return api('/api/v1/admin/sources', {
    method: 'POST',
    body: JSON.stringify({ url, feed_url: feedUrl, name }),
  })
}

export async function adminDeleteSource(sourceId: string) {
  return api(`/api/v1/admin/sources/${encodeURIComponent(sourceId)}`, { method: 'DELETE' })
}

export async function adminTriggerIngest(sourceId: string) {
  return api(`/api/v1/admin/sources/${encodeURIComponent(sourceId)}/ingest`, { method: 'POST' })
}

export async function adminSeedSources() {
  return api('/api/v1/admin/seed-sources', { method: 'POST' })
}

export async function adminGetStats() {
  return api('/api/v1/admin/stats')
}

// Google Auth
export function getGoogleRedirectUri(): string {
  return `${window.location.origin}/auth/google/callback`
}

export async function getGoogleAuthUrl(redirectUri?: string) {
  const uri = redirectUri || getGoogleRedirectUri()
  const data = await api(`/auth/google/url?redirect_uri=${encodeURIComponent(uri)}`)
  return data.url as string
}

export async function googleAuth(code: string, redirectUri?: string, referralCode?: string) {
  const uri = redirectUri || getGoogleRedirectUri()
  const body: Record<string, string> = { code, redirect_uri: uri }
  if (referralCode) body.referral_code = referralCode
  const data = await api('/auth/google', {
    method: 'POST',
    body: JSON.stringify(body),
  })
  setTokens(data.access_token, data.refresh_token)
  setStoredUser(data.user)
  return data.user
}

// Email verification
export async function verifyEmail(token: string) {
  const data = await api(`/auth/verify-email?token=${encodeURIComponent(token)}`, {
    method: 'POST',
  })
  if (data.access_token && data.refresh_token) {
    setTokens(data.access_token, data.refresh_token)
    setStoredUser(data.user)
  }
  return data
}

export async function resendVerification() {
  return api('/auth/resend-verification', { method: 'POST' })
}

export async function resendVerificationPublic(email: string, password: string) {
  return api('/auth/resend-verification-public', {
    method: 'POST',
    body: JSON.stringify({ email, password }),
  })
}

// Password
export async function changePassword(currentPassword: string, newPassword: string) {
  return api('/auth/change-password', {
    method: 'POST',
    body: JSON.stringify({ current_password: currentPassword, new_password: newPassword }),
  })
}

// Payment (LemonSqueezy)
export async function createCheckout(planId: string) {
  return api('/api/v1/payment/checkout', {
    method: 'POST',
    body: JSON.stringify({ plan_id: planId }),
  })
}

export async function getSubscription() {
  return api('/api/v1/payment/subscription')
}

export async function cancelSubscription() {
  return api('/api/v1/payment/cancel', { method: 'POST' })
}

// Notifications
export async function getNotifications(limit = 20, offset = 0): Promise<any[]> {
  const data = await api(`/api/v1/notifications?limit=${limit}&offset=${offset}`)
  return data.notifications ?? []
}

export async function getUnreadNotificationCount(): Promise<number> {
  const data = await api('/api/v1/notifications/unread-count')
  return data.unread_count as number
}

export async function markNotificationRead(id: string) {
  return api(`/api/v1/notifications/${encodeURIComponent(id)}/read`, { method: 'POST' })
}

export async function markAllNotificationsRead() {
  return api('/api/v1/notifications/mark-all-read', { method: 'POST' })
}

export async function deleteNotification(id: string) {
  return api(`/api/v1/notifications/${encodeURIComponent(id)}`, { method: 'DELETE' })
}

export async function clearAllNotifications() {
  return api('/api/v1/notifications', { method: 'DELETE' })
}

// Related articles
export async function getRelatedArticles(articleId: string, limit = 5) {
  const data = await api(`/api/v1/articles/${encodeURIComponent(articleId)}/related?limit=${limit}`)
  return data.related ?? []
}

// Suggest context-aware questions for article Q&A
export async function getSuggestedQuestions(articleId: string, language = 'en'): Promise<string[]> {
  const data = await api(`/api/v1/articles/${encodeURIComponent(articleId)}/suggest-questions?language=${encodeURIComponent(language)}`)
  return data.suggestions ?? []
}

// Admin - Users
export async function adminGetUsers(search?: string, limit = 50, offset = 0) {
  let url = `/api/v1/admin/users?limit=${limit}&offset=${offset}`
  if (search) url += `&search=${encodeURIComponent(search)}`
  return api(url)
}

export async function adminUpdateUser(userId: string, data: { plan?: string; is_admin?: boolean }) {
  return api(`/api/v1/admin/users/${encodeURIComponent(userId)}`, {
    method: 'PUT',
    body: JSON.stringify(data),
  })
}

export async function adminDeleteUser(userId: string) {
  return api(`/api/v1/admin/users/${encodeURIComponent(userId)}`, {
    method: 'DELETE',
  })
}

export type AdminCreditOperation = 'add' | 'adjust' | 'set'

export async function adminAdjustUserCredits(
  userId: string,
  data: {
    operation: AdminCreditOperation
    amount?: number
    target_balance?: number
    reason: string
  },
) {
  return api(`/api/v1/admin/users/${encodeURIComponent(userId)}/credits`, {
    method: 'POST',
    body: JSON.stringify(data),
  })
}

// Admin - Notifications
export async function adminSendNotification(data: { user_id?: string; title: string; body: string; type?: string }) {
  return api('/api/v1/admin/notifications/send', {
    method: 'POST',
    body: JSON.stringify(data),
  })
}

export async function adminSendAiDigest() {
  return api('/api/v1/admin/notifications/ai-digest', { method: 'POST' })
}

// Admin - Email
export async function adminGetEmailTypes() {
  return api('/api/v1/admin/email/types')
}

export interface AdminEmailSendPayload {
  email_type: string
  to_email?: string
  to_name?: string
  broadcast_all?: boolean
  user_ids?: string[]
  params?: Record<string, unknown>
}

export async function adminSendEmail(data: AdminEmailSendPayload) {
  return api('/api/v1/admin/email/send', {
    method: 'POST',
    body: JSON.stringify(data),
  })
}

// Profile with locale/theme
export async function updateProfileFull(data: { name?: string; email?: string; locale?: string; theme?: string }) {
  return api('/auth/profile', {
    method: 'PUT',
    body: JSON.stringify(data),
  })
}

// Referral system
export async function getMyReferralCode(): Promise<{ referral_code: string; referral_count: number; bonus_per_referral: number }> {
  return api('/api/v1/referral/my-code')
}

export async function redeemReferralCode(code: string): Promise<{ status: string; bonus_credits: number; new_balance: number; referrer_name: string }> {
  return api('/api/v1/referral/redeem', {
    method: 'POST',
    body: JSON.stringify({ code }),
  })
}

// Reading Stats & Streaks
export async function getReadingStats() {
  return api('/api/v1/articles/stats/reading')
}

// Source subscriptions (handled automatically via createSource)
export async function getSourceSubscriptions() {
  return api('/api/v1/sources')
}

// ─── Public API (no auth required) ─────────────────────────────────────────

/** Fetch for unauthenticated API calls (no token retry). */
async function publicApi(path: string): Promise<any> {
  const res = await fetch(`${API_BASE}${path}`, {
    headers: { 'Content-Type': 'application/json' },
  })
  if (!res.ok) {
    const body = await res.json().catch(() => ({}))
    const err: any = new Error(body.detail || `API error: ${res.status}`)
    err.status = res.status
    throw err
  }
  return res.json()
}

export async function getPublicArticles(
  limit = 30, offset = 0, topic?: string,
  sortBy = 'date', sortOrder = 'desc', sourceId?: string,
) {
  let url = `/api/v1/public/articles?limit=${limit}&offset=${offset}&sort_by=${sortBy}&sort_order=${sortOrder}`
  if (topic) url += `&topic=${encodeURIComponent(topic)}`
  if (sourceId) url += `&source_id=${encodeURIComponent(sourceId)}`
  return publicApi(url)
}

export async function getPublicArticle(id: string) {
  return publicApi(`/api/v1/public/articles/${encodeURIComponent(id)}`)
}

export async function getPublicTopics() {
  return publicApi('/api/v1/public/topics')
}

export async function getPublicTrending(limit = 10) {
  return publicApi(`/api/v1/public/trending?limit=${limit}`)
}

export async function getPublicSources() {
  return publicApi('/api/v1/public/sources')
}

/**
 * Fetch the stored AI summary (summary angle) for a public article.
 * Used by the guest trial feature — no authentication required.
 * Returns 404 if no stored summary exists yet.
 */
export async function getPublicArticleSummary(articleId: string) {
  return publicApi(`/api/v1/public/articles/${encodeURIComponent(articleId)}/summary`)
}

export async function getPublicTrendsSummary(language = 'en', limit = 10) {
  return publicApi(`/api/v1/public/trends-summary?language=${encodeURIComponent(language)}&limit=${limit}`)
}

export interface DigestPreviewCard {
  id: string
  title: string
  source_name?: string
  summary: string
  trust_score?: number
  url: string
  published_at?: string | null
  topics: string[]
}

export async function getDigestPreview(interest: string, purpose: string, limit = 3): Promise<{ cards: DigestPreviewCard[] }> {
  return api(
    `/api/v1/articles/digest-preview?interest=${encodeURIComponent(interest)}&purpose=${encodeURIComponent(purpose)}&limit=${limit}`,
  )
}

export async function checkEmbed(url: string): Promise<{ allowed: boolean }> {
  try {
    return await publicApi(`/api/v1/public/check-embed?url=${encodeURIComponent(url)}`)
  } catch {
    return { allowed: true }
  }
}

// Feedback
export async function submitFeedback(data: {
  category?: string
  subject: string
  body: string
  rating?: number
  page_url?: string
}) {
  return api('/api/v1/feedback', {
    method: 'POST',
    body: JSON.stringify(data),
  })
}

export async function getMyFeedback(limit = 20, offset = 0) {
  return api(`/api/v1/feedback?limit=${limit}&offset=${offset}`)
}

// Account deletion
export async function deleteAccount() {
  return api('/auth/account', { method: 'DELETE' })
}

// NewsForge - delete generation job
export async function deleteGenerationJob(jobId: string) {
  return api(`/api/v1/generation_jobs/${encodeURIComponent(jobId)}`, { method: 'DELETE' })
}

// ── Agent Chatbot ─────────────────────────────────────────────────────

export async function sendAgentMessage(message: string, sessionId?: string, language = 'en') {
  return api('/api/v1/agent/chat', {
    method: 'POST',
    body: JSON.stringify({ message, session_id: sessionId, language }),
  })
}

export async function sendAgentMessageStream(
  message: string,
  sessionId: string | undefined,
  language: string,
  onChunk: (data: any) => void,
  signal?: AbortSignal,
) {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  const token = localStorage.getItem('accessToken')
  if (token) headers['Authorization'] = `Bearer ${token}`

  const res = await fetch(`${import.meta.env.VITE_API_URL || ''}/api/v1/agent/chat/stream`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ message, session_id: sessionId, language }),
    signal,
  })
  if (!res.ok) {
    const body = await res.json().catch(() => ({}))
    const err: any = new Error(
      (body?.detail as any)?.message || `Agent error: ${res.status}`,
    )
    if (res.status === 429) {
      err.code = 'INSUFFICIENT_CREDITS'
      err.credits_balance = (body?.detail as any)?.credits_balance ?? 0
      err.resets_at = (body?.detail as any)?.resets_at ?? null
    }
    throw err
  }
  const reader = res.body?.getReader()
  if (!reader) return
  const decoder = new TextDecoder()
  let buffer = ''
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })
    const lines = buffer.split('\n')
    buffer = lines.pop() || ''
    for (const line of lines) {
      if (line.startsWith('data: ')) {
        try {
          const data = JSON.parse(line.slice(6))
          onChunk(data)
        } catch { /* skip invalid JSON */ }
      }
    }
  }
}

export async function getAgentSessions(limit = 20, offset = 0) {
  return api(`/api/v1/agent/sessions?limit=${limit}&offset=${offset}`)
}

export async function getAgentSessionMessages(sessionId: string) {
  return api(`/api/v1/agent/sessions/${encodeURIComponent(sessionId)}/messages`)
}

export async function deleteAgentSession(sessionId: string) {
  return api(`/api/v1/agent/sessions/${encodeURIComponent(sessionId)}`, { method: 'DELETE' })
}

export async function getAgentSkills() {
  return api('/api/v1/agent/skills')
}

export async function sendGuestAgentMessageStream(
  message: string,
  language: string,
  onChunk: (data: any) => void,
  signal?: AbortSignal,
) {
  const res = await fetch(`${import.meta.env.VITE_API_URL || ''}/api/v1/agent/guest-chat/stream`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ message, language }),
    signal,
  })
  if (!res.ok) {
    const body = await res.json().catch(() => ({}))
    const err: any = new Error(
      (body?.detail as any)?.message || `Agent error: ${res.status}`,
    )
    if (res.status === 429) err.code = 'GUEST_LIMIT'
    throw err
  }
  const reader = res.body?.getReader()
  if (!reader) return
  const decoder = new TextDecoder()
  let buffer = ''
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })
    const lines = buffer.split('\n')
    buffer = lines.pop() || ''
    for (const line of lines) {
      if (line.startsWith('data: ')) {
        try {
          const data = JSON.parse(line.slice(6))
          onChunk(data)
        } catch { /* skip invalid JSON */ }
      }
    }
  }
}

export async function guestGenerateDraft(prompt: string, sourceArticleIds: string[] = []) {
  const res = await fetch(`${import.meta.env.VITE_API_URL || ''}/api/v1/guest/generate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ prompt, source_article_ids: sourceArticleIds }),
  })
  if (!res.ok) {
    const body = await res.json().catch(() => ({}))
    const err: any = new Error(
      (body?.detail as any)?.message || `NewsForge error: ${res.status}`,
    )
    if (res.status === 429) err.code = 'GUEST_LIMIT'
    throw err
  }
  return res.json()
}

// ── Trends ────────────────────────────────────────────────────────────

export async function getTrends(limit = 10) {
  return api(`/api/v1/trends/?limit=${limit}`)
}

export async function getTrendsSummary(limit = 10, language = 'en') {
  return api(`/api/v1/trends/summary?limit=${limit}&language=${language}`)
}

export async function getTopicSummary(topic: string, language = 'en') {
  return api(`/api/v1/trends/topic-summary?topic=${encodeURIComponent(topic)}&language=${language}`)
}

export async function getTrendsSummaryStream(
  limit: number,
  language: string,
  onChunk: (chunk: string) => void,
  onDone: (data: { trends?: any[]; credits_remaining?: number }) => void,
  onError: (error: string) => void,
) {
  const headers: Record<string, string> = {}
  if (accessToken) headers['Authorization'] = `Bearer ${accessToken}`
  const res = await fetch(`${API_BASE}/api/v1/trends/summary-stream?limit=${limit}&language=${encodeURIComponent(language)}`, { headers })
  if (!res.ok) {
    const body = await res.json().catch(() => ({}))
    const err: any = new Error(body.detail?.message || body.detail || `API error: ${res.status}`)
    if (res.status === 429 && typeof body.detail === 'object') {
      err.code = 'INSUFFICIENT_CREDITS'
      err.credits_balance = body.detail?.credits_balance ?? 0
    }
    throw err
  }
  const reader = res.body!.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })
    const lines = buffer.split('\n')
    buffer = lines.pop()!
    for (const line of lines) {
      if (!line.startsWith('data: ')) continue
      const data = JSON.parse(line.slice(6))
      if (data.error) { onError(data.error); return }
      if (data.chunk) onChunk(data.chunk)
      if (data.done) { onDone({ trends: data.trends, credits_remaining: data.credits_remaining }); return }
    }
  }
}

export async function getTopicSummaryStream(
  topic: string,
  language: string,
  onChunk: (chunk: string) => void,
  onDone: (data: { credits_remaining?: number }) => void,
  onError: (error: string) => void,
) {
  const headers: Record<string, string> = {}
  if (accessToken) headers['Authorization'] = `Bearer ${accessToken}`
  const res = await fetch(`${API_BASE}/api/v1/trends/topic-summary-stream?topic=${encodeURIComponent(topic)}&language=${encodeURIComponent(language)}`, { headers })
  if (!res.ok) {
    const body = await res.json().catch(() => ({}))
    const err: any = new Error(body.detail?.message || body.detail || `API error: ${res.status}`)
    if (res.status === 429 && typeof body.detail === 'object') {
      err.code = 'INSUFFICIENT_CREDITS'
      err.credits_balance = body.detail?.credits_balance ?? 0
    }
    throw err
  }
  const reader = res.body!.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })
    const lines = buffer.split('\n')
    buffer = lines.pop()!
    for (const line of lines) {
      if (!line.startsWith('data: ')) continue
      const data = JSON.parse(line.slice(6))
      if (data.error) { onError(data.error); return }
      if (data.chunk) onChunk(data.chunk)
      if (data.done) { onDone({ credits_remaining: data.credits_remaining }); return }
    }
  }
}

// ── Dashboard ─────────────────────────────────────────────────────────

export async function getDashboardStats() {
  return api('/api/v1/dashboard/stats')
}

// ── Reasoning Agent ──────────────────────────────────────────────────

export async function createAnalysisJob(
  urls: string[], articleIds: string[], prompt?: string, language = 'en',
  topic?: string, template?: string,
) {
  return api('/api/v1/reasoning/analyze', {
    method: 'POST',
    body: JSON.stringify({ urls, article_ids: articleIds, prompt, language, topic, template }),
  })
}

export async function getAnalysisJobs(limit = 20, offset = 0, status?: string) {
  const params = new URLSearchParams({ limit: String(limit), offset: String(offset) })
  if (status) params.set('status', status)
  return api(`/api/v1/reasoning/jobs?${params}`)
}

export async function getAnalysisJob(jobId: string) {
  return api(`/api/v1/reasoning/jobs/${jobId}`)
}

export async function retryAnalysisJob(jobId: string) {
  return api(`/api/v1/reasoning/jobs/${jobId}/retry`, { method: 'POST' })
}

export async function exportAnalysisJob(jobId: string) {
  return api(`/api/v1/reasoning/jobs/${jobId}/export`)
}

export async function deleteAnalysisJob(jobId: string) {
  return api(`/api/v1/reasoning/jobs/${jobId}`, { method: 'DELETE' })
}

export async function getAnalysisTemplates() {
  return api('/api/v1/reasoning/templates')
}
