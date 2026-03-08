import { useQuery } from '@tanstack/react-query';
import { articlesApi, type SummaryAngle } from '../services/api';

export function useAngleSummary(articleId: string, angle: SummaryAngle, enabled: boolean) {
  return useQuery({
    queryKey: ['summary', articleId, angle],
    queryFn: () => articlesApi.getAngle(articleId, angle),
    enabled,
    staleTime: 10 * 60_000,
  });
}
