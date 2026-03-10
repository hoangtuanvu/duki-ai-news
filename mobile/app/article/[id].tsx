import React, { useState } from 'react';
import { View, Text, ScrollView, StyleSheet, Pressable, ActivityIndicator, Linking } from 'react-native';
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
import { ChevronLeft, Globe, ExternalLink, AlertCircle, RefreshCw } from 'lucide-react-native';

type ViewMode = 'summary' | 'original';

export default function ArticleDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { colors } = useTheme();
  const [angle, setAngle] = useState<SummaryAngle>('summary');
  const [viewMode, setViewMode] = useState<ViewMode>('summary');

  const { data: article, isLoading, isError, refetch } = useQuery({
    queryKey: ['article', id],
    queryFn: () => articlesApi.get(id!),
    enabled: !!id,
  });

  const { data: summary, isLoading: summaryLoading } = useAngleSummary(
    id!,
    angle,
    !!id && viewMode === 'summary'
  );

  if (isLoading) {
    return (
      <View style={[styles.loader, { backgroundColor: colors.articleBg }]}>
        <ActivityIndicator color={colors.accent} size="large" />
      </View>
    );
  }

  if (isError || !article) {
    return (
      <SafeAreaView style={[styles.container, { backgroundColor: colors.articleBg }]} edges={['top']}>
        <Pressable onPress={() => router.back()} style={styles.backButton}>
          <ChevronLeft size={24} color={colors.textPrimary} />
        </Pressable>
        <View style={styles.errorContainer}>
          <AlertCircle size={40} color={colors.textMuted} />
          <Text style={[styles.errorTitle, { color: colors.textPrimary }]}>
            Couldn't load article
          </Text>
          <Text style={[styles.errorBody, { color: colors.textMuted }]}>
            There was a problem fetching this article. Check your connection and try again.
          </Text>
          <Pressable
            onPress={() => refetch()}
            style={[styles.retryButton, { backgroundColor: colors.accent }]}
          >
            <RefreshCw size={16} color="#FFFFFF" />
            <Text style={styles.retryText}>Try again</Text>
          </Pressable>
        </View>
      </SafeAreaView>
    );
  }

  const sourceUrl = article.canonical_url ?? article.url;

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.articleBg }]} edges={['top']}>
      {/* Back button */}
      <Pressable onPress={() => router.back()} style={styles.backButton}>
        <ChevronLeft size={24} color={colors.textPrimary} />
      </Pressable>

      <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollContent}>
        <View style={styles.headerSection}>
          <Text style={[NewsTypography.articleHeadline, { color: colors.textPrimary }]}>
            {article.title}
          </Text>
          <View style={styles.metaRow}>
            <Text style={[styles.sourceName, { color: colors.textMuted }]}>
              {article.source_name}
            </Text>
            {article.trust_score != null && (
              <TrustBadge score={article.trust_score} />
            )}
            <AIBadge />
          </View>
        </View>

        {/* View mode toggle: Summary / Original */}
        <View style={[styles.viewModeRow, { borderBottomColor: colors.border }]}>
          <Pressable
            onPress={() => setViewMode('summary')}
            style={[
              styles.viewModeTab,
              viewMode === 'summary' && { borderBottomColor: colors.accent, borderBottomWidth: 2 },
            ]}
          >
            <AIBadge />
            <Text style={[styles.viewModeLabel, { color: viewMode === 'summary' ? colors.accent : colors.textMuted }]}>
              Summary
            </Text>
          </Pressable>
          <Pressable
            onPress={() => setViewMode('original')}
            style={[
              styles.viewModeTab,
              viewMode === 'original' && { borderBottomColor: colors.accent, borderBottomWidth: 2 },
            ]}
          >
            <Globe size={14} color={viewMode === 'original' ? colors.accent : colors.textMuted} />
            <Text style={[styles.viewModeLabel, { color: viewMode === 'original' ? colors.accent : colors.textMuted }]}>
              Original
            </Text>
          </Pressable>
        </View>

        {viewMode === 'summary' ? (
          <>
            {/* Angle tabs */}
            <AngleTabs
              active={angle}
              onChange={setAngle}
              available={article.angles_available ?? []}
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
            {article.plaintext && (
              <View style={styles.bodySection}>
                <Text style={[NewsTypography.articleBody, { color: colors.textSecondary }]}>
                  {article.plaintext}
                </Text>
              </View>
            )}
          </>
        ) : (
          /* Original source panel — opens in system browser instead of an embeddable WebView,
             since most publishers block iframe/WebView embedding via X-Frame-Options / CSP. */
          <View style={[styles.originalPanel, { backgroundColor: colors.cardBg, borderColor: colors.border }]}>
            <View style={styles.originalUrlRow}>
              <Globe size={14} color={colors.textMuted} style={styles.originalUrlIcon} />
              <Text
                style={[styles.originalUrl, { color: colors.textMuted }]}
                numberOfLines={1}
                ellipsizeMode="middle"
              >
                {sourceUrl}
              </Text>
            </View>
            <Pressable
              onPress={() => Linking.openURL(sourceUrl)}
              style={[styles.openSourceButton, { backgroundColor: colors.accent }]}
            >
              <ExternalLink size={16} color="#FFFFFF" />
              <Text style={styles.openSourceText}>Open source</Text>
            </Pressable>
            <Text style={[styles.originalNote, { color: colors.textMuted }]}>
              This publisher doesn't allow in-app previews. The article will open in your browser.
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
  // View mode toggle
  viewModeRow: {
    flexDirection: 'row',
    borderBottomWidth: 1,
    marginBottom: 12,
    paddingHorizontal: 16,
  },
  viewModeTab: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 10,
    marginRight: 24,
    borderBottomWidth: 2,
    borderBottomColor: 'transparent',
  },
  viewModeLabel: { fontSize: 14, fontWeight: '600' },
  // Summary mode
  summaryPanel: {
    marginHorizontal: 16,
    padding: 16,
    borderRadius: 12,
    borderWidth: 1,
    marginBottom: 16,
  },
  summaryText: { fontSize: 15, lineHeight: 22 },
  bodySection: { paddingHorizontal: 16 },
  // Original mode
  originalPanel: {
    marginHorizontal: 16,
    padding: 16,
    borderRadius: 12,
    borderWidth: 1,
    gap: 16,
  },
  originalUrlRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  originalUrlIcon: { flexShrink: 0 },
  originalUrl: { flex: 1, fontSize: 12, fontFamily: 'monospace' },
  openSourceButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 12,
    borderRadius: 8,
  },
  openSourceText: { color: '#FFFFFF', fontSize: 15, fontWeight: '600' },
  originalNote: { fontSize: 12, lineHeight: 18, textAlign: 'center' },
  // Error state
  errorContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 32,
    gap: 12,
  },
  errorTitle: { fontSize: 18, fontWeight: '700', textAlign: 'center' },
  errorBody: { fontSize: 14, lineHeight: 20, textAlign: 'center' },
  retryButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 24,
    paddingVertical: 12,
    borderRadius: 8,
    marginTop: 8,
  },
  retryText: { color: '#FFFFFF', fontSize: 15, fontWeight: '600' },
});
