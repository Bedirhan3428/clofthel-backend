import { Image } from 'expo-image';
import React, { useState, useEffect, useCallback, useContext } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  RefreshControl,
  StatusBar,
  TouchableOpacity,
  Linking,
  Platform,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNavigation, useIsFocused } from '@react-navigation/native';
import { LinearGradient } from 'expo-linear-gradient';
import Ionicons from '@expo/vector-icons/Ionicons';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  useAnimatedScrollHandler,
} from 'react-native-reanimated';
import {
  COLORS,
  SPACING,
  FONT_WEIGHTS,
  BORDER_RADIUS,
} from '../constants/theme';
import { APP_VERSION } from '../constants/config';
import { checkAppUpdate, getProfileData, removeFromHistoryApi } from '../services/api';
import { checkAndFetchOtaUpdate, applyDownloadedOtaUpdate } from '../services/otaUpdateService';
import {
  fetchTrendingAnimes as fetchTrendingAniList,
  fetchSeasonalAnimes,
  fetchAnimesByGenre as fetchGenreAniList,
} from '../services/anilistService';
import {
  getLocalContinueWatching,
  removeLocalContinueWatching,
  mergeContinueWatching,
} from '../services/continueWatchingService';
import { AuthContext } from '../context/AuthContext';
import { useAlert } from '../context/AlertContext';

import Header from '../components/Header';
import HeroBanner from '../components/HeroBanner';
import ContinueWatchingRow from '../components/ContinueWatchingRow';
import AnimeRankedRow from '../components/AnimeRankedRow';
import AnimeRow from '../components/AnimeRow';
import AnimeLandscapeRow from '../components/AnimeLandscapeRow';
import AnimeCompactListRow from '../components/AnimeCompactListRow';

const GENRES = [
  { name: 'Aksiyon', query: 'Aksiyon', icon: 'flash-outline' },
  { name: 'Macera', query: 'Macera', icon: 'compass-outline' },
  { name: 'Fantastik', query: 'Fantastik', icon: 'sparkles-outline' },
  { name: 'Komedi', query: 'Komedi', icon: 'happy-outline' },
  { name: 'Drama', query: 'Drama', icon: 'film-outline' },
  { name: 'Romantik', query: 'Romantik', icon: 'heart-outline' },
  { name: 'Bilim Kurgu', query: 'Bilim Kurgu', icon: 'planet-outline' },
  { name: 'Gizem', query: 'Gizem', icon: 'eye-outline' },
  { name: 'Gerilim', query: 'Gerilim', icon: 'pulse-outline' },
  { name: 'Psikolojik', query: 'Psikolojik', icon: 'bulb-outline' },
  { name: 'Korku', query: 'Korku', icon: 'skull-outline' },
  { name: 'Doğaüstü', query: 'Doğaüstü', icon: 'moon-outline' },
  { name: 'Hayattan Kesitler', query: 'Hayattan Kesitler', icon: 'cafe-outline' },
  { name: 'Spor', query: 'Spor', icon: 'football-outline' },
  { name: 'Mecha', query: 'Mecha', icon: 'hardware-chip-outline' },
  { name: 'Müzik', query: 'Müzik', icon: 'musical-notes-outline' },
  { name: 'Mahou Shoujo', query: 'Mahou Shoujo', icon: 'star-outline' },
  { name: 'Ecchi', query: 'Ecchi', icon: 'flame-outline' },
];

