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
import AnimeTitleLogo from './AnimeTitleLogo';
import {
  COLORS,
  SPACING,
  FONT_WEIGHTS,
  BORDER_RADIUS,
} from '../constants/theme';

const CARD_WIDTH = 276;
const CARD_HEIGHT = 158;

function AnimeLandscapeCard({ item, onPress }) {
  const imageSource = item.bannerImage || item.banner_image || item.coverImage;
  const anilistId = item.anilist_id || item.id;
  const displayTitle = item.title_english || item.title || item.anime_title || '';
  const episodesCount =
    item.total_episodes ||
    item.totalEpisodes ||
    (item.episodes ? Object.keys(item.episodes).length : null);

  const metaParts = [];
  if (item.seasonYear > 0) metaParts.push(String(item.seasonYear));
  if (episodesCount) metaParts.push(`${episodesCount} Bölüm`);
  else if (item.format) metaParts.push(item.format === 'MOVIE' ? 'Film' : item.format);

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
            transition={220}
          />
        ) : (
          <View style={[styles.cardImage, styles.cardPlaceholder]}>
            <Ionicons name="film-outline" size={26} color={COLORS.textMuted} />
          </View>
        )}

        <LinearGradient
          colors={['rgba(10, 10, 12, 0.05)', 'rgba(10, 10, 12, 0.62)', 'rgba(10, 10, 12, 0.94)']}
          locations={[0.1, 0.58, 1]}
          style={styles.cardGradient}
        />

        {item.averageScore > 0 && (
          <View style={styles.scoreBadge}>
            <Ionicons name="star" size={9} color={COLORS.accent} />
            <Text style={styles.scoreText}>{(item.averageScore / 10).toFixed(1)}</Text>
          </View>
        )}

        {/* Official title logo (or clean typography) anchored inside cinema frame */}
        <View style={styles.overlayBottom}>
          <AnimeTitleLogo
            anilistId={anilistId}
            title={displayTitle}
            maxWidth={195}
            maxHeight={46}
            align="left"
            textStyle={styles.cardOverlayTitle}
            numberOfLines={1}
          />
          {metaParts.length > 0 && (
            <Text style={styles.cardMeta} numberOfLines={1}>
              {metaParts.join(' · ')}
            </Text>
          )}
        </View>
      </View>
    </TouchableOpacity>
  );
}

export default function AnimeLandscapeRow({ title, data, loading, onAnimePress, onSeeAll }) {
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
          removeClippedSubviews={false}
          initialNumToRender={5}
          maxToRenderPerBatch={5}
          windowSize={7}
          renderItem={({ item }) => <AnimeLandscapeCard item={item} onPress={onAnimePress} />}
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
    borderRadius: BORDER_RADIUS.lg,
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
    ...StyleSheet.absoluteFillObject,
  },
  scoreBadge: {
    position: 'absolute',
    top: 10,
    right: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: 'rgba(10, 10, 12, 0.72)',
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.10)',
  },
  scoreText: {
    color: COLORS.textPrimary,
    fontSize: 10,
    fontWeight: FONT_WEIGHTS.bold,
  },
  overlayBottom: {
    position: 'absolute',
    bottom: 11,
    left: 12,
    right: 12,
  },
  cardOverlayTitle: {
    color: COLORS.textPrimary,
    fontSize: 15,
    fontWeight: FONT_WEIGHTS.bold,
    lineHeight: 19,
    letterSpacing: -0.2,
    marginBottom: 2,
  },
  cardMeta: {
    color: 'rgba(245, 245, 247, 0.72)',
    fontSize: 11,
    fontWeight: FONT_WEIGHTS.medium,
  },
  loadingRow: {
    height: CARD_HEIGHT,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
