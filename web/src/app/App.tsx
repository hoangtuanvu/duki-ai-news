import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom'
import { useEffect, lazy, Suspense } from 'react'
import { useAuthStore } from '../store/authStore'
import { setOnLogout } from '../lib/api'
import { trackPageView, setUserProperties } from '../lib/analytics'
import Layout from './Layout'

// Lazy-loaded pages — each chunk is fetched only when the route is first visited,
// keeping the initial bundle small (bundle-dynamic-imports).
const LoginPage = lazy(() => import('./pages/LoginPage'))
const LandingPage = lazy(() => import('./pages/LandingPage'))
const FeedPage = lazy(() => import('./pages/FeedPage'))
const ArticlePage = lazy(() => import('./pages/ArticlePage'))
const ArticleModal = lazy(() => import('./pages/ArticleModal'))
const SourcesPage = lazy(() => import('./pages/SourcesPage'))
const BookmarksPage = lazy(() => import('./pages/BookmarksPage'))
const ProfilePage = lazy(() => import('./pages/ProfilePage'))
const OnboardingPage = lazy(() => import('./pages/OnboardingPage'))
const AdminPage = lazy(() => import('./pages/AdminPage'))
const ContactPage = lazy(() => import('./pages/ContactPage'))
const TrendsPage = lazy(() => import('./pages/TrendsPage'))
const DashboardPage = lazy(() => import('./pages/DashboardPage'))
const NewsForgePage = lazy(() => import('./pages/NewsForgePage'))
const DeepAnalysisPage = lazy(() => import('./pages/DeepAnalysisPage'))
const GoogleCallbackPage = lazy(() => import('./pages/GoogleCallbackPage'))
const VerifyEmailPage = lazy(() => import('./pages/VerifyEmailPage'))
const PrivacyPage = lazy(() => import('./pages/PrivacyPage'))
const TermsPage = lazy(() => import('./pages/TermsPage'))
const JoinPage = lazy(() => import('./pages/JoinPage'))

function PageLoader() {
  return (
    <div className="flex h-screen items-center justify-center bg-[var(--color-bg)]">
      <div className="w-6 h-6 rounded-full border-2 border-[var(--color-ai-accent)] border-t-transparent animate-spin" />
    </div>
  )
}

/** Auth-only route — requires login but NOT onboarding. */
function AuthOnlyRoute({ children }: { children: React.ReactNode }) {
  const user = useAuthStore((s) => s.user)
  if (!user) return <Navigate to="/login" replace />
  return <>{children}</>
}

