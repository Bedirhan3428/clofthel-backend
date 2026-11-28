import React, { useState, useRef, useCallback, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  FlatList,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  StatusBar,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Image } from 'expo-image';
import Ionicons from '@expo/vector-icons/Ionicons';
import { COLORS, SPACING, FONT_WEIGHTS, BORDER_RADIUS } from '../constants/theme';
import { sendAiChatMessage, getAiQuotaApi } from '../services/api';

const QUICK_PROMPTS = [
  'Canım sıkkın, beni toparlayacak bir anime',
  'Karanlık ve ters köşeli bir şey öner',
  'Hem komik hem romantik bir seri',
  'Kısa ama unutulmaz bir anime',
];

function parseAssistantSegments(text, animes = []) {
  const segments = [];
  const regex = /\[\[ANIME_CARD:(\d+)\]\]/g;
  let lastIndex = 0;
  let match;

  while ((match = regex.exec(text)) !== null) {
    const before = text.slice(lastIndex, match.index).trim();
    if (before) {
      segments.push({ type: 'text', content: before });
    }
    const cardIdx = Number(match[1]);
    if (animes[cardIdx]) {
      segments.push({ type: 'anime', anime: animes[cardIdx] });
    }
    lastIndex = match.index + match[0].length;
  }

  const after = text.slice(lastIndex).trim();
  if (after) {
    segments.push({ type: 'text', content: after });
  }

  return segments;
}

