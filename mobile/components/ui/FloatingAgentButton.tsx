import React, { useEffect, useRef } from 'react';
import { TouchableOpacity, StyleSheet, Platform, Animated } from 'react-native';
import * as Haptics from 'expo-haptics';
import { Bot } from 'lucide-react-native';
import { useTheme } from '../../constants/ThemeContext';

interface Props {
  onPress: () => void;
}

export function FloatingAgentButton({ onPress }: Props) {
  const { colors } = useTheme();
  const pulseScale = useRef(new Animated.Value(1)).current;
  const pulseOpacity = useRef(new Animated.Value(0)).current;
  const pressScale = useRef(new Animated.Value(1)).current;

  // Run 4 discovery pulse cycles on mount, then stop
  useEffect(() => {
    Animated.loop(
      Animated.sequence([
        Animated.delay(600),
        Animated.parallel([
          Animated.timing(pulseScale, {
            toValue: 1.75,
            duration: 700,
            useNativeDriver: true,
          }),
          Animated.timing(pulseOpacity, {
            toValue: 0.32,
            duration: 200,
            useNativeDriver: true,
          }),
        ]),
        Animated.parallel([
          Animated.timing(pulseOpacity, {
            toValue: 0,
            duration: 500,
            useNativeDriver: true,
          }),
        ]),
        Animated.timing(pulseScale, {
          toValue: 1,
          duration: 0,
          useNativeDriver: true,
        }),
        Animated.delay(500),
      ]),
      { iterations: 4 }
    ).start();
  }, []);

  const handlePress = () => {
    // Spring press feedback
    Animated.sequence([
      Animated.timing(pressScale, {
        toValue: 0.88,
        duration: 80,
        useNativeDriver: true,
      }),
      Animated.spring(pressScale, {
        toValue: 1,
        useNativeDriver: true,
        tension: 280,
        friction: 16,
      }),
    ]).start();

    if (Platform.OS === 'ios') {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    } else {
      Haptics.selectionAsync();
    }
    onPress();
  };

  return (
    <TouchableOpacity
      onPress={handlePress}
      activeOpacity={0.85}
      style={styles.wrapper}
      accessibilityLabel="AI Agent"
      accessibilityRole="button"
      accessibilityHint="Open AI news assistant chat"
    >
      {/* Discovery pulse ring */}
      <Animated.View
        style={[
          styles.pulseRing,
          {
            backgroundColor: colors.accent,
            transform: [{ scale: pulseScale }],
            opacity: pulseOpacity,
          },
        ]}
        pointerEvents="none"
      />

      {/* Button body */}
      <Animated.View
        style={[
          styles.button,
          {
            backgroundColor: colors.accent,
            shadowColor: colors.accent,
            transform: [{ scale: pressScale }],
          },
        ]}
      >
        <Bot size={24} color="#FFFFFF" strokeWidth={2} />
      </Animated.View>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    position: 'absolute',
    bottom: 20,
    right: 20,
    width: 56,
    height: 56,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 20,
  },
  pulseRing: {
    position: 'absolute',
    width: 56,
    height: 56,
    borderRadius: 28,
  },
  button: {
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
    ...Platform.select({
      ios: {
        shadowOffset: { width: 0, height: 8 },
        shadowOpacity: 0.38,
        shadowRadius: 16,
      },
      android: {
        elevation: 12,
      },
    }),
  },
});
