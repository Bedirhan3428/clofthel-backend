import { Image } from 'expo-image';
import React, { useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ActivityIndicator,
  Animated,
  Dimensions,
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

const { width: SCREEN_WIDTH } = Dimensions.get('window');
const ITEM_SIZE = SCREEN_WIDTH * 0.68;
const SPACING_ITEM = 8;
const FULL_SIZE = ITEM_SIZE + SPACING_ITEM * 2;

export default function AnimeAnimatedCardRow({ title, data, loading, onAnimePress, onSeeAll }) {
  const scrollX = useRef(new Animated.Value(0)).current;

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

      <Animated.FlatList
        data={data}
        horizontal
        showsHorizontalScrollIndicator={false}
        snapToInterval={FULL_SIZE}
        decelerationRate="fast"
        bounces={false}
        removeClippedSubviews={true}
        initialNumToRender={2}
        maxToRenderPerBatch={2}
        windowSize={3}
        onScroll={Animated.event(
          [{ nativeEvent: { contentOffset: { x: scrollX } } }],
          { useNativeDriver: true }
        )}
        scrollEventThrottle={16}
        contentContainerStyle={{ paddingHorizontal: (SCREEN_WIDTH - ITEM_SIZE) / 2 }}
        keyExtractor={(item, index) => item._id || item.id || index.toString()}
        renderItem={({ item, index }) => {
          const inputRange = [
            (index - 1) * FULL_SIZE,
            index * FULL_SIZE,
            (index + 1) * FULL_SIZE,
          ];

          const scale = scrollX.interpolate({
            inputRange,
            outputRange: [0.9, 1, 0.9],
            extrapolate: 'clamp',
          });

          const opacity = scrollX.interpolate({
            inputRange,
            outputRange: [0.65, 1, 0.65],
            extrapolate: 'clamp',
          });

          const imageSource = item.coverImage || item.bannerImage;
          const anilistId = item.anilist_id || item.id;
          const displayTitle = item.title_english || item.title || item.anime_title || '';

          return (
            <View style={{ width: FULL_SIZE, alignItems: 'center' }}>
              <Animated.View style={[styles.cardContainer, { transform: [{ scale }], opacity }]}>
                <TouchableOpacity
                  activeOpacity={0.88}
                  onPress={() => onAnimePress && onAnimePress(item)}
                  style={styles.card}
                >
                  {imageSource ? (
                    <Image
                      source={{ uri: imageSource }}
                      style={styles.image}
                      contentFit="cover"
                      transition={220}
                    />
                  ) : (
                    <View style={[styles.image, styles.placeholder]} />
                  )}

                  <LinearGradient
                    colors={['transparent', 'rgba(10, 10, 12, 0.65)', 'rgba(10, 10, 12, 0.96)']}
                    locations={[0, 0.55, 1]}
                    style={styles.gradient}
                  />

                  <View style={styles.cardContent}>
                    <AnimeTitleLogo
                      anilistId={anilistId}
                      title={displayTitle}
                      maxWidth={ITEM_SIZE - 32}
                      maxHeight={54}
                      align="left"
                      textStyle={styles.cardTitle}
                      numberOfLines={2}
                    />
                    {item.averageScore > 0 && (
                      <View style={styles.scoreRow}>
                        <Ionicons name="star" size={11} color={COLORS.accent} />
                        <Text style={styles.scoreText}>{(item.averageScore / 10).toFixed(1)}</Text>
                      </View>
                    )}
                  </View>
                </TouchableOpacity>
              </Animated.View>
            </View>
          );
        }}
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
  cardContainer: {
    width: ITEM_SIZE,
    height: ITEM_SIZE * 1.18,
  },
  card: {
    flex: 1,
    borderRadius: BORDER_RADIUS.lg,
    overflow: 'hidden',
    backgroundColor: COLORS.bgCard,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  image: {
    width: '100%',
    height: '100%',
  },
  placeholder: {
    backgroundColor: COLORS.bgElevated,
  },
  gradient: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    height: '58%',
  },
  cardContent: {
    position: 'absolute',
    bottom: SPACING.md,
    left: SPACING.md,
    right: SPACING.md,
  },
  cardTitle: {
    color: COLORS.textPrimary,
    fontSize: 17,
    fontWeight: FONT_WEIGHTS.bold,
    lineHeight: 21,
    letterSpacing: -0.3,
    marginBottom: 4,
  },
  scoreRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  scoreText: {
    color: COLORS.textSecondary,
    fontSize: 12,
    fontWeight: FONT_WEIGHTS.semibold,
  },
  loadingRow: {
    height: ITEM_SIZE * 1.18,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
