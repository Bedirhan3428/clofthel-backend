import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
} from 'react-native';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import Ionicons from '@expo/vector-icons/Ionicons';
import {
  COLORS,
  SPACING,
  FONT_WEIGHTS,
  BORDER_RADIUS,
} from '../constants/theme';

const CARD_WIDTH = 236;
const CARD_HEIGHT = 132;

function formatRemaining(currentTime, duration) {
  if (!currentTime || currentTime <= 5) return null;
  if (duration && duration > currentTime) {
    const minsLeft = Math.max(1, Math.round((duration - currentTime) / 60));
    return `${minsLeft} dk kaldı`;
  }
  const minsWatched = Math.floor(currentTime / 60);
  const secsWatched = Math.floor(currentTime % 60);
  return `${minsWatched}:${secsWatched < 10 ? '0' : ''}${secsWatched}`;
}

function ContinueCard({ item, onPress, onRemove }) {
  const imageSource = item.bannerImage || item.coverImage;
  const duration = item.duration > 0 ? item.duration : 1440; // fallback 24m anime ep
  const progressRatio = item.currentTime > 0
    ? Math.min(0.96, Math.max(0.06, item.currentTime / duration))
    : 0.08;
  const remainingText = formatRemaining(item.currentTime, item.duration);

  return (
    <TouchableOpacity
      style={styles.cardWrapper}
      activeOpacity={0.84}
      onPress={() => onPress && onPress(item)}
    >
      <View style={styles.card}>
        {imageSource ? (
          <Image
            source={{ uri: imageSource }}
            style={styles.cardImage}
            contentFit="cover"
            transition={200}
          />
        ) : (
          <View style={[styles.cardImage, styles.cardPlaceholder]}>
            <Ionicons name="film-outline" size={24} color={COLORS.textMuted} />
          </View>
        )}

        <LinearGradient
          colors={['rgba(10, 10, 12, 0.15)', 'rgba(10, 10, 12, 0.85)']}
          locations={[0.25, 1]}
          style={styles.gradient}
        />

        {/* Episode pill top-left */}
        <View style={styles.epBadge}>
          <Text style={styles.epBadgeText}>Bölüm {item.episodeNumber || 1}</Text>
        </View>

        {/* Subtle remove icon top-right */}
        {onRemove && (
          <TouchableOpacity
            style={styles.removeBtn}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            onPress={() => onRemove(item)}
            activeOpacity={0.7}
          >
            <Ionicons name="close" size={13} color="rgba(245, 245, 247, 0.8)" />
          </TouchableOpacity>
        )}

        {/* Play circle bottom-right */}
        <View style={styles.playCircle}>
          <Ionicons name="play" size={14} color={COLORS.bgPrimary} style={{ marginLeft: 1 }} />
        </View>

        {/* Remaining time bottom-left */}
        {remainingText && (
          <Text style={styles.remainingText}>{remainingText}</Text>
        )}

        {/* Progress track */}
        <View style={styles.progressTrack}>
          <View style={[styles.progressFill, { width: `${Math.round(progressRatio * 100)}%` }]} />
        </View>
      </View>

      <Text style={styles.cardTitle} numberOfLines={1}>
        {item.animeTitle}
      </Text>
      <Text style={styles.cardSubtitle} numberOfLines={1}>
        {item.episodeTitle || `${item.episodeNumber || 1}. Bölüm`}
      </Text>
    </TouchableOpacity>
  );
}

export default function ContinueWatchingRow({ data, onPress, onRemove }) {
  if (!data || data.length === 0) return null;

  return (
    <View style={styles.container}>
      <View style={styles.sectionHeader}>
        <Text style={styles.sectionTitle}>İzlemeye Devam Et</Text>
      </View>

      <FlatList
        data={data}
        keyExtractor={(item) => String(item.key || item.anilistId || item.animeId)}
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.listContent}
        renderItem={({ item }) => (
          <ContinueCard item={item} onPress={onPress} onRemove={onRemove} />
        )}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    marginBottom: SPACING.xxl + 2,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: SPACING.lg,
    marginBottom: SPACING.md,
  },
  sectionTitle: {
    color: COLORS.textPrimary,
    fontSize: 18,
    fontWeight: FONT_WEIGHTS.bold,
    letterSpacing: -0.3,
  },
  listContent: {
    paddingHorizontal: SPACING.lg,
    gap: SPACING.md,
  },
  cardWrapper: {
    width: CARD_WIDTH,
  },
  card: {
    width: CARD_WIDTH,
    height: CARD_HEIGHT,
    borderRadius: BORDER_RADIUS.md,
    overflow: 'hidden',
    backgroundColor: COLORS.bgCard,
    borderWidth: 1,
    borderColor: COLORS.border,
    position: 'relative',
  },
  cardImage: {
    width: '100%',
    height: '100%',
  },
  cardPlaceholder: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.bgElevated,
  },
  gradient: {
    ...StyleSheet.absoluteFillObject,
  },
  epBadge: {
    position: 'absolute',
    top: 8,
    left: 8,
    backgroundColor: 'rgba(10, 10, 12, 0.74)',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.10)',
  },
  epBadgeText: {
    color: COLORS.textPrimary,
    fontSize: 10,
    fontWeight: FONT_WEIGHTS.semibold,
  },
  removeBtn: {
    position: 'absolute',
    top: 8,
    right: 8,
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: 'rgba(10, 10, 12, 0.65)',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.10)',
  },
  playCircle: {
    position: 'absolute',
    bottom: 12,
    right: 10,
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: COLORS.textPrimary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  remainingText: {
    position: 'absolute',
    bottom: 12,
    left: 10,
    color: 'rgba(245, 245, 247, 0.85)',
    fontSize: 11,
    fontWeight: FONT_WEIGHTS.medium,
  },
  progressTrack: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    height: 3,
    backgroundColor: 'rgba(255, 255, 255, 0.18)',
  },
  progressFill: {
    height: '100%',
    backgroundColor: COLORS.accent,
  },
  cardTitle: {
    color: COLORS.textPrimary,
    fontSize: 13,
    fontWeight: FONT_WEIGHTS.semibold,
    marginTop: 8,
    letterSpacing: -0.1,
  },
  cardSubtitle: {
    color: COLORS.textMuted,
    fontSize: 11,
    marginTop: 2,
  },
});
