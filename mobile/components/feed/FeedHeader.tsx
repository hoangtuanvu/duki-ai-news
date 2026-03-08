import React from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity } from 'react-native';
import { useTheme } from '../../constants/ThemeContext';
import { useFeedStore } from '../../store/feedStore';

interface FeedHeaderProps {
  unseenCount: number;
}

const TRUST_FILTERS = [
  { label: 'All', value: undefined },
  { label: 'High', value: 0.7 },
  { label: 'Mid', value: 0.4 },
] as const;

export function FeedHeader({ unseenCount }: FeedHeaderProps) {
  const { colors } = useTheme();
  const { trustFilter, setTrustFilter } = useFeedStore();

  return (
    <View style={[styles.container, { borderBottomColor: colors.border }]}>
      <View style={styles.titleRow}>
        <Text style={[styles.title, { color: colors.textPrimary }]}>Feed</Text>
        <View style={[styles.badge, { backgroundColor: colors.unseenDot }]}>
          <Text style={styles.badgeText}>{unseenCount}</Text>
        </View>
      </View>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.chips}
      >
        {TRUST_FILTERS.map((filter) => {
          const isActive =
            (filter.value === undefined && trustFilter === undefined) ||
            trustFilter === filter.value;
          return (
            <TouchableOpacity
              key={filter.label}
              onPress={() => setTrustFilter(filter.value)}
              style={[
                styles.chip,
                {
                  backgroundColor: isActive ? colors.accent : colors.cardBg,
                  borderColor: isActive ? colors.accent : colors.border,
                },
              ]}
            >
              <Text
                style={[
                  styles.chipText,
                  { color: isActive ? '#FFFFFF' : colors.textMuted },
                ]}
              >
                {filter.label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 10,
    borderBottomWidth: 1,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 10,
  },
  title: { fontSize: 26, fontWeight: '700' },
  badge: {
    borderRadius: 12,
    paddingHorizontal: 8,
    paddingVertical: 2,
    minWidth: 24,
    alignItems: 'center',
  },
  badgeText: { color: '#FFFFFF', fontSize: 12, fontWeight: '700' },
  chips: { gap: 8 },
  chip: {
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 20,
    borderWidth: 1,
  },
  chipText: { fontSize: 13, fontWeight: '500' },
});
