import React from 'react';
import { View, StyleSheet } from 'react-native';
import { useTheme } from '../../constants/ThemeContext';

export function UnseenDot() {
  const { colors } = useTheme();
  return <View style={[styles.dot, { backgroundColor: colors.unseenDot }]} />;
}

const styles = StyleSheet.create({
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    marginTop: 7,
  },
});
