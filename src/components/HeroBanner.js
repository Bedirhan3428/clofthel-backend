import { Image } from 'expo-image';
import React, { useState, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Dimensions,
  ActivityIndicator,
  FlatList,
  Platform,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import Ionicons from '@expo/vector-icons/Ionicons';
import Animated, { FadeIn } from 'react-native-reanimated';
import AnimeTitleLogo from './AnimeTitleLogo';
import {
  COLORS,
  SPACING,
  FONT_SIZES,
  FONT_WEIGHTS,
  BORDER_RADIUS,
} from '../constants/theme';

const { width: SCREEN_WIDTH } = Dimensions.get('window');
const BANNER_HEIGHT = 470;

function SlideItem({ anime, onPress, isActive }) {
  const imageSource = anime.coverImage || anime.bannerImage;
  const genres = (anime.enrichedGenres || anime.genres || []).slice(0, 2);
  const anilistId = anime.anilist_id || anime.id;
  const displayTitle = anime.title_english || anime.title || anime.anime_title || '';

  const metaParts = [];
  if (anime.seasonYear > 0) metaParts.push(String(anime.seasonYear));
  if (anime.format) metaParts.push(anime.format === 'MOVIE' ? 'Film' : anime.format);
  if (genres.length > 0) metaParts.push(genres.join(', '));

  return (
    <View style={styles.slide}>
      {/* ── Background Artwork ─────────────────────── */}
      {imageSource ? (
        <Image
          source={{ uri: imageSource }}
          style={styles.posterImage}
          contentFit="cover"
          transition={300}
        />
      ) : (
        <View style={[styles.posterImage, styles.posterPlaceholder]} />
      )}

      {/* ── Top & Bottom Obsidian Vignette ─────────── */}
      <LinearGradient
        colors={[
          'rgba(10, 10, 12, 0.52)',
          'rgba(10, 10, 12, 0.08)',
          'rgba(10, 10, 12, 0.58)',
          'rgba(10, 10, 12, 0.94)',
          COLORS.bgPrimary,
        ]}
        locations={[0, 0.25, 0.58, 0.84, 1]}
        style={styles.gradient}
      />

      {/* ── Minimalist Content Overlay (Always mounted so logos never flicker/vanish on swipe) ── */}
      <View style={styles.contentOverlay}>
        {/* Official Anime ClearLogo (with clean typography fallback) */}
        <AnimeTitleLogo
          anilistId={anilistId}
          title={displayTitle}
          maxWidth={Math.min(SCREEN_WIDTH - 48, 280)}
          maxHeight={82}
          align="left"
          textStyle={styles.fallbackTitle}
          numberOfLines={2}
        />

        {/* Compact single-line metadata */}
        <View style={styles.metaRow}>
          {anime.averageScore > 0 && (
            <View style={styles.scoreInline}>
              <Ionicons name="star" size={12} color={COLORS.accent} />
              <Text style={styles.scoreText}>{(anime.averageScore / 10).toFixed(1)}</Text>
            </View>
          )}
          {anime.averageScore > 0 && metaParts.length > 0 && (
            <Text style={styles.metaDot}>·</Text>
          )}
          {metaParts.length > 0 && (
            <Text style={styles.metaText} numberOfLines={1}>
              {metaParts.join(' · ')}
            </Text>
          )}
        </View>

        {/* Subtle description snippet */}
        {anime.description ? (
          <Text style={styles.description} numberOfLines={2}>
            {anime.description.replace(/<[^>]+>/g, '').trim()}
          </Text>
        ) : null}

        {/* Clean monochrome CTA button */}
        <View style={styles.buttonRow}>
          <TouchableOpacity
            style={styles.watchButton}
            activeOpacity={0.85}
            onPress={() => onPress && onPress(anime)}
          >
            <Ionicons name="play" size={16} color={COLORS.bgPrimary} />
            <Text style={styles.watchButtonText}>İzle</Text>
          </TouchableOpacity>
        </View>
      </View>
    </View>
  );
}

export default function HeroBanner({ animes, onPress }) {
  const [activeIndex, setActiveIndex] = useState(0);

  const onScroll = useCallback(
    (event) => {
      const slideSize = event.nativeEvent.layoutMeasurement.width;
      if (slideSize <= 0) return;
      const roundIndex = Math.round(event.nativeEvent.contentOffset.x / slideSize);
      if (roundIndex !== activeIndex) {
        setActiveIndex(roundIndex);
      }
    },
    [activeIndex]
  );

  if (!animes || animes.length === 0) {
    return (
      <View style={[styles.container, styles.loadingContainer]}>
        <ActivityIndicator size="small" color={COLORS.textSecondary} />
      </View>
    );
  }

  const sliderAnimes = animes.slice(0, 5);

  return (
    <View style={styles.container}>
      <FlatList
        data={sliderAnimes}
        keyExtractor={(item) => item._id || item.id || `${item.anilist_id}`}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        decelerationRate="fast"
        snapToInterval={SCREEN_WIDTH}
        onScroll={onScroll}
        scrollEventThrottle={16}
        removeClippedSubviews={false}
        initialNumToRender={5}
        maxToRenderPerBatch={5}
        windowSize={5}
        renderItem={({ item, index }) => (
          <SlideItem anime={item} onPress={onPress} isActive={index === activeIndex} />
        )}
      />

      {/* Thin minimalist pagination bar */}
      {sliderAnimes.length > 1 && (
        <View style={styles.pagination}>
          {sliderAnimes.map((_, idx) => (
            <View
              key={idx}
              style={[
                styles.paginationDot,
                idx === activeIndex && styles.paginationDotActive,
              ]}
            />
          ))}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    width: SCREEN_WIDTH,
    height: BANNER_HEIGHT,
    position: 'relative',
    marginBottom: SPACING.md,
  },
  loadingContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.bgSecondary,
  },
  slide: {
    width: SCREEN_WIDTH,
    height: BANNER_HEIGHT,
    position: 'relative',
    backgroundColor: COLORS.bgPrimary,
  },
  posterImage: {
    width: '100%',
    height: '100%',
    position: 'absolute',
  },
  posterPlaceholder: {
    backgroundColor: COLORS.bgSecondary,
  },
  gradient: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: '100%',
  },
  contentOverlay: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    paddingHorizontal: SPACING.xl,
    paddingBottom: 34,
  },
  fallbackTitle: {
    color: COLORS.textPrimary,
    fontSize: 28,
    fontWeight: FONT_WEIGHTS.heavy,
    lineHeight: 33,
    letterSpacing: -0.7,
    marginBottom: 6,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: SPACING.sm,
  },
  scoreInline: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  scoreText: {
    color: COLORS.textPrimary,
    fontSize: FONT_SIZES.small,
    fontWeight: FONT_WEIGHTS.bold,
  },
  metaDot: {
    color: COLORS.textMuted,
    fontSize: FONT_SIZES.small,
  },
  metaText: {
    color: COLORS.textSecondary,
    fontSize: FONT_SIZES.small,
    fontWeight: FONT_WEIGHTS.medium,
    flexShrink: 1,
  },
  description: {
    color: 'rgba(245, 245, 247, 0.72)',
    fontSize: 13,
    lineHeight: 19,
    marginBottom: SPACING.lg,
  },
  buttonRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  watchButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: COLORS.textPrimary,
    paddingVertical: 11,
    paddingHorizontal: 26,
    borderRadius: BORDER_RADIUS.pill,
  },
  watchButtonText: {
    color: COLORS.bgPrimary,
    fontSize: 14,
    fontWeight: FONT_WEIGHTS.bold,
    letterSpacing: 0.1,
  },
  pagination: {
    position: 'absolute',
    bottom: 10,
    left: 0,
    right: 0,
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 5,
  },
  paginationDot: {
    width: 5,
    height: 3,
    borderRadius: 2,
    backgroundColor: 'rgba(255, 255, 255, 0.28)',
  },
  paginationDotActive: {
    width: 18,
    height: 3,
    borderRadius: 2,
    backgroundColor: COLORS.textPrimary,
  },
});
