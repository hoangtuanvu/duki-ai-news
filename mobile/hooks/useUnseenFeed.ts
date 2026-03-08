import { useInfiniteQuery } from '@tanstack/react-query';
import { articlesApi } from '../services/api';
import { useFeedStore } from '../store/feedStore';

interface FeedFilters {
  trust_min?: number;
}

export function useUnseenFeed(filters?: FeedFilters) {
  const trustFilter = useFeedStore((s) => s.trustFilter);

  return useInfiniteQuery({
    queryKey: ['articles', 'unseen', filters?.trust_min ?? trustFilter],
    queryFn: async ({ pageParam = 0 }) => {
      return articlesApi.unseen({
        offset: pageParam,
        limit: 20,
        trust_min: filters?.trust_min ?? trustFilter,
      });
    },
    getNextPageParam: (lastPage, allPages) =>
      lastPage.has_more ? allPages.length * 20 : undefined,
    initialPageParam: 0,
    staleTime: 30_000,
    gcTime: 2 * 60_000,
    refetchOnReconnect: true,
  });
}
