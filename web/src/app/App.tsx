import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom'
import { useEffect } from 'react'
import { useAuthStore } from '../store/authStore'
import { setOnLogout } from '../lib/api'
import { trackPageView, setUserProperties } from '../lib/analytics'
import LoginPage from './pages/LoginPage'
import LandingPage from './pages/LandingPage'
import FeedPage from './pages/FeedPage'
import ArticlePage from './pages/ArticlePage'
import ArticleModal from './pages/ArticleModal'
import SourcesPage from './pages/SourcesPage'
import BookmarksPage from './pages/BookmarksPage'
import ProfilePage from './pages/ProfilePage'
import OnboardingPage from './pages/OnboardingPage'
import AdminPage from './pages/AdminPage'
import ContactPage from './pages/ContactPage'
import TrendsPage from './pages/TrendsPage'
import DashboardPage from './pages/DashboardPage'
import NewsForgePage from './pages/NewsForgePage'
import DeepAnalysisPage from './pages/DeepAnalysisPage'
import GoogleCallbackPage from './pages/GoogleCallbackPage'
import VerifyEmailPage from './pages/VerifyEmailPage'
import PrivacyPage from './pages/PrivacyPage'
import TermsPage from './pages/TermsPage'
import Layout from './Layout'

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

  // Set GA user properties when logged in
  useEffect(() => {
    if (user) {
      setUserProperties({ user_id: user.id, plan: user.plan, is_business: user.is_business_account })
    }
  }, [user])

  return (
    <>
      <Routes location={bgLocation || location}>
        {/* Public routes (no auth) */}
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
