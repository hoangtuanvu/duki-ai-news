import { useQuery } from '@tanstack/react-query';
import { articlesApi } from '../services/api';

export function useAnchors(articleId: string, enabled: boolean = true) {
  return useQuery({
    queryKey: ['anchors', articleId],
    queryFn: () => articlesApi.getAnchors(articleId),
    enabled,
    staleTime: 10 * 60_000,
  });
}
