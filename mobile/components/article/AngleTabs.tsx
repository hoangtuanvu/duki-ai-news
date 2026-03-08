import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet, ScrollView } from 'react-native';
import { useTheme } from '../../constants/ThemeContext';
import type { SummaryAngle } from '../../services/api';

const ANGLE_CONFIG: { key: SummaryAngle; label: string }[] = [
  { key: 'summary', label: 'Summary' },
  { key: 'context', label: 'Context' },
  { key: 'implications', label: 'Implications' },
  { key: 'counterpoint', label: 'Counterpoint' },
];

interface AngleTabsProps {
  active: SummaryAngle;
  onChange: (angle: SummaryAngle) => void;
  available?: string[];
}

export function AngleTabs({ active, onChange, available }: AngleTabsProps) {
  const { colors } = useTheme();

  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={styles.container}
      style={styles.scroll}
    >
      {ANGLE_CONFIG.map(({ key, label }) => {
        const isAvailable = !available || available.includes(key);
        const isActive = active === key;

        return (
          <TouchableOpacity
            key={key}
            onPress={() => isAvailable && onChange(key)}
            disabled={!isAvailable}
            style={[
              styles.tab,
              {
                backgroundColor: isActive ? colors.aiAccent : 'transparent',
                borderColor: isActive ? colors.aiAccent : colors.border,
                opacity: isAvailable ? 1 : 0.4,
              },
            ]}
          >
            <Text
              style={[
                styles.tabText,
                { color: isActive ? '#FFFFFF' : colors.textSecondary },
              ]}
            >
              {label}
            </Text>
          </TouchableOpacity>
        );
      })}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: { marginBottom: 12 },
  container: { paddingHorizontal: 16, gap: 8 },
  tab: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 20,
    borderWidth: 1,
  },
  tabText: { fontSize: 13, fontWeight: '600' },
});
