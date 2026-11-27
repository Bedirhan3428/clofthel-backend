import { Image } from 'expo-image';
import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ActivityIndicator,
  FlatList,
} from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import Animated, { useSharedValue, useAnimatedStyle, withSpring } from 'react-native-reanimated';
import {
  COLORS,
  SPACING,
  FONT_SIZES,
  FONT_WEIGHTS,
} from '../constants/theme';

const STORY_SIZE = 74;

function StoryItem({ item, onPress }) {
  const scale = useSharedValue(1);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));

  const handlePressIn = () => {
    scale.value = withSpring(0.92);
  };
  const handlePressOut = () => {
    scale.value = withSpring(1);
  };

  const imageSource = item.coverImage || item.bannerImage;

  return (
    <TouchableOpacity
      activeOpacity={1}
      onPressIn={handlePressIn}
      onPressOut={handlePressOut}
      onPress={() => onPress && onPress(item)}
      style={styles.storyContainer}
    >
      <Animated.View style={[styles.imageWrapper, animatedStyle]}>
        {imageSource ? (
          <Image source={{ uri: imageSource }} style={styles.storyImage} contentFit="cover" />
        ) : (
          <View style={[styles.storyImage, styles.placeholder]} />
        )}
      </Animated.View>
      <Text style={styles.storyTitle} numberOfLines={1}>
        {item.title_english || item.title || item.anime_title}
      </Text>
    </TouchableOpacity>
  );
}

export default function AnimeStoryRow({ title, data, loading, onAnimePress, onSeeAll }) {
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
        data={data}
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.listContent}
        removeClippedSubviews={true}
        initialNumToRender={6}
        maxToRenderPerBatch={6}
        windowSize={3}
        keyExtractor={(item, index) => item._id || item.id || index.toString()}
        renderItem={({ item }) => <StoryItem item={item} onPress={onAnimePress} />}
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
    gap: SPACING.md,
  },
  storyContainer: {
    alignItems: 'center',
    width: STORY_SIZE + 4,
  },
  imageWrapper: {
    width: STORY_SIZE,
    height: STORY_SIZE,
    borderRadius: STORY_SIZE / 2,
    borderWidth: 1.5,
    borderColor: 'rgba(255, 255, 255, 0.22)',
    padding: 3,
    marginBottom: 6,
  },
  storyImage: {
    width: '100%',
    height: '100%',
    borderRadius: STORY_SIZE / 2,
  },
  placeholder: {
    backgroundColor: COLORS.bgElevated,
  },
  storyTitle: {
    color: COLORS.textSecondary,
    fontSize: FONT_SIZES.caption,
    textAlign: 'center',
  },
  loadingRow: {
    height: STORY_SIZE + 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
