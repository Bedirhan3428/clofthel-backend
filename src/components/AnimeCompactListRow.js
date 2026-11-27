import React, { useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  ActivityIndicator,
  Dimensions,
} from 'react-native';
import { Image } from 'expo-image';
import Ionicons from '@expo/vector-icons/Ionicons';
import {
  COLORS,
  SPACING,
  FONT_WEIGHTS,
  BORDER_RADIUS,
} from '../constants/theme';

const { width: SCREEN_WIDTH } = Dimensions.get('window');
const COLUMN_WIDTH = Math.min(SCREEN_WIDTH - 48, 308);

function CompactItem({ item, onPress }) {
  const imageSource = item.coverImage || item.bannerImage;
  const genres = (item.enrichedGenres || item.genres || []).slice(0, 2);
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
      style={styles.rowCard}
      activeOpacity={0.78}
      onPress={() => onPress && onPress(item)}
    >
      <View style={styles.thumbBox}>
        {imageSource ? (
          <Image
            source={{ uri: imageSource }}
            style={styles.thumbImage}
            contentFit="cover"
            transition={180}
          />
        ) : (
          <View style={[styles.thumbImage, styles.placeholder]}>
            <Ionicons name="film-outline" size={18} color={COLORS.textMuted} />
          </View>
        )}
      </View>

      <View style={styles.infoColumn}>
        <Text style={styles.itemTitle} numberOfLines={1}>
          {item.title_english || item.title || item.anime_title}
        </Text>

        {genres.length > 0 && (
          <Text style={styles.itemGenres} numberOfLines={1}>
            {genres.join(' · ')}
          </Text>
        )}

        <View style={styles.metaRow}>
          {item.averageScore > 0 && (
            <View style={styles.scoreInline}>
              <Ionicons name="star" size={10} color={COLORS.accent} />
              <Text style={styles.scoreText}>{(item.averageScore / 10).toFixed(1)}</Text>
            </View>
          )}
          {item.averageScore > 0 && metaParts.length > 0 && (
            <Text style={styles.metaDot}>·</Text>
          )}
          {metaParts.length > 0 && (
            <Text style={styles.metaText} numberOfLines={1}>
              {metaParts.join(' · ')}
            </Text>
          )}
        </View>
      </View>

      <Ionicons name="chevron-forward" size={15} color={COLORS.textMuted} />
    </TouchableOpacity>
  );
}

export default function AnimeCompactListRow({ title, data, loading, onAnimePress, onSeeAll }) {
  const columns = useMemo(() => {
    if (!data || data.length === 0) return [];
    const chunks = [];
    for (let i = 0; i < data.length; i += 3) {
      chunks.push(data.slice(i, i + 3));
    }
    return chunks;
  }, [data]);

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

  if (columns.length === 0) return null;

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
        data={columns}
        keyExtractor={(_, idx) => `col-${idx}`}
        horizontal
        showsHorizontalScrollIndicator={false}
        snapToInterval={COLUMN_WIDTH + 12}
        decelerationRate="fast"
        contentContainerStyle={styles.listContent}
        renderItem={({ item: group }) => (
          <View style={styles.column}>
            {group.map((anime, i) => (
              <CompactItem
                key={anime._id || anime.id || `${anime.anilist_id || i}`}
                item={anime}
                onPress={onAnimePress}
              />
            ))}
          </View>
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
    gap: 12,
  },
  column: {
    width: COLUMN_WIDTH,
    gap: 10,
  },
  rowCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.bgSecondary,
    borderRadius: BORDER_RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 8,
    gap: 12,
  },
  thumbBox: {
    width: 52,
    height: 70,
    borderRadius: 8,
    overflow: 'hidden',
    backgroundColor: COLORS.bgCard,
  },
  thumbImage: {
    width: '100%',
    height: '100%',
  },
  placeholder: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.bgElevated,
  },
  infoColumn: {
    flex: 1,
    justifyContent: 'center',
  },
  itemTitle: {
    color: COLORS.textPrimary,
    fontSize: 14,
    fontWeight: FONT_WEIGHTS.semibold,
    letterSpacing: -0.1,
  },
  itemGenres: {
    color: COLORS.textMuted,
    fontSize: 11,
    marginTop: 3,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginTop: 5,
  },
  scoreInline: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
  },
  scoreText: {
    color: COLORS.textPrimary,
    fontSize: 11,
    fontWeight: FONT_WEIGHTS.bold,
  },
  metaDot: {
    color: COLORS.textMuted,
    fontSize: 11,
  },
  metaText: {
    color: COLORS.textSecondary,
    fontSize: 11,
    fontWeight: FONT_WEIGHTS.medium,
  },
  loadingRow: {
    height: 180,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
