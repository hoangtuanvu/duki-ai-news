/**
 * Google Analytics 4 event tracking helper.
 * Wraps window.gtag so the rest of the app doesn't depend on the global.
 */

declare global {
  interface Window {
    gtag?: (...args: any[]) => void
  }
}

function gtag(...args: any[]) {
  if (typeof window !== 'undefined' && window.gtag) {
    window.gtag(...args)
  }
}

export const FUNNEL_EVENTS = {
  LANDING_VIEW: 'landing_view',
  CTA_DIGEST_PREVIEW_CLICK: 'cta_digest_preview_click',
  SIGNUP_START: 'signup_start',
  ONBOARDING_INTENT_SELECTED: 'onboarding_intent_selected',
  ONBOARDING_PURPOSE_SELECTED: 'onboarding_purpose_selected',
  FIRST_DIGEST_VIEWED: 'first_digest_viewed',
  FIRST_THREE_ARTICLES_CLICKED: 'first_three_articles_clicked',
  FIRST_SAVE: 'first_save',
  D1_RETURN: 'd1_return',
  D7_RETURN: 'd7_return',
} as const

export type FunnelEventName = (typeof FUNNEL_EVENTS)[keyof typeof FUNNEL_EVENTS]

export function trackFunnelEvent(eventName: FunnelEventName, params?: Record<string, unknown>) {
  gtag('event', eventName, params)
}

/** Track SPA page navigation */
export function trackPageView(path: string, title?: string) {
  gtag('event', 'page_view', {
    page_path: path,
    page_title: title,
  })
}

/** Article opened / read */
export function trackArticleView(articleId: string, title?: string) {
  gtag('event', 'article_view', {
    article_id: articleId,
    article_title: title?.slice(0, 100),
  })
}

/** AI summary requested */
export function trackSummaryGenerated(articleId: string, angle: string, language: string) {
  gtag('event', 'summary_generated', {
    article_id: articleId,
    summary_angle: angle,
    summary_language: language,
  })
}

/** Q&A question asked */
export function trackQAAsked(articleId: string, language: string) {
  gtag('event', 'qa_asked', {
    article_id: articleId,
    qa_language: language,
  })
}

/** Topic selected / followed */
export function trackTopicSelect(topic: string, isFollow: boolean) {
  gtag('event', 'topic_select', {
    topic_name: topic,
    is_follow: isFollow,
  })
}

/** Source followed / unfollowed */
export function trackSourceAction(sourceId: string, action: 'follow' | 'unfollow' | 'hide') {
  gtag('event', 'source_action', {
    source_id: sourceId,
    action,
  })
}

/** Bookmark action */
export function trackBookmark(articleId: string, action: 'add' | 'remove') {
  gtag('event', 'bookmark', {
    article_id: articleId,
    action,
  })
}

/** NewsForge generation */
export function trackNewsForge(action: 'generate' | 'view') {
  gtag('event', 'newsforge', { action })
}

/** Auth events */
export function trackAuth(action: 'login' | 'register' | 'logout' | 'google_login') {
  gtag('event', action, { method: action.includes('google') ? 'google' : 'email' })
}

/** Feedback submitted */
export function trackFeedback(category: string) {
  gtag('event', 'feedback_submitted', { category })
}

/** Search performed */
export function trackSearch(query: string) {
  gtag('event', 'search', { search_term: query.slice(0, 100) })
}

/** User engagement / dwell time */
export function trackDwell(articleId: string, seconds: number) {
  gtag('event', 'article_dwell', {
    article_id: articleId,
    dwell_seconds: seconds,
  })
}

/** Share event — article, analysis, or morning brief */
export function trackShare(target: 'article' | 'analysis' | 'morning_brief', articleId?: string) {
  gtag('event', 'share', {
    share_target: target,
    article_id: articleId,
  })
}

/** Morning Brief completed (all articles read) */
export function trackMorningBriefComplete(articleCount: number) {
  gtag('event', 'morning_brief_complete', { article_count: articleCount })
}

/** Morning Brief shared — viral loop 1 entry point */
export function trackMorningBriefShare() {
  gtag('event', 'morning_brief_share')
}

/** Guest reached daily trial limit — conversion funnel signal */
export function trackGuestTrialExhausted(limitType: 'summary' | 'qa' | 'agent' | 'newsforge') {
  gtag('event', 'guest_trial_exhausted', { limit_type: limitType })
}

/** Upgrade / paywall modal was shown to user */
export function trackUpgradeModalView(trigger: string) {
  gtag('event', 'upgrade_modal_view', { trigger })
}

/** User completed a paid plan upgrade */
export function trackPlanUpgrade(plan: string, packageId: string) {
  gtag('event', 'plan_upgrade', { plan, package_id: packageId })
}

/** User purchased credits */
export function trackCreditPurchase(packageId: string, credits: number, price: number) {
  gtag('event', 'credit_purchase', { package_id: packageId, credits, price })
}

/** Referral link copied or shared */
export function trackReferral(action: 'copy' | 'share') {
  gtag('event', 'referral', { action })
}

/** Summary language switched */
export function trackLanguageSwitch(from: string, to: string) {
  gtag('event', 'language_switch', { from_lang: from, to_lang: to })
}

/** Pricing page interaction */
export function trackPricingAction(packageId: string) {
  gtag('event', 'pricing_click', { package_id: packageId })
}

/** Onboarding step completed */
export function trackOnboarding(step: string) {
  gtag('event', 'onboarding_step', { step })
}

/** Set user properties for GA (called after login) */
export function setUserProperties(properties: { user_id?: string; plan?: string; is_business?: boolean }) {
  if (properties.user_id) {
    gtag('config', 'G-CPD368DY7D', { user_id: properties.user_id })
  }
  gtag('set', 'user_properties', {
    plan_type: properties.plan || 'free',
    is_business_account: properties.is_business ? 'true' : 'false',
  })
}
