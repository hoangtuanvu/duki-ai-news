import { create } from 'zustand';
import AsyncStorage from '@react-native-async-storage/async-storage';

interface SeenState {
  seenIds: Set<string>;
  seenUrls: Set<string>;
  addSeen: (id: string, url: string) => void;
  isSeen: (id: string) => boolean;
  loadFromStorage: () => Promise<void>;
}

export const useSeenStore = create<SeenState>((set, get) => ({
  seenIds: new Set(),
  seenUrls: new Set(),

  addSeen: (id: string, url: string) => {
    const { seenIds, seenUrls } = get();
    const newIds = new Set(seenIds);
    const newUrls = new Set(seenUrls);
    newIds.add(id);
    newUrls.add(url);
    set({ seenIds: newIds, seenUrls: newUrls });

    // Persist to AsyncStorage in background
    AsyncStorage.setItem('seenIds', JSON.stringify([...newIds])).catch(() => {});
  },

  isSeen: (id: string) => get().seenIds.has(id),

  loadFromStorage: async () => {
    try {
      const stored = await AsyncStorage.getItem('seenIds');
      if (stored) {
        const ids = JSON.parse(stored) as string[];
        set({ seenIds: new Set(ids) });
      }
    } catch { }
  },
}));