function AppRoutes() {
  const location = useLocation()
  const bgLocation = (location.state as any)?.backgroundLocation
  const user = useAuthStore((s) => s.user)

  // Track SPA page views
  useEffect(() => {
    trackPageView(location.pathname)
  }, [location.pathname])

  // Keep title/description/canonical aligned with the active SPA route for SEO and sharing.
  useEffect(() => {
    const seoByPath: Array<{ match: (path: string) => boolean; title: string; description: string }> = [
      {
        match: (path) => path === '/' || path === '/feeds',
        title: 'DukiNews Feed — AI-Powered News Intelligence',
        description: 'Read an unseen-first feed with trust scoring, source anchors, and multi-angle AI summaries.',
      },
      {
        match: (path) => path.startsWith('/article/'),
        title: 'Article — DukiNews',
        description: 'Explore source-backed articles with AI summaries, context, implications, and counterpoints.',
      },
      {
        match: (path) => path === '/trends',
        title: 'Trends — DukiNews',
        description: 'Track trending topics with evidence articles, source diversity, and signal strength.',
      },
      {
        match: (path) => path === '/newsforge',
        title: 'NewsForge — DukiNews',
        description: 'Draft and refine journalism with AI assistance, provenance, and source-aware workflows.',
      },
      {
        match: (path) => path === '/deep-analysis',
        title: 'Deep Analysis — DukiNews',
        description: 'Analyze narratives and source coverage depth with AI-guided reasoning and evidence links.',
      },
      {
        match: (path) => path === '/landing',
        title: 'DukiNews — AI-Powered News Intelligence',
        description: 'Your AI-powered newsroom with multi-angle summaries, trust scoring, and a personalized unseen feed.',
      },
      {
        match: (path) => path === '/privacy',
        title: 'Privacy Policy — DukiNews',
        description: 'Read how DukiNews handles data, privacy, and account security.',
      },
      {
        match: (path) => path === '/terms',
        title: 'Terms of Service — DukiNews',
        description: 'Review the terms and conditions for using DukiNews products and services.',
      },
      {
        match: (path) => path === '/login',
        title: 'Sign In — DukiNews',
        description: 'Sign in to DukiNews to unlock personalized feeds, bookmarks, and AI tools.',
      },
    ]

    const match = seoByPath.find((item) => item.match(location.pathname))
    const title = match?.title ?? 'DukiNews — AI-Powered News Intelligence'
    const description =
      match?.description ??
      'AI-powered news intelligence with multi-angle summaries, trust scoring, source anchors, and an unseen-first feed.'

    document.title = title

    let descriptionMeta = document.querySelector('meta[name="description"]') as HTMLMetaElement | null
    if (!descriptionMeta) {
      descriptionMeta = document.createElement('meta')
      descriptionMeta.setAttribute('name', 'description')
      document.head.appendChild(descriptionMeta)
    }
    descriptionMeta.setAttribute('content', description)

    let canonical = document.querySelector('link[rel="canonical"]') as HTMLLinkElement | null
    if (!canonical) {
      canonical = document.createElement('link')
      canonical.setAttribute('rel', 'canonical')
      document.head.appendChild(canonical)
    }
    canonical.setAttribute('href', `https://dukiai-news.com${location.pathname}`)
  }, [location.pathname])

  // Set GA user properties when logged in
  useEffect(() => {
    if (user) {
      setUserProperties({ user_id: user.id, plan: user.plan, is_business: user.is_business_account })
    }
  }, [user])

  return (
    <Suspense fallback={<PageLoader />}>
      <>
        <Routes location={bgLocation || location}>
          {/* Public routes (no auth) */}
          <Route path="/join" element={<JoinPage />} />
          <Route path="/landing" element={<LandingPage />} />
          <Route path="/login" element={<LoginPage />} />
          <Route path="/privacy" element={<PrivacyPage />} />
          <Route path="/terms" element={<TermsPage />} />
          <Route path="/auth/google/callback" element={<GoogleCallbackPage />} />
          <Route path="/verify-email" element={<VerifyEmailPage />} />
          <Route
            path="/onboarding"
            element={
              user
                ? user.onboarding_completed
                  ? <Navigate to="/feeds" replace />
                  : <OnboardingPage />
                : <Navigate to="/login" replace />
            }
          />

          {/* Main layout — accessible to everyone (auth + anon) */}
          <Route element={<Layout />}>
            {/* Feed + article are open to all */}
            <Route path="/feeds" element={<FeedPage />} />
            <Route path="/article/:id" element={<ArticlePage />} />
            <Route path="/trends" element={<TrendsPage />} />
            {/* AI-powered tools — public routes but gated inside for guests */}
            <Route path="/newsforge" element={<NewsForgePage />} />
            <Route path="/deep-analysis" element={<DeepAnalysisPage />} />
            {/* Pricing hidden — contact us page for business inquiries */}
            <Route path="/pricing" element={<ContactPage />} />
            <Route path="/contact" element={<ContactPage />} />
          </Route>

          {/* Protected routes (require login, skip onboarding check) */}
          <Route
            element={
              <AuthOnlyRoute>
                <Layout />
              </AuthOnlyRoute>
            }
          >
            <Route path="/dashboard" element={<DashboardPage />} />
            <Route path="/sources" element={<SourcesPage />} />
            <Route path="/bookmarks" element={<BookmarksPage />} />
            {/* Profile with sub-paths for each tab */}
            <Route path="/profile" element={<ProfilePage />} />
            <Route path="/profile/account" element={<ProfilePage />} />
            <Route path="/profile/preferences" element={<ProfilePage />} />
            <Route path="/profile/plan" element={<ProfilePage />} />
            <Route path="/profile/referral" element={<ProfilePage />} />
            <Route path="/admin" element={<AdminPage />} />
          </Route>

          {/* Default: feed is the main page */}
          <Route path="/" element={<Navigate to="/feeds" replace />} />
          <Route path="/preferences" element={<Navigate to="/profile/preferences" replace />} />
          <Route path="*" element={<Navigate to="/feeds" replace />} />
        </Routes>

        {/* Article modal overlay — shown when navigated from feed with background location */}
        {bgLocation && (
          <Routes>
            <Route path="/article/:id" element={<ArticleModal />} />
          </Routes>
        )}
      </>
    </Suspense>
  )
}

export default function App() {
  const setUser = useAuthStore((s) => s.setUser)

  useEffect(() => {
    setOnLogout(() => setUser(null))
  }, [setUser])

  return (
    <BrowserRouter>
      <AppRoutes />
    </BrowserRouter>
  )
}
