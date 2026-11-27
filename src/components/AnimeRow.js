import { Image } from 'expo-image';
import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  ActivityIndicator,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import Ionicons from '@expo/vector-icons/Ionicons';
import {
  COLORS,
  SPACING,
  FONT_SIZES,
  FONT_WEIGHTS,
  BORDER_RADIUS,
} from '../constants/theme';

const CARD_WIDTH = 136;
const CARD_HEIGHT = 204;

function AnimeCard({ item, onPress }) {
  const episodesCount =
    item.total_episodes ||
    item.totalEpisodes ||
    (item.episodes ? Object.keys(item.episodes).length : null);

  return (
    <TouchableOpacity
      style={styles.cardWrapper}
      activeOpacity={0.82}
      onPress={() => onPress && onPress(item)}
    >
      <View style={styles.card}>
        {item.coverImage ? (
          <Image
            source={{ uri: item.coverImage }}
            style={styles.cardImage}
            contentFit="cover"
            transition={200}
          />
        ) : (
          <View style={[styles.cardImage, styles.cardPlaceholder]}>
            <Ionicons name="film-outline" size={26} color={COLORS.textMuted} />
          </View>
        )}

        <LinearGradient
          colors={['transparent', 'rgba(10, 10, 12, 0.72)']}
          style={styles.cardGradient}
        />

        {/* Frosted score chip */}
        {item.averageScore > 0 && (
          <View style={styles.scoreBadge}>
            <Ionicons name="star" size={9} color={COLORS.accent} />
            <Text style={styles.scoreText}>{(item.averageScore / 10).toFixed(1)}</Text>
          </View>
        )}

        {/* Subtle frosted episode/film pill */}
        {episodesCount ? (
          <View style={styles.episodeBadge}>
            <Text style={styles.episodeText}>{episodesCount} Böl</Text>
          </View>
        ) : item.format === 'MOVIE' ? (
          <View style={styles.episodeBadge}>
            <Text style={styles.episodeText}>Film</Text>
          </View>
        ) : null}
      </View>

      <Text style={styles.cardTitle} numberOfLines={2}>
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

export default function AnimeRow({ title, data, loading, onAnimePress, onSeeAll }) {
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

      {loading ? (
        <View style={styles.loadingRow}>
          <ActivityIndicator size="small" color={COLORS.textSecondary} />
        </View>
      ) : (
        <FlatList
          data={data}
          keyExtractor={(item) => item._id || item.id || `${item.anilist_id}`}
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.listContent}
          removeClippedSubviews={true}
          initialNumToRender={4}
          maxToRenderPerBatch={4}
          windowSize={3}
          renderItem={({ item }) => <AnimeCard item={item} onPress={onAnimePress} />}
        />
      )}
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
  cardGradient: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    height: '36%',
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
  episodeBadge: {
    position: 'absolute',
    bottom: 7,
    left: 7,
    backgroundColor: 'rgba(10, 10, 12, 0.74)',
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.10)',
  },
  episodeText: {
    color: COLORS.textPrimary,
    fontSize: 10,
    fontWeight: FONT_WEIGHTS.semibold,
  },
  cardTitle: {
    color: COLORS.textPrimary,
    fontSize: 13,
    fontWeight: FONT_WEIGHTS.semibold,
    marginTop: 8,
    lineHeight: 17,
    letterSpacing: -0.1,
  },
  cardGenre: {
    color: COLORS.textMuted,
    fontSize: 11,
    fontWeight: FONT_WEIGHTS.regular,
    marginTop: 2,
  },
  loadingRow: {
    height: CARD_HEIGHT,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
