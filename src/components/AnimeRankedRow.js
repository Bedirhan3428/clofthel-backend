import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  ActivityIndicator,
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

const POSTER_WIDTH = 122;
const POSTER_HEIGHT = 182;

function RankedCard({ item, rank, onPress }) {
  const imageSource = item.coverImage || item.bannerImage;

  return (
    <TouchableOpacity
      style={styles.itemWrapper}
      activeOpacity={0.84}
      onPress={() => onPress && onPress(item)}
    >
      <View style={styles.cardRow}>
        {/* Minimalist typographic rank numeral */}
        <View style={styles.rankColumn}>
          <Text style={[styles.rankNumber, rank >= 10 && styles.rankNumberDouble]}>
            {rank}
          </Text>
        </View>

        <View style={styles.posterCard}>
          {imageSource ? (
            <Image
              source={{ uri: imageSource }}
              style={styles.posterImage}
              contentFit="cover"
              transition={200}
            />
          ) : (
            <View style={[styles.posterImage, styles.placeholder]}>
              <Ionicons name="film-outline" size={24} color={COLORS.textMuted} />
            </View>
          )}

          <LinearGradient
            colors={['transparent', 'rgba(10, 10, 12, 0.72)']}
            style={styles.posterGradient}
          />

          {item.averageScore > 0 && (
            <View style={styles.scoreBadge}>
              <Ionicons name="star" size={9} color={COLORS.accent} />
              <Text style={styles.scoreText}>{(item.averageScore / 10).toFixed(1)}</Text>
            </View>
          )}
        </View>
      </View>

      <Text style={styles.cardTitle} numberOfLines={1}>
        {item.title_english || item.title || item.anime_title}
      </Text>
      {(item.enrichedGenres || item.genres || []).length > 0 && (
        <Text style={styles.cardGenre} numberOfLines={1}>
          {(item.enrichedGenres || item.genres).slice(0, 2).join(' · ')}
        </Text>
      )}
    </TouchableOpacity>
  );
}

export default function AnimeRankedRow({ title, data, loading, onAnimePress, onSeeAll }) {
  if (loading) {
    return (
      <View style={styles.container}>
        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle}>{title}</Text>
        </View>
        <View style={styles.loadingRow}>
          <ActivityIndicator size="small" color={COLORS.textSecondary} />
        </View>
      </View>
    );
  }

  if (!data || data.length === 0) return null;

  return (
    <View style={styles.container}>
      <View style={styles.sectionHeader}>
        <Text style={styles.sectionTitle}>{title}</Text>
        {onSeeAll && (
          <TouchableOpacity activeOpacity={0.7} style={styles.seeAllButton} onPress={onSeeAll}>
            <Text style={styles.seeAllText}>Tümü</Text>
            <Ionicons name="chevron-forward" size={14} color={COLORS.textSecondary} />
          </TouchableOpacity>
        )}
      </View>

      <FlatList
        data={data.slice(0, 10)}
        keyExtractor={(item, idx) => item._id || item.id || `${item.anilist_id || idx}`}
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.listContent}
        removeClippedSubviews={true}
        initialNumToRender={4}
        maxToRenderPerBatch={4}
        windowSize={3}
        renderItem={({ item, index }) => (
          <RankedCard item={item} rank={index + 1} onPress={onAnimePress} />
        )}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    marginBottom: SPACING.xxl + 4,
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
  seeAllButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  seeAllText: {
    color: COLORS.textSecondary,
    fontSize: 13,
    fontWeight: FONT_WEIGHTS.medium,
  },
  listContent: {
    paddingHorizontal: SPACING.lg,
    gap: 14,
  },
  itemWrapper: {
    width: POSTER_WIDTH + 28,
  },
  cardRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
  },
  rankColumn: {
    width: 34,
    justifyContent: 'flex-end',
    alignItems: 'flex-end',
    marginRight: -6,
    zIndex: 2,
    paddingBottom: 2,
  },
  rankNumber: {
    color: 'rgba(245, 245, 247, 0.22)',
    fontSize: 54,
    fontWeight: '900',
    lineHeight: 54,
    letterSpacing: -3,
  },
  rankNumberDouble: {
    fontSize: 40,
    lineHeight: 44,
    letterSpacing: -2.5,
  },
  posterCard: {
    width: POSTER_WIDTH,
    height: POSTER_HEIGHT,
    borderRadius: BORDER_RADIUS.md,
    overflow: 'hidden',
    backgroundColor: COLORS.bgCard,
    borderWidth: 1,
    borderColor: COLORS.border,
    position: 'relative',
  },
  posterImage: {
    width: '100%',
    height: '100%',
  },
  placeholder: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.bgElevated,
  },
  posterGradient: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    height: '32%',
  },
  scoreBadge: {
    position: 'absolute',
    top: 7,
    right: 7,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: 'rgba(10, 10, 12, 0.72)',
    paddingHorizontal: 6,
    paddingVertical: 3,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.08)',
  },
  scoreText: {
    color: COLORS.textPrimary,
    fontSize: 10,
    fontWeight: FONT_WEIGHTS.bold,
  },
  cardTitle: {
    color: COLORS.textPrimary,
    fontSize: 13,
    fontWeight: FONT_WEIGHTS.semibold,
    marginTop: 8,
    marginLeft: 28,
    letterSpacing: -0.1,
  },
  cardGenre: {
    color: COLORS.textMuted,
    fontSize: 11,
    marginTop: 2,
    marginLeft: 28,
  },
  loadingRow: {
    height: POSTER_HEIGHT,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