export default function AiRecommendationScreen({ navigation }) {
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState('');
  const [isTyping, setIsTyping] = useState(false);
  const [quota, setQuota] = useState(null);
  const listRef = useRef(null);

  useEffect(() => {
    getAiQuotaApi().then((q) => {
      if (q) setQuota(q);
    });
  }, []);

  const isQuotaExhausted = quota !== null && quota.remainingCredits <= 0;

  const scrollToBottom = useCallback(() => {
    setTimeout(() => {
      listRef.current?.scrollToEnd({ animated: true });
    }, 80);
  }, []);

  const handleSend = useCallback(
    async (overrideText) => {
      const text = String(overrideText ?? input).trim();
      if (!text || isTyping) return;

      const userMsg = {
        id: `u_${Date.now()}`,
        role: 'user',
        content: text,
      };

      const nextHistory = [...messages, userMsg];
      setMessages(nextHistory);
      setInput('');
      setIsTyping(true);
      scrollToBottom();

      // Build clean LLM history (replace card tags with anime titles so follow-up questions keep context)
      const apiHistory = nextHistory.slice(-10).map((m) => {
        if (m.role === 'assistant' && m.animes?.length) {
          const plain = m.content.replace(/\[\[ANIME_CARD:(\d+)\]\]/g, (_, i) => {
            const a = m.animes[Number(i)];
            return a ? `[[ANIME:${a.title}]]` : '';
          });
          return { role: 'assistant', content: plain };
        }
        return { role: m.role, content: m.content };
      });

      const res = await sendAiChatMessage(apiHistory);
      setIsTyping(false);

      if (res?.quota) {
        setQuota(res.quota);
      }

      if (res && res.success && res.reply) {
        const botMsg = {
          id: `a_${Date.now()}`,
          role: 'assistant',
          content: res.reply,
          animes: Array.isArray(res.animes) ? res.animes : [],
        };
        setMessages((prev) => [...prev, botMsg]);
      } else {
        const errMsg = {
          id: `e_${Date.now()}`,
          role: 'assistant',
          content: res?.error || 'Şu an yanıt veremedim, tekrar dene.',
          animes: [],
          isError: true,
        };
        setMessages((prev) => [...prev, errMsg]);
      }
      scrollToBottom();
    },
    [input, isTyping, messages, scrollToBottom]
  );

  const handleClearChat = () => {
    setMessages([]);
    setInput('');
  };

  const openAnime = useCallback(
    (anime) => {
      if (!anime) return;
      navigation.navigate('AnimeDetail', { anime });
    },
    [navigation]
  );

  const renderInlineAnimeCard = (anime, key) => {
    const score = anime.averageScore ? (anime.averageScore / 10).toFixed(1) : null;
    const cover = anime.coverImage || anime.cover_image;
    return (
      <TouchableOpacity
        key={key}
        style={styles.inlineAnimeCard}
        activeOpacity={0.85}
        onPress={() => openAnime(anime)}
      >
        <View style={styles.inlineCoverWrap}>
          {cover ? (
            <Image
              source={{ uri: cover }}
              style={styles.inlineCover}
              contentFit="cover"
              cachePolicy="memory-disk"
            />
          ) : (
            <View style={styles.inlineCoverFallback}>
              <Ionicons name="film-outline" size={20} color={COLORS.textMuted} />
            </View>
          )}
        </View>

        <View style={styles.inlineAnimeInfo}>
          <Text style={styles.inlineAnimeTitle} numberOfLines={2}>
            {anime.title}
          </Text>
          <View style={styles.inlineMetaRow}>
            {score && (
              <View style={styles.inlineScore}>
                <Ionicons name="star" size={11} color={COLORS.accent} />
                <Text style={styles.inlineScoreText}>{score}</Text>
              </View>
            )}
            <Text style={styles.inlineMetaText} numberOfLines={1}>
              {anime.format || 'TV'}
              {anime.episodes ? ` · ${anime.episodes} Bölüm` : ''}
            </Text>
          </View>
        </View>

        <TouchableOpacity
          style={styles.watchPillBtn}
          activeOpacity={0.85}
          onPress={() => openAnime(anime)}
        >
          <Ionicons name="play" size={11} color={COLORS.bgPrimary} />
          <Text style={styles.watchPillText}>İzle</Text>
        </TouchableOpacity>
      </TouchableOpacity>
    );
  };

  const renderMessage = ({ item }) => {
    if (item.role === 'user') {
      return (
        <View style={styles.userRow}>
          <View style={styles.userBubble}>
            <Text style={styles.userText}>{item.content}</Text>
          </View>
        </View>
      );
    }

    const segments = parseAssistantSegments(item.content, item.animes || []);

    return (
      <View style={styles.botRow}>
        <View style={styles.botAvatar}>
          <Ionicons name="sparkles" size={14} color={COLORS.accent} />
        </View>
        <View style={styles.botContentWrap}>
          {segments.map((seg, idx) => {
            if (seg.type === 'anime') {
              return renderInlineAnimeCard(seg.anime, `${item.id}_card_${idx}`);
            }
            return (
              <Text
                key={`${item.id}_txt_${idx}`}
                style={[styles.botText, item.isError && styles.botErrorText]}
              >
                {seg.content.replace(/\*\*/g, '')}
              </Text>
            );
          })}
        </View>
      </View>
    );
  };

  return (
    <SafeAreaView style={styles.container} edges={['top', 'bottom', 'left', 'right']}>
      <StatusBar barStyle="light-content" backgroundColor={COLORS.bgPrimary} />

      {/* ── Header ──────────────────────────────────────── */}
      <View style={styles.header}>
        <TouchableOpacity
          style={styles.circleBtn}
          activeOpacity={0.7}
          onPress={() => navigation.goBack()}
        >
          <Ionicons name="chevron-back" size={22} color={COLORS.textPrimary} />
        </TouchableOpacity>

        <View style={styles.headerCenter}>
          <Ionicons name="sparkles" size={15} color={COLORS.accent} />
          <Text style={styles.headerTitle}>Clofthel AI</Text>
        </View>

        <View style={styles.headerRight}>
          {quota && (
            <View style={[styles.creditPill, isQuotaExhausted && styles.creditPillEmpty]}>
              <Ionicons
                name="flash"
                size={12}
                color={isQuotaExhausted ? COLORS.error : COLORS.accent}
              />
              <Text style={[styles.creditText, isQuotaExhausted && styles.creditTextEmpty]}>
                {quota.remainingCredits}/{quota.totalCredits}
              </Text>
            </View>
          )}
          {messages.length > 0 && (
            <TouchableOpacity
              style={styles.circleBtn}
              activeOpacity={0.7}
              onPress={handleClearChat}
            >
              <Ionicons name="trash-outline" size={18} color={COLORS.textSecondary} />
            </TouchableOpacity>
          )}
        </View>
      </View>

      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        keyboardVerticalOffset={Platform.OS === 'ios' ? 4 : 0}
      >
        {messages.length === 0 ? (
          <View style={styles.emptyWrap}>
            <View style={styles.emptyIcon}>
              <Ionicons name="sparkles" size={28} color={COLORS.accent} />
            </View>
            <Text style={styles.emptyHeading}>Ne izlemek istersin?</Text>

            <View style={styles.chipsWrap}>
              {QUICK_PROMPTS.map((q) => (
                <TouchableOpacity
                  key={q}
                  style={styles.chip}
                  activeOpacity={0.75}
                  onPress={() => handleSend(q)}
                >
                  <Text style={styles.chipText}>{q}</Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>
        ) : (
          <FlatList
            ref={listRef}
            data={messages}
            keyExtractor={(item) => item.id}
            renderItem={renderMessage}
            contentContainerStyle={styles.chatList}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            onContentSizeChange={scrollToBottom}
            ListFooterComponent={
              isTyping ? (
                <View style={styles.botRow}>
                  <View style={styles.botAvatar}>
                    <Ionicons name="sparkles" size={14} color={COLORS.accent} />
                  </View>
                  <View style={styles.typingPill}>
                    <ActivityIndicator size="small" color={COLORS.accent} />
                    <Text style={styles.typingText}>Düşünüyor...</Text>
                  </View>
                </View>
              ) : null
            }
          />
        )}

        {/* ── Input Bar ─────────────────────────────────── */}
        <View style={styles.inputBar}>
          <TextInput
            style={[styles.input, isQuotaExhausted && { opacity: 0.5 }]}
            placeholder={
              isQuotaExhausted
                ? 'Aylık AI kredin doldu'
                : 'Bir şey yaz veya ruh halini anlat...'
            }
            placeholderTextColor={COLORS.textMuted}
            value={input}
            onChangeText={setInput}
            editable={!isQuotaExhausted}
            multiline
            maxLength={500}
            returnKeyType="send"
            onSubmitEditing={() => handleSend()}
          />
          <TouchableOpacity
            style={[
              styles.sendBtn,
              (!input.trim() || isTyping || isQuotaExhausted) && styles.sendBtnDisabled,
            ]}
            activeOpacity={0.85}
            onPress={() => handleSend()}
            disabled={!input.trim() || isTyping || isQuotaExhausted}
          >
            <Ionicons name="arrow-up" size={20} color={COLORS.bgPrimary} />
          </TouchableOpacity>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.bgPrimary,
  },
  flex: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: SPACING.lg,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: COLORS.divider,
  },
  circleBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: COLORS.bgSecondary,
    borderWidth: 1,
    borderColor: COLORS.border,
    justifyContent: 'center',
    alignItems: 'center',
  },
  headerCenter: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  headerTitle: {
    color: COLORS.textPrimary,
    fontSize: 16.5,
    fontWeight: FONT_WEIGHTS.bold,
    letterSpacing: -0.3,
  },
  headerRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  creditPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: BORDER_RADIUS.pill,
    backgroundColor: COLORS.bgSecondary,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  creditPillEmpty: {
    borderColor: 'rgba(239, 68, 68, 0.35)',
    backgroundColor: 'rgba(239, 68, 68, 0.10)',
  },
  creditText: {
    color: COLORS.textPrimary,
    fontSize: 12,
    fontWeight: FONT_WEIGHTS.bold,
  },
  creditTextEmpty: {
    color: COLORS.error,
  },

  // ── Empty State ───────────────────────────────────────
  emptyWrap: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: SPACING.xxl,
  },
  emptyIcon: {
    width: 58,
    height: 58,
    borderRadius: 29,
    backgroundColor: COLORS.accentGlowSubtle,
    borderWidth: 1,
    borderColor: COLORS.borderAccent,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 18,
  },
  emptyHeading: {
    color: COLORS.textPrimary,
    fontSize: 24,
    fontWeight: FONT_WEIGHTS.heavy,
    letterSpacing: -0.5,
    marginBottom: 24,
  },
  chipsWrap: {
    width: '100%',
    gap: 9,
  },
  chip: {
    backgroundColor: COLORS.bgSecondary,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: BORDER_RADIUS.lg,
    paddingHorizontal: 16,
    paddingVertical: 13,
  },
  chipText: {
    color: COLORS.textSecondary,
    fontSize: 13.5,
    fontWeight: FONT_WEIGHTS.medium,
  },

  // ── Chat Messages ─────────────────────────────────────
  chatList: {
    paddingHorizontal: SPACING.lg,
    paddingTop: 18,
    paddingBottom: 16,
    gap: 18,
  },
  userRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
  },
  userBubble: {
    maxWidth: '82%',
    backgroundColor: COLORS.bgElevated,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.10)',
    borderRadius: 18,
    borderBottomRightRadius: 4,
    paddingHorizontal: 15,
    paddingVertical: 11,
  },
  userText: {
    color: COLORS.textPrimary,
    fontSize: 14.5,
    lineHeight: 21,
  },
  botRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },
  botAvatar: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: COLORS.accentGlowSubtle,
    borderWidth: 1,
    borderColor: COLORS.borderAccent,
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: 2,
  },
  botContentWrap: {
    flex: 1,
    gap: 10,
  },
  botText: {
    color: COLORS.textPrimary,
    fontSize: 14.5,
    lineHeight: 22,
  },
  botErrorText: {
    color: COLORS.error,
  },

  // ── Inline Anime Card inside Chat ─────────────────────
  inlineAnimeCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.bgSecondary,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: BORDER_RADIUS.lg,
    padding: 9,
    gap: 11,
  },
  inlineCoverWrap: {
    width: 52,
    height: 74,
    borderRadius: BORDER_RADIUS.sm,
    overflow: 'hidden',
    backgroundColor: COLORS.bgCard,
  },
  inlineCover: {
    width: '100%',
    height: '100%',
  },
  inlineCoverFallback: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  inlineAnimeInfo: {
    flex: 1,
    gap: 5,
  },
  inlineAnimeTitle: {
    color: COLORS.textPrimary,
    fontSize: 14,
    fontWeight: FONT_WEIGHTS.bold,
    lineHeight: 19,
  },
  inlineMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  inlineScore: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
  },
  inlineScoreText: {
    color: COLORS.textPrimary,
    fontSize: 12,
    fontWeight: FONT_WEIGHTS.semibold,
  },
  inlineMetaText: {
    color: COLORS.textSecondary,
    fontSize: 12,
    flexShrink: 1,
  },
  watchPillBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: COLORS.textPrimary,
    paddingHorizontal: 13,
    paddingVertical: 8,
    borderRadius: BORDER_RADIUS.pill,
  },
  watchPillText: {
    color: COLORS.bgPrimary,
    fontSize: 12.5,
    fontWeight: FONT_WEIGHTS.bold,
  },

  // ── Typing Indicator ──────────────────────────────────
  typingPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: COLORS.bgSecondary,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: BORDER_RADIUS.pill,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  typingText: {
    color: COLORS.textSecondary,
    fontSize: 13,
  },

  // ── Input Bar ─────────────────────────────────────────
  inputBar: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    paddingHorizontal: SPACING.md,
    paddingVertical: 10,
    gap: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: COLORS.divider,
    backgroundColor: COLORS.bgPrimary,
  },
  input: {
    flex: 1,
    backgroundColor: COLORS.bgSecondary,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 22,
    paddingHorizontal: 16,
    paddingTop: 11,
    paddingBottom: 11,
    color: COLORS.textPrimary,
    fontSize: 14.5,
    maxHeight: 110,
  },
  sendBtn: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: COLORS.textPrimary,
    justifyContent: 'center',
    alignItems: 'center',
  },
  sendBtnDisabled: {
    opacity: 0.3,
  },
});
