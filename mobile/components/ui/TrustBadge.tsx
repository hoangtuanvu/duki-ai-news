import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Shield, ShieldAlert, ShieldCheck } from 'lucide-react-native';
import { useTheme } from '../../constants/ThemeContext';

interface TrustBadgeProps {
  score: number;
  size?: 'small' | 'default';
}

export function TrustBadge({ score, size = 'default' }: TrustBadgeProps) {
  const { colors } = useTheme();
  const { color, label, Icon } = getTrustLevel(score, colors);
  const isSmall = size === 'small';

  return (
    <View style={[styles.container, { backgroundColor: color + '18' }]}>
      <Icon size={isSmall ? 10 : 14} color={color} strokeWidth={2} />
      {!isSmall && (
        <Text style={[styles.text, { color }]}>{label}</Text>
      )}
    </View>
  );
}

function getTrustLevel(score: number, colors: { trustHigh: string; trustMid: string; trustLow: string }) {
  if (score >= 0.7) {
    return {
      color: colors.trustHigh,
      label: 'Trusted',
      Icon: ShieldCheck,
    };
  }
  if (score >= 0.4) {
    return {
      color: colors.trustMid,
      label: 'Moderate',
      Icon: Shield,
    };
  }
  return {
    color: colors.trustLow,
    label: 'Low Trust',
    Icon: ShieldAlert,
  };
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 3,
  },
  text: {
    fontSize: 11,
    fontWeight: '600',
  },
});
