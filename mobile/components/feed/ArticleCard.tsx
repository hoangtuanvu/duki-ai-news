import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { router } from 'expo-router';
import { useTheme } from '../../constants/ThemeContext';
import { NewsTypography, Shadows } from '../../constants/theme';
import { TrustBadge } from '../ui/TrustBadge';
import { AIBadge } from '../ui/AIBadge';
import { UnseenDot } from '../ui/UnseenDot';
import type { Article } from '../../services/api';

interface ArticleCardProps {
  article: Article;
  onMarkSeen: () => void;
}

export function ArticleCard({ article, onMarkSeen }: ArticleCardProps) {
  const { colors } = useTheme();

  const handlePress = () => {
    onMarkSeen();
    router.push(`/article/${article.id}`);
  };

  const timeAgo = getTimeAgo(article.published_at);

  return (
    <TouchableOpacity
      onPress={handlePress}
      activeOpacity={0.7}
      style={[styles.card, { backgroundColor: colors.cardBg, borderColor: colors.border }]}
    >
      {/* F-pattern: Left unseen dot + content */}
      <View style={styles.row}>
        <UnseenDot />
        <View style={styles.content}>
          {/* Line 1: Headline */}
          <Text
            style={[NewsTypography.feedHeadline, { color: colors.textPrimary }]}
            numberOfLines={2}
          >
            {article.title}
          </Text>

          {/* Line 2: Summary excerpt */}
          {article.summary_preview && (
            <Text
              style={[NewsTypography.feedSummary, { color: colors.textSecondary, marginTop: 6 }]}
              numberOfLines={2}
            >
              {article.summary_preview}
            </Text>
          )}

          {/* Line 3: Meta row - source, time, trust, AI */}
          <View style={styles.metaRow}>
            <Text style={[styles.source, { color: colors.textMuted }]}>
              {article.source_name}
            </Text>
            <Text style={[styles.dot, { color: colors.textMuted }]}>·</Text>
            <Text style={[styles.time, { color: colors.textMuted }]}>{timeAgo}</Text>
            {article.trust_score != null && (
              <TrustBadge score={article.trust_score} size="small" />
            )}
            <AIBadge size="small" />
          </View>
        </View>
      </View>
    </TouchableOpacity>
  );
}

function getTimeAgo(dateString?: string): string {
  if (!dateString) return '';
  const diff = Date.now() - new Date(dateString).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 60) return `${mins}m`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h`;
  const days = Math.floor(hours / 24);
  return `${days}d`;
}

const styles = StyleSheet.create({
  card: {
    marginHorizontal: 12,
    marginVertical: 6,
    borderRadius: 12,
    borderWidth: 1,
    padding: 14,
    ...Shadows.card,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },
  content: { flex: 1 },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 8,
    flexWrap: 'wrap',
  },
  source: { fontSize: 12, fontWeight: '500' },
  dot: { fontSize: 12 },
  time: { fontSize: 12 },
});
