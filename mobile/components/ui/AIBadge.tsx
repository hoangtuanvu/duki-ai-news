import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Sparkles } from 'lucide-react-native';
import { useTheme } from '../../constants/ThemeContext';

interface AIBadgeProps {
  size?: 'small' | 'default';
}

export function AIBadge({ size = 'default' }: AIBadgeProps) {
  const { colors } = useTheme();
  const isSmall = size === 'small';

  return (
    <View style={[styles.container, { backgroundColor: colors.aiAccent + '18' }]}>
      <Sparkles
        size={isSmall ? 10 : 12}
        color={colors.aiAccent}
        strokeWidth={2}
      />
      <Text style={[styles.text, { color: colors.aiAccent }, isSmall && styles.textSmall]}>AI</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 3,
  },
  text: {
    fontSize: 11,
    fontWeight: '700',
  },
  textSmall: { fontSize: 9 },
});
