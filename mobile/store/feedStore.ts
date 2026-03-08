import { create } from 'zustand';
import type { SummaryAngle } from '../services/api';

interface FeedState {
  trustFilter: number;
  anglePreference: SummaryAngle;
  isRealtimeEnabled: boolean;
  setTrustFilter: (score: number) => void;
  setAnglePreference: (angle: SummaryAngle) => void;
  setRealtimeEnabled: (enabled: boolean) => void;
}

export const useFeedStore = create<FeedState>((set) => ({
  trustFilter: 0,
  anglePreference: 'summary',
  isRealtimeEnabled: false,
  setTrustFilter: (score) => set({ trustFilter: score }),
  setAnglePreference: (angle) => set({ anglePreference: angle }),
  setRealtimeEnabled: (enabled) => set({ isRealtimeEnabled: enabled }),
}));
