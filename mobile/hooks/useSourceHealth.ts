import { useQuery } from '@tanstack/react-query';
import { sourcesApi } from '../services/api';

export function useSourceHealth(sourceId: string, enabled: boolean = true) {
  return useQuery({
    queryKey: ['sourceHealth', sourceId],
    queryFn: () => sourcesApi.health(sourceId),
    enabled,
    staleTime: 5 * 60_000,
  });
}
