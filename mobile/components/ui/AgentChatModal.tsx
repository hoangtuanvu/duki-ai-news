import React, { useState, useRef, useEffect } from 'react';
import {
  Modal,
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
  ActivityIndicator,
  StyleSheet,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { X, Bot, Send, RotateCcw } from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import { useTheme } from '../../constants/ThemeContext';
import { agentApi } from '../../services/api';

interface Message {
  role: 'user' | 'assistant';
  content: string;
}

interface Props {
  visible: boolean;
  onClose: () => void;
}

const DEMO_PROMPTS = [
  "Summarize today's top news",
  "What's trending in tech?",
  'Explain recent global events',
];

const WELCOME_MESSAGE: Message = {
  role: 'assistant',
  content:
    "Hi! I'm your AI news assistant. Ask me to summarize articles, explore trends, or explain complex topics.",
};

export function AgentChatModal({ visible, onClose }: Props) {
  const { colors, isDark } = useTheme();
  const [messages, setMessages] = useState<Message[]>([WELCOME_MESSAGE]);
  const [input, setInput] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [sessionId, setSessionId] = useState<string | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const scrollRef = useRef<ScrollView>(null);

  // Reset chat when modal opens fresh
  useEffect(() => {
    if (visible) {
      setMessages([WELCOME_MESSAGE]);
      setSessionId(undefined);
      setError(null);
    }
  }, [visible]);

  const scrollToEnd = (animated = true) => {
    setTimeout(() => scrollRef.current?.scrollToEnd({ animated }), 100);
  };

  const sendMessage = async (text: string) => {
    const trimmed = text.trim();
    if (!trimmed || isLoading) return;

    setInput('');
    setError(null);
    setMessages((prev) => [...prev, { role: 'user', content: trimmed }]);
    setIsLoading(true);
    scrollToEnd();

    if (Platform.OS === 'ios') {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    }

    try {
      const result = await agentApi.chat(trimmed, sessionId);
      if (result.session_id) setSessionId(result.session_id);
      setMessages((prev) => [
        ...prev,
        { role: 'assistant', content: result.response },
      ]);
    } catch {
      setError('Something went wrong. Please try again.');
    } finally {
      setIsLoading(false);
      scrollToEnd();
    }
  };

  const handleReset = () => {
    setMessages([WELCOME_MESSAGE]);
    setSessionId(undefined);
    setError(null);
    if (Platform.OS === 'ios') {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    }
  };

  const bubbleBotBg = isDark ? colors.cardBg : '#F0EFFF';
  const bubbleBotBorderColor = colors.accent + '28';

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle={Platform.OS === 'ios' ? 'pageSheet' : 'fullScreen'}
      onRequestClose={onClose}
    >
      <SafeAreaView
        style={[styles.container, { backgroundColor: colors.bg }]}
        edges={['top', 'bottom']}
      >
        {/* ── Header ── */}
        <View style={[styles.header, { borderBottomColor: colors.border }]}>
          <View style={styles.headerLeft}>
            <View style={[styles.headerIconWrap, { backgroundColor: colors.accent + '18' }]}>
              <Bot size={18} color={colors.accent} strokeWidth={2.5} />
            </View>
            <View>
              <Text style={[styles.headerTitle, { color: colors.textPrimary }]}>
                AI Agent
              </Text>
              <Text style={[styles.headerSub, { color: colors.textMuted }]}>
                Powered by DukiNews
              </Text>
            </View>
          </View>
          <View style={styles.headerActions}>
            <TouchableOpacity
              onPress={handleReset}
              style={[styles.iconBtn, { backgroundColor: colors.inputBg }]}
              accessibilityLabel="New chat"
              accessibilityRole="button"
            >
              <RotateCcw size={14} color={colors.textSecondary} strokeWidth={2} />
            </TouchableOpacity>
            <TouchableOpacity
              onPress={onClose}
              style={[styles.iconBtn, { backgroundColor: colors.inputBg }]}
              accessibilityLabel="Close"
              accessibilityRole="button"
            >
              <X size={16} color={colors.textSecondary} strokeWidth={2} />
            </TouchableOpacity>
          </View>
        </View>

        {/* ── Chat area + input ── */}
        <KeyboardAvoidingView
          style={styles.flex}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <ScrollView
            ref={scrollRef}
            style={styles.flex}
            contentContainerStyle={styles.messagesContent}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
          >
            {messages.map((msg, i) => (
              <View
                key={i}
                style={[
                  styles.messageRow,
                  msg.role === 'user' ? styles.messageRowUser : null,
                ]}
              >
                {msg.role === 'assistant' && (
                  <View
                    style={[
                      styles.avatarSmall,
                      { backgroundColor: colors.accent + '18' },
                    ]}
                  >
                    <Bot size={12} color={colors.accent} strokeWidth={2.5} />
                  </View>
                )}
                <View
                  style={[
                    styles.bubble,
                    msg.role === 'user'
                      ? [styles.bubbleUser, { backgroundColor: colors.accent }]
                      : [
                          styles.bubbleBot,
                          {
                            backgroundColor: bubbleBotBg,
                            borderColor: bubbleBotBorderColor,
                          },
                        ],
                  ]}
                >
                  <Text
                    style={[
                      styles.bubbleText,
                      {
                        color:
                          msg.role === 'user' ? '#FFFFFF' : colors.textPrimary,
                      },
                    ]}
                  >
                    {msg.content}
                  </Text>
                </View>
              </View>
            ))}

            {/* Loading indicator */}
            {isLoading && (
              <View style={[styles.messageRow]}>
                <View
                  style={[
                    styles.avatarSmall,
                    { backgroundColor: colors.accent + '18' },
                  ]}
                >
                  <Bot size={12} color={colors.accent} strokeWidth={2.5} />
                </View>
                <View
                  style={[
                    styles.bubble,
                    styles.bubbleBot,
                    {
                      backgroundColor: bubbleBotBg,
                      borderColor: bubbleBotBorderColor,
                    },
                  ]}
                >
                  <ActivityIndicator size="small" color={colors.accent} />
                </View>
              </View>
            )}

            {/* Error state */}
            {error && (
              <Text style={[styles.errorText, { color: colors.textMuted }]}>
                {error}
              </Text>
            )}
          </ScrollView>

          {/* Demo prompts — shown when only welcome message exists */}
          {messages.length === 1 && !isLoading && (
            <View style={styles.prompts}>
              {DEMO_PROMPTS.map((p) => (
                <TouchableOpacity
                  key={p}
                  onPress={() => sendMessage(p)}
                  style={[
                    styles.promptChip,
                    {
                      backgroundColor: colors.accent + '12',
                      borderColor: colors.accent + '30',
                    },
                  ]}
                  activeOpacity={0.7}
                >
                  <Text style={[styles.promptText, { color: colors.accent }]}>
                    {p}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
          )}

          {/* ── Input bar ── */}
          <View
            style={[
              styles.inputWrapper,
              {
                backgroundColor: colors.cardBg,
                borderTopColor: colors.border,
              },
            ]}
          >
            <TextInput
              value={input}
              onChangeText={setInput}
              placeholder="Ask anything about the news…"
              placeholderTextColor={colors.textMuted}
              style={[
                styles.input,
                {
                  backgroundColor: colors.inputBg,
                  color: colors.textPrimary,
                  borderColor: colors.borderMed,
                },
              ]}
              multiline
              maxLength={500}
              returnKeyType="send"
              enablesReturnKeyAutomatically
              onSubmitEditing={() => sendMessage(input)}
            />
            <TouchableOpacity
              onPress={() => sendMessage(input)}
              disabled={!input.trim() || isLoading}
              style={[
                styles.sendBtn,
                {
                  backgroundColor:
                    input.trim() && !isLoading ? colors.accent : colors.inputBg,
                },
              ]}
              accessibilityLabel="Send message"
              accessibilityRole="button"
            >
              <Send
                size={16}
                color={input.trim() && !isLoading ? '#FFFFFF' : colors.textMuted}
                strokeWidth={2}
              />
            </TouchableOpacity>
          </View>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  flex: { flex: 1 },

  // Header
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  headerLeft: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  headerIconWrap: {
    width: 36,
    height: 36,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: { fontSize: 15, fontWeight: '700', letterSpacing: -0.3 },
  headerSub: { fontSize: 11, marginTop: 1 },
  headerActions: { flexDirection: 'row', gap: 8 },
  iconBtn: {
    width: 32,
    height: 32,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },

  // Messages
  messagesContent: { padding: 16, gap: 12, paddingBottom: 8 },
  messageRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
  },
  messageRowUser: { flexDirection: 'row-reverse' },
  avatarSmall: {
    width: 24,
    height: 24,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
    flexShrink: 0,
  },
  bubble: {
    maxWidth: '78%',
    paddingHorizontal: 13,
    paddingVertical: 10,
    borderRadius: 16,
  },
  bubbleUser: { borderBottomRightRadius: 4 },
  bubbleBot: { borderWidth: StyleSheet.hairlineWidth, borderBottomLeftRadius: 4 },
  bubbleText: { fontSize: 14, lineHeight: 21 },
  errorText: {
    textAlign: 'center',
    fontSize: 12,
    marginTop: 8,
    paddingHorizontal: 16,
  },

  // Prompts
  prompts: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  promptChip: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 20,
    borderWidth: 1,
  },
  promptText: { fontSize: 12, fontWeight: '500' },

  // Input
  inputWrapper: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  input: {
    flex: 1,
    borderRadius: 20,
    borderWidth: 1,
    paddingHorizontal: 16,
    paddingVertical: Platform.OS === 'ios' ? 11 : 9,
    fontSize: 14,
    maxHeight: 110,
    minHeight: 44,
  },
  sendBtn: {
    width: 44,
    height: 44,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
