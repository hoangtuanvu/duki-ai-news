import React, { useMemo, useState } from 'react';
import { View, Text, StyleSheet, RefreshControl, ActivityIndicator } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { FlashList } from '@shopify/flash-list';
import { useTheme } from '../../constants/ThemeContext';
import { useUnseenFeed } from '../../hooks/useUnseenFeed';
import { useMarkSeen } from '../../hooks/useMarkSeen';
import { ArticleCard } from '../../components/feed/ArticleCard';
import { FeedHeader } from '../../components/feed/FeedHeader';
import { FloatingAgentButton } from '../../components/ui/FloatingAgentButton';
import { AgentChatModal } from '../../components/ui/AgentChatModal';
import type { Article } from '../../services/api';

export default function FeedScreen() {
  const { colors } = useTheme();
  const {
    data,
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
    isLoading,
    refetch,
    isRefetching,
  } = useUnseenFeed();
  const markSeen = useMarkSeen();
  const [agentVisible, setAgentVisible] = useState(false);

  const articles = useMemo(() => {
    if (!data?.pages) return [];
    return data.pages.flatMap((page) => page.articles);
  }, [data]);

  const totalUnseen = data?.pages?.[0]?.total_unseen ?? 0;

  const handleMarkSeen = (article: Article) => {
    markSeen.mutate({ id: article.id, url: article.url });
  };

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.articleBg }]} edges={['top']}>
      <FeedHeader unseenCount={totalUnseen} />

      <View style={styles.flex}>
        <FlashList
          data={articles}
          renderItem={({ item }) => (
            <ArticleCard
              article={item}
              onMarkSeen={() => handleMarkSeen(item)}
            />
          )}
          keyExtractor={(item) => item.id}
          onEndReached={() => {
            if (hasNextPage && !isFetchingNextPage) fetchNextPage();
          }}
          onEndReachedThreshold={0.3}
          estimatedItemSize={140}
          refreshControl={
            <RefreshControl
              refreshing={isRefetching}
              onRefresh={refetch}
              tintColor={colors.accent}
            />
          }
          ListFooterComponent={
            isFetchingNextPage ? (
              <View style={styles.footer}>
                <ActivityIndicator color={colors.accent} />
              </View>
            ) : null
          }
          ListEmptyComponent={
            !isLoading ? (
              <View style={styles.empty}>
                <Text style={[styles.emptyText, { color: colors.textMuted }]}>
                  You're all caught up! No unseen articles.
                </Text>
              </View>
            ) : null
          }
        />

        {/* Floating AI Agent button */}
        <FloatingAgentButton onPress={() => setAgentVisible(true)} />
      </View>

      <AgentChatModal visible={agentVisible} onClose={() => setAgentVisible(false)} />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  flex: { flex: 1 },
  empty: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingTop: 100,
    paddingHorizontal: 40,
  },
  emptyText: {
    fontSize: 16,
    textAlign: 'center',
    lineHeight: 24,
  },
  footer: {
    paddingVertical: 24,
    alignItems: 'center',
  },
});
