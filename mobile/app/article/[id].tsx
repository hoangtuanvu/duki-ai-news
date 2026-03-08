import React, { useState } from 'react';
import { View, Text, ScrollView, StyleSheet, Pressable, ActivityIndicator } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, router } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { useTheme } from '../../constants/ThemeContext';
import { NewsTypography } from '../../constants/theme';
import { articlesApi, type SummaryAngle } from '../../services/api';
import { useAngleSummary } from '../../hooks/useAngleSummary';
import { AngleTabs } from '../../components/article/AngleTabs';
import { TrustBadge } from '../../components/ui/TrustBadge';
import { AIBadge } from '../../components/ui/AIBadge';
import { ChevronLeft } from 'lucide-react-native';

export default function ArticleDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { colors } = useTheme();
  const [angle, setAngle] = useState<SummaryAngle>('summary');

  const { data: article, isLoading } = useQuery({
    queryKey: ['article', id],
    queryFn: () => articlesApi.get(id!),
    enabled: !!id,
  });

  const { data: summary, isLoading: summaryLoading } = useAngleSummary(
    id!,
    angle,
    !!id
  );

  if (isLoading) {
    return (
      <View style={[styles.loader, { backgroundColor: colors.articleBg }]}>
        <ActivityIndicator color={colors.accent} size="large" />
      </View>
    );
  }

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.articleBg }]} edges={['top']}>
      {/* Back button */}
      <Pressable onPress={() => router.back()} style={styles.backButton}>
        <ChevronLeft size={24} color={colors.textPrimary} />
      </Pressable>

      <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollContent}>
        <View style={styles.headerSection}>
          <Text style={[NewsTypography.articleHeadline, { color: colors.textPrimary }]}>
            {article?.title}
          </Text>
          <View style={styles.metaRow}>
            <Text style={[styles.sourceName, { color: colors.textMuted }]}>
              {article?.source_name}
            </Text>
            {article?.trust_score != null && (
              <TrustBadge score={article.trust_score} />
            )}
            <AIBadge />
          </View>
        </View>

        {/* Angle tabs */}
        <AngleTabs
          active={angle}
          onChange={setAngle}
          available={article?.angles_available ?? []}
        />

        {/* Summary */}
        <View style={[styles.summaryPanel, { backgroundColor: colors.cardBg, borderColor: colors.border }]}>
          {summaryLoading ? (
            <ActivityIndicator color={colors.accent} />
          ) : summary ? (
            <Text style={[styles.summaryText, { color: colors.textPrimary }]}>
              {summary.text}
            </Text>
          ) : (
            <Text style={[styles.summaryText, { color: colors.textMuted }]}>
              Summary not yet available for this angle.
            </Text>
          )}
        </View>

        {/* Article body */}
        {article?.plaintext && (
          <View style={styles.bodySection}>
            <Text style={[NewsTypography.articleBody, { color: colors.textSecondary }]}>
              {article.plaintext}
            </Text>
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  loader: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  backButton: { padding: 16 },
  scroll: { flex: 1 },
  scrollContent: { paddingBottom: 100 },
  headerSection: { paddingHorizontal: 16, paddingTop: 8, paddingBottom: 16 },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 12 },
  sourceName: { fontSize: 13, fontWeight: '500' },
  summaryPanel: {
    marginHorizontal: 16,
    padding: 16,
    borderRadius: 12,
    borderWidth: 1,
    marginBottom: 16,
  },
  summaryText: { fontSize: 15, lineHeight: 22 },
  bodySection: { paddingHorizontal: 16 },
});
