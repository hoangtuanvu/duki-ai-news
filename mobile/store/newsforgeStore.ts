import { create } from 'zustand';

interface NewsforgeState {
  brief: string;
  selectedArticleIds: string[];
  activeJobId: string | null;
  hasViewedProvenance: boolean;
  setBrief: (text: string) => void;
  toggleArticle: (id: string) => void;
  setActiveJob: (id: string) => void;
  markProvenanceViewed: () => void;
  reset: () => void;
}

export const useNewsforgeStore = create<NewsforgeState>((set, get) => ({
  brief: '',
  selectedArticleIds: [],
  activeJobId: null,
  hasViewedProvenance: false,

  setBrief: (text) => set({ brief: text }),

  toggleArticle: (id) => {
    const { selectedArticleIds } = get();
    if (selectedArticleIds.includes(id)) {
      set({ selectedArticleIds: selectedArticleIds.filter((a) => a !== id) });
    } else if (selectedArticleIds.length < 5) {
      set({ selectedArticleIds: [...selectedArticleIds, id] });
    }
  },

  setActiveJob: (id) => set({ activeJobId: id }),
  markProvenanceViewed: () => set({ hasViewedProvenance: true }),

  reset: () =>
    set({
      brief: '',
      selectedArticleIds: [],
      activeJobId: null,
      hasViewedProvenance: false,
    }),
}));
