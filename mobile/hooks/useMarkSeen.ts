import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Platform } from 'react-native';
import { articlesApi, type UnseenResponse } from '../services/api';
import { useSeenStore } from '../store/seenStore';

export function useMarkSeen() {
  const queryClient = useQueryClient();
  const addSeen = useSeenStore((s) => s.addSeen);

  return useMutation({
    mutationFn: ({ id, url }: { id: string; url: string }) =>
      articlesApi.markSeen(id, { method: 'app', device: Platform.OS }),

    onMutate: async ({ id, url }) => {
      await queryClient.cancelQueries({ queryKey: ['articles', 'unseen'] });
      addSeen(id, url);

      const prev = queryClient.getQueryData(['articles', 'unseen']);
      queryClient.setQueryData(['articles', 'unseen'], (old: any) => {
        if (!old?.pages) return old;
        return {
          ...old,
          pages: old.pages.map((page: UnseenResponse) => ({
            ...page,
            articles: page.articles.filter((a) => a.id !== id),
            total_unseen: page.total_unseen - 1,
          })),
        };
      });
      return { prev };
    },

    onError: (_err, _vars, ctx) => {
      if (ctx?.prev) {
        queryClient.setQueryData(['articles', 'unseen'], ctx.prev);
      }
    },
  });
}
