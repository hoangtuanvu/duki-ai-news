import axios from 'axios';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';

// Types
export interface Article {
  id: string;
  source_id: string;
  url: string;
  title: string | null;
  author: string | null;
  published_at: string | null;
  ingested_at: string;
  extractive_summary: string | null;
  summary_preview: string | null;
  trust_score: number | null;
  is_paywalled: boolean;
  status: string;
  source_name: string | null;
  angles_available: string[];
  plaintext?: string;
  canonical_url?: string;
  is_new?: boolean;
}

export interface UnseenResponse {
  articles: Article[];
  total_unseen: number;
  has_more: boolean;
  next_offset: number;
}

export interface Source {
  id: string;
  url: string;
  feed_url: string | null;
  name: string | null;
  health_score: number | null;
  fetch_success_rate: number | null;
  last_fetched_at: string | null;
  error_count: number;
  paywall_flag: boolean;
  is_active: boolean;
  created_at: string;
}

export interface SourceHealth {
  source_id: string;
  health_score: number;
  fetch_success_rate: number;
  error_count: number;
  paywall_flag: boolean;
  last_fetched_at: string | null;
  last_success_at: string | null;
}

export interface Summary {
  id: string;
  article_id: string;
  angle: string;
  text: string;
  model: string | null;
  confidence: number | null;
  source_offsets: number[] | null;
  created_at: string;
  anchor_count?: number;
}

export interface Anchor {
  id: string;
  summary_id: string;
  sentence_index: number;
  source_offsets: number[] | null;
  snippet: string | null;
  confidence: number | null;
}

export interface GenerationJob {
  id: string;
  user_id: string;
  prompt: string | null;
  draft: string | null;
  status: string;
  model: string | null;
  temperature: number | null;
  source_article_ids: string[] | null;
  ai_watermark: string | null;
  created_at: string;
  published_at: string | null;
}

export type SummaryAngle = 'summary' | 'context' | 'implications' | 'counterpoint';

// Axios instance
const API_BASE = __DEV__
  ? Platform.OS === 'android'
    ? 'http://10.0.2.2:8000'
    : 'http://localhost:8000'
  : 'https://api.dukinews.com';

const api = axios.create({
  baseURL: API_BASE,
  timeout: 30000,
  headers: { 'Content-Type': 'application/json' },
});

let _accessToken: string | null = null;

export function setApiAccessToken(token: string | null) {
  _accessToken = token;
}

// Token interceptor
api.interceptors.request.use((config) => {
  if (_accessToken) {
    config.headers.Authorization = `Bearer ${_accessToken}`;
  }
  return config;
});

// Auto-refresh on 401
api.interceptors.response.use(
  (response) => response,
  async (error) => {
    if (error.response?.status === 401) {
      try {
        const refreshToken = await AsyncStorage.getItem('refreshToken');
        if (refreshToken) {
          const { data } = await axios.post(`${API_BASE}/auth/refresh`, null, {
            params: { refresh_token: refreshToken },
          });
          _accessToken = data.access_token;
          await AsyncStorage.setItem('accessToken', data.access_token);
          error.config.headers.Authorization = `Bearer ${data.access_token}`;
          return api.request(error.config);
        }
      } catch {
        // Token refresh failed — force logout
        await AsyncStorage.multiRemove(['accessToken', 'refreshToken', 'user']);
        _accessToken = null;
      }
    }
    return Promise.reject(error);
  }
);

// --- Auth API ---
export const authApi = {
  login: async (email: string, password: string) => {
    const { data } = await api.post('/auth/login', { email, password });
    return data;
  },
  register: async (email: string, password: string, name?: string) => {
    const { data } = await api.post('/auth/register', { email, password, name });
    return data;
  },
  logout: async () => {
    await api.post('/auth/logout');
  },
};

// --- Articles API ---
export const articlesApi = {
  unseen: async (params: { limit?: number; offset?: number; trust_min?: number; sort_by?: string }) => {
    const { data } = await api.get<UnseenResponse>('/api/v1/articles/unseen', { params: { sort_by: 'relevance', ...params } });
    return data;
  },
  get: async (id: string) => {
    const { data } = await api.get<Article>(`/api/v1/articles/${id}`);
    return data;
  },
  markSeen: async (id: string, body: { device?: string; method: string }) => {
    const { data } = await api.post(`/api/v1/articles/${id}/mark-seen`, body);
    return data;
  },
  getAngle: async (id: string, angle: SummaryAngle) => {
    const { data } = await api.get<Summary>(`/api/v1/articles/${id}/summary`, { params: { angle } });
    return data;
  },
  getAnchors: async (id: string) => {
    const { data } = await api.get<Anchor[]>(`/api/v1/articles/${id}/anchors`);
    return data;
  },
};

// --- Sources API ---
export const sourcesApi = {
  get: async (id: string) => {
    const { data } = await api.get<Source>(`/api/v1/sources/${id}`);
    return data;
  },
  health: async (id: string) => {
    const { data } = await api.get<SourceHealth>(`/api/v1/sources/${id}/health`);
    return data;
  },
  create: async (body: { url: string; feed_url?: string; name?: string }) => {
    const { data } = await api.post<Source>('/api/v1/sources', body);
    return data;
  },
  update: async (id: string, body: { name?: string; feed_url?: string; is_active?: boolean }) => {
    const { data } = await api.put(`/api/v1/sources/${id}`, body);
    return data;
  },
};

// --- Agent API ---
export const agentApi = {
  chat: async (message: string, sessionId?: string, language = 'en') => {
    const { data } = await api.post<{
      response: string;
      session_id: string;
      skill_used?: string;
    }>('/api/v1/agent/chat', { message, session_id: sessionId, language });
    return data;
  },
};

// --- NewsForge API ---
export const newsforgeApi = {
  generate: async (body: { prompt: string; source_article_ids: string[] }) => {
    const { data } = await api.post<GenerationJob>('/api/v1/generate', body);
    return data;
  },
  getJob: async (jobId: string) => {
    const { data } = await api.get<GenerationJob>(`/api/v1/generation_jobs/${jobId}`);
    return data;
  },
  review: async (jobId: string, body: { action: string; diff?: string }) => {
    const { data } = await api.put(`/api/v1/generation_jobs/${jobId}/review`, body);
    return data;
  },
  publish: async (jobId: string) => {
    const { data } = await api.post(`/api/v1/generation_jobs/${jobId}/publish`);
    return data;
  },
};