export default function HomeScreen() {
  const navigation = useNavigation();
  const isFocused = useIsFocused();
  const insets = useSafeAreaInsets();
  const { user } = useContext(AuthContext);
  const { showAlert } = useAlert();

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [featuredList, setFeaturedList] = useState([]);
  const [continueWatching, setContinueWatching] = useState([]);
  const [recentlyAdded, setRecentlyAdded] = useState([]);
  const [trending, setTrending] = useState([]);

  const [actionAnimes, setActionAnimes] = useState([]);
  const [fantasyAnimes, setFantasyAnimes] = useState([]);
  const [comedyAnimes, setComedyAnimes] = useState([]);
  const [romanceAnimes, setRomanceAnimes] = useState([]);
  const [showDeferred, setShowDeferred] = useState(false);

  const performUpdateCheck = useCallback(async () => {
    try {
      // 1. Önce sessiz OTA (JS/UI) güncellemesini denetle ve indir
      const otaRes = await checkAndFetchOtaUpdate();
      if (otaRes?.downloaded) {
        showAlert(
          'Güncelleme Hazır',
          'Yeni güncelleme indirildi. Hemen uygulamak için yeniden başlatılsın mı?',
          [
            { text: 'Sonra', style: 'cancel' },
            {
              text: 'Yeniden Başlat',
              onPress: () => applyDownloadedOtaUpdate(),
            },
          ]
        );
        return;
      }

      // 2. Native APK sürüm kontrolü (yeni native modül / zorunlu APK güncellemesi)
      const res = await checkAppUpdate();
      if (res && res.success && res.latestVersion) {
        const isVersionOlder = (curr, latest) => {
          const cParts = curr.split('.').map(Number);
          const lParts = latest.split('.').map(Number);
          for (let i = 0; i < Math.max(cParts.length, lParts.length); i++) {
            const c = cParts[i] || 0;
            const l = lParts[i] || 0;
            if (c < l) return true;
            if (c > l) return false;
          }
          return false;
        };

        if (isVersionOlder(APP_VERSION, res.latestVersion)) {
          const isMandatory =
            isVersionOlder(APP_VERSION, res.minRequiredVersion) || res.forceUpdate;
          if (isMandatory) {
            showAlert(
              'Zorunlu Güncelleme',
              `Uygulamayı kullanmaya devam etmek için yeni sürümü yüklemelisiniz.\nSürüm: ${res.latestVersion}\n\n${res.releaseNotes || ''}`,
              [
                {
                  text: 'Güncelle',
                  onPress: () => {
                    Linking.openURL(res.updateUrl);
                    setTimeout(() => performUpdateCheck(), 2000);
                  },
                },
              ],
              { cancelable: false }
            );
          } else {
            showAlert(
              'Yeni Sürüm Mevcut',
              `Sürüm: ${res.latestVersion}\n\n${res.releaseNotes || ''}`,
              [
                { text: 'Daha Sonra', style: 'cancel' },
                {
                  text: 'Güncelle',
                  onPress: () => Linking.openURL(res.updateUrl),
                },
              ]
            );
          }
        }
      }
    } catch (err) {
      console.warn('[HomeScreen] Update check failed:', err);
    }
  }, [showAlert]);

  useEffect(() => {
    performUpdateCheck();
  }, [performUpdateCheck]);

  const loadContinueWatching = useCallback(async () => {
    try {
      const localItems = await getLocalContinueWatching();
      let backendHistory = [];
      if (user) {
        const profile = await getProfileData().catch(() => null);
        if (profile?.watchHistory) {
          backendHistory = profile.watchHistory;
        }
      }
      const merged = mergeContinueWatching(localItems, backendHistory);
      setContinueWatching(merged);
    } catch (err) {
      console.warn('[HomeScreen] Continue watching load error:', err.message);
    }
  }, [user]);

  // Refresh Continue Watching whenever returning to HomeScreen
  useEffect(() => {
    if (isFocused) {
      loadContinueWatching();
    }
  }, [isFocused, loadContinueWatching]);

  const loadData = useCallback(async () => {
    try {
      let [seasonal, trend, action, fantasy, comedy, romance] = await Promise.all([
        fetchSeasonalAnimes(null, null, 1, 20).catch(() => []),
        fetchTrendingAniList(1, 25).catch(() => []),
        fetchGenreAniList('Action', 1, 15).catch(() => []),
        fetchGenreAniList('Fantasy', 1, 15).catch(() => []),
        fetchGenreAniList('Comedy', 1, 15).catch(() => []),
        fetchGenreAniList('Romance', 1, 15).catch(() => []),
      ]);

      seasonal = seasonal || [];
      trend = trend || [];
      action = action || [];
      fantasy = fantasy || [];
      comedy = comedy || [];
      romance = romance || [];

      const pool = [...trend, ...seasonal];
      const seenIds = new Set();
      const uniquePool = pool.filter((item) => {
        if (!item) return false;
        const key = item.anilist_id || item._id || item.id;
        if (seenIds.has(key)) return false;
        seenIds.add(key);
        return true;
      });

      setFeaturedList(uniquePool.slice(0, 5));
      setRecentlyAdded(seasonal.slice(0, 15));
      setTrending(trend.slice(0, 20));
      setActionAnimes(action.slice(0, 12));
      setFantasyAnimes(fantasy.slice(0, 12));
      setComedyAnimes(comedy.slice(0, 12));
      setRomanceAnimes(romance.slice(0, 12));
    } catch (error) {
      console.error('[HomeScreen] Failed to load data:', error);
    } finally {
      setLoading(false);
      setRefreshing(false);
      setTimeout(() => {
        setShowDeferred(true);
      }, 140);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    setShowDeferred(false);
    Promise.all([loadData(), loadContinueWatching()]);
  }, [loadData, loadContinueWatching]);

  const handleAnimePress = useCallback(
    (anime) => {
      if (!user) {
        navigation.navigate('Login');
        return;
      }
      navigation.navigate('AnimeDetail', { anime });
    },
    [navigation, user]
  );

  const handleContinuePress = useCallback(
    (item) => {
      if (!user) {
        navigation.navigate('Login');
        return;
      }
      const animePayload = item.rawAnime || {
        _id: item.animeId,
        anilist_id: item.anilistId,
        id: item.anilistId || item.animeId,
        title: item.animeTitle,
        coverImage: item.coverImage,
        bannerImage: item.bannerImage,
      };

      const canDirectResume = Boolean(
        item.streamUrl ||
        item.episodeUrl ||
        (item.animeId && /^[a-fA-F0-9]{24}$/.test(String(item.animeId)))
      );

      if (canDirectResume) {
        navigation.navigate('Resolve', {
          animeId: item.animeId,
          anilistId: item.anilistId,
          episodeNumber: item.episodeNumber || 1,
          episodeTitle: item.episodeTitle || `${item.episodeNumber || 1}. Bölüm`,
          animeTitle: item.animeTitle,
          episodeUrl: item.episodeUrl || null,
          cachedStreamUrl: item.streamUrl || null,
          cachedFansub: item.fansub || null,
          startAt: item.currentTime || 0,
          episodes: item.episodes || [],
          seasons: item.seasons || [],
          anime: animePayload,
        });
      } else {
        navigation.navigate('AnimeDetail', { anime: animePayload });
      }
    },
    [navigation, user]
  );

  const handleRemoveContinue = useCallback(async (item) => {
    const targetKey = item.key || item.anilistId || item.animeId;
    setContinueWatching((prev) =>
      prev.filter(
        (entry) =>
          String(entry.key || entry.anilistId || entry.animeId) !== String(targetKey)
      )
    );
    await Promise.all([
      removeLocalContinueWatching(targetKey),
      removeFromHistoryApi(targetKey),
    ]);
  }, []);

  const scrollY = useSharedValue(0);

  const scrollHandler = useAnimatedScrollHandler({
    onScroll: (event) => {
      scrollY.value = event.contentOffset.y;
    },
  });

  const [splashVisible, setSplashVisible] = useState(true);

  useEffect(() => {
    const timer = setTimeout(() => {
      setSplashVisible(false);
    }, 1500);
    return () => clearTimeout(timer);
  }, []);

  const animatedHeaderStyle = useAnimatedStyle(() => {
    const val = Math.max(0, scrollY.value);
    const opacity = val > 100 ? 0.94 : (val / 100) * 0.94;
    return {
      backgroundColor: `rgba(10, 10, 12, ${opacity})`,
    };
  });

  if (splashVisible && loading && !refreshing) {
    return (
      <View style={styles.splashContainer}>
        <StatusBar barStyle="light-content" backgroundColor="transparent" translucent={true} />
        <View style={styles.splashBrand}>
          <Image
            source={require('../../assets/clofthel-wordmark-brush.png')}
            style={{ width: 230, height: 76 }}
            contentFit="contain"
          />
        </View>
      </View>
    );
  }

  return (
    <SafeAreaView style={styles.screen} edges={['left', 'right']}>
      <StatusBar barStyle="light-content" backgroundColor="transparent" translucent={true} />

      {/* ── Sticky Header ───────────────────────── */}
      <Animated.View style={[styles.stickyHeader, animatedHeaderStyle, { paddingTop: insets.top }]}>
        <LinearGradient
          colors={['rgba(10, 10, 12, 0.65)', 'transparent']}
          style={StyleSheet.absoluteFillObject}
          pointerEvents="none"
        />
        <Header />
      </Animated.View>

      <Animated.ScrollView
        style={styles.scrollView}
        contentContainerStyle={[
          styles.scrollContent,
          Platform.OS === 'web' && { maxWidth: 1420, width: '100%', alignSelf: 'center' },
        ]}
        showsVerticalScrollIndicator={false}
        onScroll={scrollHandler}
        scrollEventThrottle={16}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={COLORS.textPrimary}
            colors={[COLORS.accent]}
            progressBackgroundColor={COLORS.bgSecondary}
            progressViewOffset={80}
          />
        }
      >
        {/* ── 1. Full-Bleed Hero Banner (ClearLogo) ─ */}
        <HeroBanner animes={featuredList} onPress={handleAnimePress} />

        {/* ── 2. Compact Single-Row AI + Genre Strip ─ */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.quickStripList}
          style={styles.quickStripScroll}
        >
          <TouchableOpacity
            activeOpacity={0.8}
            style={styles.aiChip}
            onPress={() => navigation.navigate('AiRecommendation')}
          >
            <Ionicons name="sparkles" size={13} color={COLORS.accent} />
            <Text style={styles.aiChipText}>AI Öneri</Text>
          </TouchableOpacity>

          {GENRES.map((genre, idx) => (
            <TouchableOpacity
              key={idx}
              activeOpacity={0.75}
              style={styles.genrePill}
              onPress={() => navigation.navigate('Genre', { genre: genre.query })}
            >
              <Ionicons name={genre.icon} size={13} color={COLORS.textSecondary} />
              <Text style={styles.genreName}>{genre.name}</Text>
            </TouchableOpacity>
          ))}
        </ScrollView>

        {/* ── 3. İzlemeye Devam Et (16:9 Resume Cards) ─ */}
        <ContinueWatchingRow
          data={continueWatching}
          onPress={handleContinuePress}
          onRemove={handleRemoveContinue}
        />

        {/* ── 4. Top 10 Popüler (Ranked Poster Cards) ─ */}
        <AnimeRankedRow
          title="Top 10 Popüler"
          data={trending.slice(0, 10)}
          loading={loading}
          onAnimePress={handleAnimePress}
          onSeeAll={() => navigation.navigate('Search', { initialQuery: '' })}
        />

        {/* ── 5. Bu Sezon (Editorial Portrait Cards) ─ */}
        <AnimeRow
          title="Bu Sezon"
          data={recentlyAdded}
          loading={loading}
          onAnimePress={handleAnimePress}
          onSeeAll={() => navigation.navigate('Search', { initialQuery: '' })}
        />

        {/* ── Deferred Lower Sections ─────────────── */}
        {showDeferred && (
          <>
            {/* ── 6. Fantastik (Wide 16:9 Cinema Logo Cards) ─ */}
            {fantasyAnimes.length > 0 && (
              <AnimeLandscapeRow
                title="Fantastik"
                data={fantasyAnimes}
                loading={loading}
                onAnimePress={handleAnimePress}
                onSeeAll={() => navigation.navigate('Genre', { genre: 'Fantastik' })}
              />
            )}

            {/* ── 7. Aksiyon (Editorial Portrait Cards) ─ */}
            {actionAnimes.length > 0 && (
              <AnimeRow
                title="Aksiyon"
                data={actionAnimes}
                loading={loading}
                onAnimePress={handleAnimePress}
                onSeeAll={() => navigation.navigate('Genre', { genre: 'Aksiyon' })}
              />
            )}

            {/* ── 8. Komedi (3-Row Stacked Compact Cards) ─ */}
            {comedyAnimes.length > 0 && (
              <AnimeCompactListRow
                title="Komedi"
                data={comedyAnimes}
                loading={loading}
                onAnimePress={handleAnimePress}
                onSeeAll={() => navigation.navigate('Genre', { genre: 'Komedi' })}
              />
            )}

            {/* ── 9. Romantik (Editorial Portrait Cards) ─ */}
            {romanceAnimes.length > 0 && (
              <AnimeRow
                title="Romantik"
                data={romanceAnimes}
                loading={loading}
                onAnimePress={handleAnimePress}
                onSeeAll={() => navigation.navigate('Genre', { genre: 'Romantik' })}
              />
            )}

            {/* ── 10. Keşfet / Trendler (Wide Cinema Logo Cards) ─ */}
            {trending.length > 10 && (
              <AnimeLandscapeRow
                title="Öne Çıkanlar"
                data={trending.slice(10, 20)}
                loading={loading}
                onAnimePress={handleAnimePress}
                onSeeAll={() => navigation.navigate('Search', { initialQuery: '' })}
              />
            )}
          </>
        )}

        <View style={styles.bottomSpacer} />
      </Animated.ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: COLORS.bgPrimary,
  },
  splashContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: COLORS.bgPrimary,
  },
  splashBrand: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  splashWordmark: {
    fontSize: 38,
    fontWeight: FONT_WEIGHTS.heavy,
    color: COLORS.textPrimary,
    marginLeft: -5,
    letterSpacing: -0.8,
  },
  stickyHeader: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: 100,
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    paddingTop: 0,
  },
  bottomSpacer: {
    height: SPACING.xxxl,
  },

  // ── Compact Single-Row AI + Genre Strip ───────
  quickStripScroll: {
    marginTop: Platform.OS === 'web' ? 8 : 2,
    marginBottom: SPACING.xl,
  },
  quickStripList: {
    paddingHorizontal: SPACING.lg,
    gap: Platform.OS === 'web' ? 12 : SPACING.sm,
  },
  aiChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: Platform.OS === 'web' ? 22 : 14,
    paddingVertical: Platform.OS === 'web' ? 12 : 8,
    borderRadius: BORDER_RADIUS.pill,
    backgroundColor: COLORS.accentGlowSubtle,
    borderWidth: 1,
    borderColor: COLORS.borderAccent,
  },
  aiChipText: {
    color: COLORS.textPrimary,
    fontSize: Platform.OS === 'web' ? 15 : 13,
    fontWeight: FONT_WEIGHTS.semibold,
  },
  genrePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: Platform.OS === 'web' ? 20 : 13,
    paddingVertical: Platform.OS === 'web' ? 12 : 8,
    borderRadius: BORDER_RADIUS.pill,
    backgroundColor: COLORS.bgSecondary,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  genreName: {
    color: COLORS.textPrimary,
    fontSize: Platform.OS === 'web' ? 15 : 13,
    fontWeight: FONT_WEIGHTS.semibold,
  },
});
