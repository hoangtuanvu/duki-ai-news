import { create } from 'zustand'
import { getStoredUser } from '../lib/api'

export interface UserInfo {
  id: string
  email: string
  name?: string
  is_admin?: boolean
  onboarding_completed?: boolean
  plan?: string
  ai_usage_count?: number
  qa_usage_count?: number
  auth_provider?: string
  avatar_url?: string
  email_verified?: boolean
  locale?: string
  theme?: string
  credits_balance?: number
  is_business_account?: boolean
  business_verified?: boolean
  business_domain?: string | null
}

interface AuthState {
  user: UserInfo | null
  setUser: (user: UserInfo | null) => void
  updateCredits: (balance: number) => void
}

export const useAuthStore = create<AuthState>((set) => ({
  user: getStoredUser(),
  setUser: (user) => set({ user }),
  updateCredits: (balance: number) =>
    set((state) => ({
      user: state.user ? { ...state.user, credits_balance: balance } : null,
    })),
}))
