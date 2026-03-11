import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { useEffect } from 'react'
import { useAuthStore } from '../store/authStore'
import { setOnLogout } from '../lib/api'
import LoginPage from './pages/LoginPage'
import LandingPage from './pages/LandingPage'
import FeedPage from './pages/FeedPage'
import ArticlePage from './pages/ArticlePage'
import SourcesPage from './pages/SourcesPage'
import NewsForgePage from './pages/NewsForgePage'
import BookmarksPage from './pages/BookmarksPage'
import ProfilePage from './pages/ProfilePage'
import OnboardingPage from './pages/OnboardingPage'
import AdminPage from './pages/AdminPage'
import PricingPage from './pages/PricingPage'
import GoogleCallbackPage from './pages/GoogleCallbackPage'
import PrivacyPage from './pages/PrivacyPage'
import TermsPage from './pages/TermsPage'
import Layout from './Layout'

function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const user = useAuthStore((s) => s.user)
  // Unauthenticated users are sent to the landing page, not directly to /login,
  // so they see the product before being asked to sign in.
  if (!user) return <Navigate to="/landing" replace />
  if (!user.onboarding_completed) return <Navigate to="/onboarding" replace />
  return <>{children}</>
}

export default function App() {
  const user = useAuthStore((s) => s.user)
  const setUser = useAuthStore((s) => s.setUser)

  // When the API clears tokens due to session expiry, clear the auth store so
  // ProtectedRoute redirects the user back to the landing page.
  useEffect(() => {
    setOnLogout(() => setUser(null))
  }, [setUser])

  return (
    <BrowserRouter>
      <Routes>
        {/* Public routes */}
        <Route path="/landing" element={<LandingPage />} />
        <Route path="/login" element={<LoginPage />} />
        <Route path="/privacy" element={<PrivacyPage />} />
        <Route path="/terms" element={<TermsPage />} />
        <Route path="/auth/google/callback" element={<GoogleCallbackPage />} />
        <Route
          path="/onboarding"
          element={
            user
              ? user.onboarding_completed
                ? <Navigate to="/feeds" replace />
                : <OnboardingPage />
              : <Navigate to="/landing" replace />
          }
        />

        {/* Protected routes (unauthenticated → /landing) */}
        <Route
          element={
            <ProtectedRoute>
              <Layout />
            </ProtectedRoute>
          }
        >
          <Route path="/feeds" element={<FeedPage />} />
          <Route path="/article/:id" element={<ArticlePage />} />
          <Route path="/sources" element={<SourcesPage />} />
          <Route path="/newsforge" element={<NewsForgePage />} />
          <Route path="/bookmarks" element={<BookmarksPage />} />
          <Route path="/profile" element={<ProfilePage />} />
          <Route path="/pricing" element={<PricingPage />} />
          <Route path="/admin" element={<AdminPage />} />
        </Route>

        <Route path="/" element={<Navigate to={user ? '/feeds' : '/landing'} replace />} />
        <Route path="/preferences" element={<Navigate to="/profile" replace />} />
        {/* Catch-all: send unauthenticated visitors to landing, authenticated to feed */}
        <Route path="*" element={<Navigate to={user ? '/feeds' : '/landing'} replace />} />
      </Routes>
    </BrowserRouter>
  )
}
