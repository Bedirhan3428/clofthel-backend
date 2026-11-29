import React, { useState, useEffect, useRef } from 'react';
import {
  View,
  Text,
  PixelRatio,
  StyleSheet,
  ActivityIndicator,
  TouchableOpacity,
  Dimensions,
  StatusBar,
  Animated,
  Platform,
  findNodeHandle,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Ionicons from '@expo/vector-icons/Ionicons';
import { COLORS, SPACING, FONT_SIZES, FONT_WEIGHTS, BORDER_RADIUS, SHADOWS } from '../constants/theme';
import { resolveEpisodeStream, searchTranimeizleMatch, fetchEpisodesForAnime } from '../services/lightweightResolver';
import { cacheEpisodeVideoUrl, fetchEpisodeStreamFromDb, saveEpisodeStreamToDb } from '../services/api';
import { getPlayerPreferences, DEFAULT_PREFERENCES } from '../utils/preferences';
import TouchInjector from '../modules/TouchInjector';
import { API_BASE_URL } from '../constants/config';
import { scraperInjectedJs } from '../modules/ScraperScript';
import NetworkChallengeResolver from '../components/NetworkChallengeResolver';

let WebView = null;
if (Platform.OS !== 'web') {
  try {
    WebView = require('react-native-webview').WebView;
  } catch (e) {
    console.warn('[ResolveScreen] react-native-webview not available:', e.message);
  }
}

const IS_WEB = Platform.OS === 'web';

export default function ResolveScreen({ route, navigation }) {
  const { 
    animeId, 
    episodeNumber, 
    episodeTitle, 
    animeTitle, 
    anilistId, 
    fansubs, 
    startAt,
    episodeUrl: passedEpisodeUrl,
    cachedStreamUrl: passedCachedStreamUrl = null,
    cachedFansub: passedCachedFansub = null,
    tranimeizleSlug: passedTranimeizleSlug = null,
    tranimeizleUrl: passedTranimeizleUrl = null,
    episodes: passedEpisodes = [],
    seasons: passedSeasons = [],
    anime: passedAnime = null
  } = route.params || {};

  const [episodesList, setEpisodesList] = useState(passedEpisodes || []);

  const [loading, setLoading] = useState(true);
  const [resolvingState, setResolvingState] = useState('Kaynak taranıyor...');
  const [errorMsg, setErrorMsg] = useState(null);
  const [episodeUrl, setEpisodeUrl] = useState(null);
  const [progressPercent, setProgressPercent] = useState(10);
  const [showWebView, setShowWebView] = useState(false);

  const webViewRef = useRef(null);
  const hasNavigatedRef = useRef(false);
  const pulseAnim = useRef(new Animated.Value(1)).current;
  const animatedProgress = useRef(new Animated.Value(10)).current;
  const [displayedPercent, setDisplayedPercent] = useState(10);

  const [debugMode, setDebugMode] = useState(false);
  const [debugTapCount, setDebugTapCount] = useState(0);
  const [lastTouchCoords, setLastTouchCoords] = useState(null);
  const [showManualButton, setShowManualButton] = useState(false);
  const [debugToastMsg, setDebugToastMsg] = useState(null);

  // Pulse animation for loading indicator
  useEffect(() => {
    Animated.loop(
      Animated.sequence([
        Animated.timing(pulseAnim, {
          toValue: 1.15,
          duration: 1000,
          useNativeDriver: true,
        }),
        Animated.timing(pulseAnim, {
          toValue: 1.0,
          duration: 1000,
          useNativeDriver: true,
        })
      ])
    ).start();
  }, []);

  const handlePercentTap = () => {
    const nextCount = debugTapCount + 1;
    setDebugTapCount(nextCount);
    if (nextCount >= 7) {
      const nextState = !debugMode;
      setDebugMode(nextState);
      setDebugTapCount(0);
      setDebugToastMsg(nextState ? '🐞 HATA AYIKLAMA MODU AÇILDI (DEBUG MODE ON)' : '🔒 Hata Ayıklama Modu Kapatıldı');
      setTimeout(() => setDebugToastMsg(null), 3000);
    } else if (nextCount >= 3) {
      setDebugToastMsg(`Hata Ayıklama Modu için ${7 - nextCount} dokunuş kaldı...`);
      setTimeout(() => setDebugToastMsg(null), 1500);
    }
  };

  // Smoothly animate progress bar and count up percentage text
  useEffect(() => {
    Animated.timing(animatedProgress, {
      toValue: progressPercent,
      duration: 1000, // 1 second smooth transition
      useNativeDriver: false,
    }).start();

    let start = displayedPercent;
    const end = progressPercent;
    if (start === end) return;

    const range = end - start;
    const stepTime = Math.max(Math.floor(1000 / Math.abs(range)), 15);

    const timer = setInterval(() => {
      start += (end > start ? 1 : -1);
      setDisplayedPercent(start);
      if (start === end) {
        clearInterval(timer);
      }
    }, stepTime);

    return () => clearInterval(timer);
  }, [progressPercent]);

  useEffect(() => {
    checkDatabaseCache();
  }, []);

  const checkDatabaseCache = async () => {
    setLoading(true);
    setErrorMsg(null);
    setEpisodeUrl(null);
    setProgressPercent(15);
    animatedProgress.setValue(15);
    setDisplayedPercent(15);
    setResolvingState('Kaynak taranıyor...');

    try {
      let targetEpUrl = passedEpisodeUrl;
      const resolvedAnilistId = anilistId || passedAnime?.anilist_id || passedAnime?.id || route.params?.anilistId || null;
      let activeTranimeizleSlug = passedTranimeizleSlug || null;
      let activeTranimeizleUrl = passedTranimeizleUrl || null;

      // 0. ÖNCE VERİTABANINA (MongoDB) SOR — DB'de kayıtlı m3u8 / stream linki varsa scrape etmeden anında oynat!
      setResolvingState('Veritabanı kontrol ediliyor...');
      let dbCachedUrl = passedCachedStreamUrl || null;
      let dbCachedFansub = passedCachedFansub || null;

      if (!dbCachedUrl && (resolvedAnilistId || animeId)) {
        const dbLookup = await fetchEpisodeStreamFromDb({
          anilistId: resolvedAnilistId,
          animeId,
          episodeNumber,
        });
        if (dbLookup?.found && dbLookup.streamUrl) {
          dbCachedUrl = dbLookup.streamUrl;
          dbCachedFansub = dbLookup.fansub || null;
        }
        if (!targetEpUrl && dbLookup?.episodeUrl) {
          targetEpUrl = dbLookup.episodeUrl;
        }
        if (!activeTranimeizleSlug && dbLookup?.slug) activeTranimeizleSlug = dbLookup.slug;
        if (!activeTranimeizleUrl && dbLookup?.overviewUrl) activeTranimeizleUrl = dbLookup.overviewUrl;
      }

      if (dbCachedUrl) {
        if (hasNavigatedRef.current) return;
        hasNavigatedRef.current = true;
        setProgressPercent(100);
        let finalDbUrl = dbCachedUrl;
        if (finalDbUrl.startsWith('sibnet-direct:')) {
          finalDbUrl = finalDbUrl.replace('sibnet-direct:', '');
        } else if (finalDbUrl.startsWith('sibnet:')) {
          const sibnetId = finalDbUrl.replace('sibnet:', '');
          finalDbUrl = `${API_BASE_URL}/animes/sibnet-proxy?sibnetId=${sibnetId}`;
        }

        console.log(`💾 [ResolveScreen DB HIT] Anime: "${animeTitle || 'Bilinmiyor'}" | Bölüm: ${episodeNumber} | Fansub: "${dbCachedFansub || 'Bilinmiyor'}" | URL: ${finalDbUrl}`);

        const finalEps = (episodesList && episodesList.length > 0) ? episodesList : (passedEpisodes && passedEpisodes.length > 0 ? passedEpisodes : (route.params?.episodes || []));
        const finalSeasons = passedSeasons && passedSeasons.length > 0 ? passedSeasons : (route.params?.seasons || []);
        const finalAnime = passedAnime || route.params?.anime || null;

        navigation.replace('Watch', {
          animeId,
          episodeNumber,
          episodeTitle,
          animeTitle,
          videoUrl: finalDbUrl,
          fansub: dbCachedFansub,
          fansubs: fansubs || [],
          anilistId: resolvedAnilistId,
          startAt: startAt || 0,
          episodes: finalEps,
          seasons: finalSeasons,
          anime: finalAnime
        });
        return;
      }

      console.log(`🔍 [ResolveScreen DB MISS] Anime: "${animeTitle || 'Bilinmiyor'}" | Bölüm: ${episodeNumber} veritabanında yok, siteden çözülüyor...`);

      // 1. If episodeUrl was not directly passed, search and resolve it
      if (!targetEpUrl && animeTitle) {
        setResolvingState('Bölüm eşleştiriliyor...');
        const matchUrl = await searchTranimeizleMatch({
          anilist_id: resolvedAnilistId,
          idMal: passedAnime?.idMal || passedAnime?.mal_id || null,
          startYear: passedAnime?.startYear || passedAnime?.seasonYear || passedAnime?.startDate?.year || null,
          orijinal_ad: passedAnime?.orijinal_ad || animeTitle,
          title_romaji: passedAnime?.title_romaji || animeTitle,
          title_english: passedAnime?.title_english || animeTitle,
          synonyms: passedAnime?.synonyms || [],
          title: animeTitle,
          format: passedAnime?.format || 'TV',
        });
        if (matchUrl) {
          activeTranimeizleUrl = activeTranimeizleUrl || matchUrl;
          const eps = await fetchEpisodesForAnime(matchUrl, 0, animeTitle, passedAnime?.format || 'TV', 3000);
          const fullPool = eps?.allEpisodes || eps || [];
          if (fullPool.length > 0) {
            const formatted = fullPool.map(e => ({
              episode_number: e.number,
              episode_title: e.title || `${e.number}. Bölüm`,
              url: e.url,
              thumbnail: e.thumbnail || null,
              release_date: e.release_date || null
            }));
            setEpisodesList(formatted);
          }
          const found = fullPool.find(e => e.number === parseInt(episodeNumber, 10));
          if (found) {
            targetEpUrl = found.url;
          }
        }
      }

      if (!targetEpUrl) {
        setErrorMsg('Bölüm izleme linki bulunamadı.');
        setLoading(false);
        return;
      }

      // 2. Try instant lightweight stream extraction (tranimeizle.live JSON API / direct m3u8 / Sibnet)
      setResolvingState('Akış taranıyor...');
      setProgressPercent(40);
      let userFansubPriority = DEFAULT_PREFERENCES.fansubPriority;
      try {
        const prefs = await getPlayerPreferences();
        if (prefs?.fansubPriority?.length > 0) userFansubPriority = prefs.fansubPriority;
      } catch (e) {}
      const streamRes = await resolveEpisodeStream(targetEpUrl, userFansubPriority);
      if (streamRes && streamRes.maintenance) {
        setErrorMsg('Kaynak sunucu şu an bakımda. Lütfen daha sonra tekrar deneyin.');
        setLoading(false);
        return;
      }
      if (streamRes && streamRes.streamUrl) {
        if (hasNavigatedRef.current) return;
        hasNavigatedRef.current = true;
        setProgressPercent(100);
        const rawStreamToSave = streamRes.streamUrl;
        let finalUrl = streamRes.streamUrl;
        if (finalUrl.startsWith('sibnet-direct:')) {
          finalUrl = finalUrl.replace('sibnet-direct:', '');
        } else if (finalUrl.startsWith('sibnet:')) {
          const sibnetId = finalUrl.replace('sibnet:', '');
          finalUrl = `${API_BASE_URL}/animes/sibnet-proxy?sibnetId=${sibnetId}`;
        }

        console.log(`🚀 [ResolveScreen Direct] Anime: "${animeTitle || 'Bilinmiyor'}" | Bölüm: ${episodeNumber} | Fansub: "${streamRes.fansub || 'Bilinmiyor'}" | Oynatıcı: ${streamRes.provider || streamRes.sourceType || 'HLS'} | URL: ${finalUrl}`);

        // Çözülen m3u8/stream linkini ve fansub bilgisini arka planda MongoDB'ye kaydet
        saveEpisodeStreamToDb({
          anilistId: resolvedAnilistId,
          animeId,
          animeTitle,
          titleRomaji: passedAnime?.title_romaji,
          titleEnglish: passedAnime?.title_english,
          tranimeizleSlug: activeTranimeizleSlug,
          tranimeizleUrl: activeTranimeizleUrl,
          episodeNumber,
          episodeTitle,
          episodeUrl: targetEpUrl,
          streamUrl: rawStreamToSave,
          m3u8Url: rawStreamToSave,
          fansub: streamRes.fansub || null,
          provider: streamRes.provider || 'AitrVip',
        }).catch(() => {});

        const finalEps = (episodesList && episodesList.length > 0) ? episodesList : (passedEpisodes && passedEpisodes.length > 0 ? passedEpisodes : (route.params?.episodes || []));
        const finalAnilistId = resolvedAnilistId;
        const finalSeasons = passedSeasons && passedSeasons.length > 0 ? passedSeasons : (route.params?.seasons || []);
        const finalAnime = passedAnime || route.params?.anime || null;

        // Direct handoff to Watch player!
        navigation.replace('Watch', {
          animeId,
          episodeNumber,
          episodeTitle,
          animeTitle,
          videoUrl: finalUrl,
          fansub: streamRes.fansub || null,
          fansubs: fansubs || [],
          videoTimings: (streamRes.introStart != null && streamRes.introEnd != null)
            ? { introStart: streamRes.introStart, introEnd: streamRes.introEnd, outroStart: streamRes.outroStart ?? null, outroEnd: streamRes.outroEnd ?? null }
            : null,
          anilistId: finalAnilistId,
          startAt: startAt || 0,
          episodes: finalEps,
          seasons: finalSeasons,
          anime: finalAnime
        });
        return;
      }

      // 3. If direct extraction requires captcha / JS execution, run in WebView (mobile only)
      if (IS_WEB || !WebView) {
        setErrorMsg('Bu bölümün video akışı şu an çözülemedi. Lütfen tekrar deneyin.');
        setLoading(false);
        return;
      }

      console.log('[ResolveScreen] Opening WebView for URL:', targetEpUrl);
      setEpisodeUrl(targetEpUrl);
      setProgressPercent(50);
      setResolvingState('Video oynatıcı hazırlanıyor...');
    } catch (err) {
      console.error('[ResolveScreen] Resolution error:', err);
      setErrorMsg('Ağ hatası oluştu. Lütfen tekrar deneyin.');
      setLoading(false);
    }
  };

  const handleWebViewMessage = async (event) => {
    try {
      const data = JSON.parse(event.nativeEvent.data);
      if (data.type === 'log') {
        console.log('[WebView Log]', data.message);
        const msg = data.message.toLowerCase();
        if (msg.includes('sayfa')) setProgressPercent(15);
        else if (msg.includes('iframe') || msg.includes('yok')) setProgressPercent(30);
        else if (msg.includes('captcha tespit')) { setProgressPercent(45); setShowManualButton(true); }
        else if (msg.includes('tekrar')) setProgressPercent(55);
        else if (msg.includes('farkli') || msg.includes('farklı')) setProgressPercent(70);
        else if (msg.includes('tiklaniyor') || msg.includes('tıklanıyor') || msg.includes('basildi')) setProgressPercent(85);
        
      } else if (data.type === 'captcha_detected' || data.type === 'captcha_failed') {
        setShowManualButton(true);
        if (data.type === 'captcha_failed') {
          setResolvingState('Otomatik Geçiş Tamamlanamadı (Manuel Geçiş Yapabilirsiniz)');
        }
      } else if (data.type === 'resolved') {
        setProgressPercent(100);
        let finalUrl = data.videoUrl;
        
        if (finalUrl.startsWith('sibnet-direct:')) {
          finalUrl = finalUrl.replace('sibnet-direct:', '');
        } else if (finalUrl.startsWith('sibnet:')) {
          const sibnetId = finalUrl.replace('sibnet:', '');
          finalUrl = `${API_BASE_URL}/animes/sibnet-proxy?sibnetId=${sibnetId}`;
        }
        
        const finalEps = (episodesList && episodesList.length > 0) ? episodesList : (passedEpisodes && passedEpisodes.length > 0 ? passedEpisodes : (route.params?.episodes || []));
        const finalAnilistId = anilistId || passedAnime?.anilist_id || passedAnime?.id || route.params?.anilistId || null;
        const finalSeasons = passedSeasons && passedSeasons.length > 0 ? passedSeasons : (route.params?.seasons || []);
        const finalAnime = passedAnime || route.params?.anime || null;

        // Replace with Watch player screen
        navigation.replace('Watch', {
          animeId,
          episodeNumber,
          episodeTitle,
          animeTitle,
          videoUrl: finalUrl,
          fansub: data.fansub || null,
          fansubs: fansubs || [],
          anilistId: finalAnilistId,
          startAt: startAt || 0,
          episodes: finalEps,
          seasons: finalSeasons,
          anime: finalAnime
        });
      } else if (data.type === 'noSource' || data.type === 'error') {
        setErrorMsg(data.message || 'Anime bulunamadı.');
        setLoading(false);
      } else if (data.type === 'native_touch') {
        const { x, y, cssX, cssY, dpr, url } = data;
        if (TouchInjector && webViewRef.current) {
          
          const reactTag = findNodeHandle(webViewRef.current); 

          if (reactTag) {
            const scale = PixelRatio.get();
            const scaledX = x / scale;
            const scaledY = y / scale;

            console.log(`[Resolve Touch Fix] Density: ${scale} | DPR: ${dpr} | Orijinal X:${x} Y:${y} -> Scaled X:${scaledX} Y:${scaledY}`);
            
            // Save coordinates to debug state
            setLastTouchCoords({ 
              x: Math.round(x), 
              y: Math.round(y), 
              scaledX: Math.round(scaledX), 
              scaledY: Math.round(scaledY), 
              cssX, 
              cssY, 
              scale, 
              dpr 
            });

            // Send debug report to backend MongoDB
            fetch(`${API_BASE_URL}/internal/debug-log`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                action: 'captcha_touch_event',
                x: Math.round(x),
                y: Math.round(y),
                scaledX: Math.round(scaledX),
                scaledY: Math.round(scaledY),
                cssX,
                cssY,
                scale,
                dpr,
                url,
                animeId,
                episodeNumber,
                timestamp: Date.now()
              })
            }).catch(err => console.log('[Debug Log Report Error]', err.message));

            setTimeout(() => {
              TouchInjector.simulateTouch(reactTag, scaledX, scaledY)
                .then(res => console.log('[Resolve Touch Success]', res))
                .catch(err => console.error('[Resolve Touch Error]', err));
            }, 25);

          } else {
            console.warn('[Resolve Touch] WebView reactTag findNodeHandle ile çözülemedi.');
          }
        }
      }
    } catch (err) {
      console.error('[ResolveScreen Message Parse Error]', err);
    }
  };

  const injectedJs = scraperInjectedJs;

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor="#000" />
      
      {loading ? (
        episodeUrl ? (
          <SafeAreaView style={styles.resolvingContainer} edges={['top', 'left', 'right', 'bottom']}>
            <NetworkChallengeResolver
              targetUrl={episodeUrl}
              visible={true}
              onResolved={(data) => {
                if (hasNavigatedRef.current) return;
                let finalUrl = data?.videoUrl;
                if (!finalUrl) {
                  console.warn('[ResolveScreen] onResolved called without videoUrl:', data);
                  return;
                }
                hasNavigatedRef.current = true;
                const detectedFansub = data.fansub || null;
                console.log('🚀 [ResolveScreen onResolved] Video stream found! Navigating to WatchScreen:', finalUrl, 'Fansub:', detectedFansub);

                if (finalUrl.startsWith('sibnet-direct:')) {
                  finalUrl = finalUrl.replace('sibnet-direct:', '');
                } else if (finalUrl.startsWith('sibnet:')) {
                  const sibnetId = finalUrl.replace('sibnet:', '');
                  finalUrl = `${API_BASE_URL}/animes/sibnet-proxy?sibnetId=${sibnetId}`;
                }

                // Background async cache (non-blocking) to MongoDB via cache-sync
                const rawResolvedUrl = data?.videoUrl || finalUrl;
                const finalAnilistId = anilistId || passedAnime?.anilist_id || passedAnime?.id || route.params?.anilistId || null;
                saveEpisodeStreamToDb({
                  anilistId: finalAnilistId,
                  animeId,
                  animeTitle,
                  titleRomaji: passedAnime?.title_romaji,
                  titleEnglish: passedAnime?.title_english,
                  tranimeizleSlug: passedTranimeizleSlug,
                  tranimeizleUrl: passedTranimeizleUrl,
                  episodeNumber,
                  episodeTitle,
                  episodeUrl,
                  streamUrl: rawResolvedUrl,
                  m3u8Url: rawResolvedUrl,
                  fansub: detectedFansub,
                  provider: data?.sourceType || 'AitrVip',
                }).catch(() => {});

                const finalEps = (episodesList && episodesList.length > 0) ? episodesList : (passedEpisodes && passedEpisodes.length > 0 ? passedEpisodes : (route.params?.episodes || []));
                const finalSeasons = passedSeasons && passedSeasons.length > 0 ? passedSeasons : (route.params?.seasons || []);
                const finalAnime = passedAnime || route.params?.anime || null;

                try {
                  navigation.replace('Watch', {
                    animeId,
                    episodeNumber,
                    episodeTitle,
                    animeTitle,
                    videoUrl: finalUrl,
                    fansub: detectedFansub,
                    fansubs: fansubs || [],
                    anilistId: finalAnilistId,
                    startAt: startAt || 0,
                    episodes: finalEps,
                    seasons: finalSeasons,
                    anime: finalAnime
                  });
                } catch (navErr) {
                  console.warn('[ResolveScreen] navigation.replace fallback to navigate:', navErr?.message);
                  navigation.navigate('Watch', {
                    animeId,
                    episodeNumber,
                    episodeTitle,
                    animeTitle,
                    videoUrl: finalUrl,
                    fansub: detectedFansub,
                    fansubs: fansubs || [],
                    anilistId: finalAnilistId,
                    startAt: startAt || 0,
                    episodes: finalEps,
                    seasons: finalSeasons,
                    anime: finalAnime
                  });
                }
              }}
              onError={(err) => {
                setErrorMsg(err || 'Video adresi alınamadı.');
                setLoading(false);
              }}
              onClose={() => navigation.goBack()}
            />
          </SafeAreaView>
        ) : (
          <View style={styles.loadingContainer}>
            <ActivityIndicator size="large" color={COLORS.accent} style={{ marginBottom: 20 }} />
            <Text style={styles.loadingTitle}>{resolvingState}</Text>
          </View>
        )
      ) : errorMsg ? (
        <View style={styles.errorContainer}>
          <Ionicons name="alert-circle" size={80} color={COLORS.error} style={styles.errorIcon} />
          <Text style={styles.errorTitle}>Hata Oluştu</Text>
          <Text style={styles.errorText}>{errorMsg}</Text>
          
          <TouchableOpacity style={styles.retryButton} onPress={checkDatabaseCache}>
            <Text style={styles.retryButtonText}>Yeniden Dene</Text>
          </TouchableOpacity>
          
          <TouchableOpacity style={styles.backLink} onPress={() => navigation.goBack()}>
            <Text style={styles.backLinkText}>Geri Dön</Text>
          </TouchableOpacity>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#000',
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#09090E',
  },
  loadingOverlay: {
    justifyContent: 'center',
    alignItems: 'center',
    padding: SPACING.xxl,
    zIndex: 9999,
  },
  loadingTitle: {
    color: '#FFF',
    fontSize: FONT_SIZES.title + 2,
    fontWeight: FONT_WEIGHTS.bold,
    marginTop: 40,
    marginBottom: SPACING.sm,
    letterSpacing: 0.5,
  },
  loadingStateText: {
    color: COLORS.accent,
    fontSize: FONT_SIZES.body,
    fontWeight: FONT_WEIGHTS.semibold,
    marginBottom: SPACING.lg,
  },
  loadingSubtitle: {
    color: COLORS.textSecondary,
    fontSize: FONT_SIZES.body - 1,
    textAlign: 'center',
    paddingHorizontal: SPACING.md,
    marginTop: 20,
    lineHeight: 18,
  },
  progressContainer: {
    height: 6,
    width: '70%',
    backgroundColor: 'rgba(255,255,255,0.08)',
    borderRadius: 3,
    overflow: 'hidden',
    marginTop: 10,
  },
  progressBar: {
    height: '100%',
    backgroundColor: COLORS.accent,
    borderRadius: 3,
  },
  cancelButton: {
    position: 'absolute',
    bottom: 50,
    padding: 10,
  },
  errorContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: SPACING.xxl,
    backgroundColor: COLORS.bgPrimary,
  },
  errorIcon: {
    marginBottom: SPACING.lg,
    ...SHADOWS.glow,
  },
  errorTitle: {
    color: '#FFF',
    fontSize: FONT_SIZES.heading,
    fontWeight: FONT_WEIGHTS.bold,
    marginBottom: SPACING.sm,
  },
  errorText: {
    color: COLORS.textSecondary,
    fontSize: FONT_SIZES.body,
    textAlign: 'center',
    marginBottom: SPACING.xxl,
    lineHeight: 20,
    paddingHorizontal: SPACING.md,
  },
  retryButton: {
    paddingVertical: SPACING.md,
    paddingHorizontal: SPACING.xxl,
    borderRadius: BORDER_RADIUS.lg,
    backgroundColor: COLORS.accent,
    ...SHADOWS.glow,
    marginBottom: SPACING.lg,
  },
  retryButtonText: {
    color: '#FFF',
    fontSize: FONT_SIZES.subtitle,
    fontWeight: FONT_WEIGHTS.bold,
  },
  backLink: {
    paddingVertical: SPACING.sm,
  },
  backLinkText: {
    color: COLORS.textSecondary,
    fontSize: FONT_SIZES.body,
    fontWeight: FONT_WEIGHTS.medium,
  },
  resolvingContainer: {
    flex: 1,
    backgroundColor: '#09090E',
  },
  webViewContainer: {
    flex: 1,
    width: '100%',
    backgroundColor: '#000',
  },
  webViewOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: '#09090E',
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 100,
    paddingHorizontal: 40,
  },
  overlayText: {
    color: '#FFF',
    fontSize: FONT_SIZES.heading,
    fontWeight: FONT_WEIGHTS.bold,
    textAlign: 'center',
    marginBottom: SPACING.xs,
    letterSpacing: 0.5,
  },
  overlayPercentText: {
    color: COLORS.accent,
    fontSize: FONT_SIZES.heading + 6,
    fontWeight: FONT_WEIGHTS.bold,
    marginBottom: 30,
  },
  progressContainerCompact: {
    height: 8,
    width: '100%',
    backgroundColor: 'rgba(255,255,255,0.08)',
    borderRadius: 4,
    overflow: 'hidden',
    marginBottom: 40,
  },
  progressBar: {
    height: '100%',
    backgroundColor: COLORS.accent,
    borderRadius: 4,
  },
  buttonRowOverlay: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    position: 'absolute',
    bottom: 50,
    width: '100%',
  },
  cancelButtonOverlay: {
    paddingVertical: 12,
    paddingHorizontal: 22,
    borderRadius: 25,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.15)',
    marginRight: 10,
  },
  cancelButtonText: {
    color: 'rgba(255, 255, 255, 0.7)',
    fontSize: FONT_SIZES.body,
    fontWeight: FONT_WEIGHTS.semibold,
  },
  manualButtonOverlay: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    paddingHorizontal: 20,
    borderRadius: 25,
    backgroundColor: 'rgba(0, 229, 255, 0.12)',
    borderWidth: 1,
    borderColor: 'rgba(0, 229, 255, 0.4)',
  },
  manualButtonHighlighted: {
    backgroundColor: 'rgba(0, 229, 255, 0.25)',
    borderColor: '#00E5FF',
    shadowColor: '#00E5FF',
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.8,
    shadowRadius: 8,
    elevation: 4,
  },
  manualButtonText: {
    color: '#00E5FF',
    fontSize: FONT_SIZES.body,
    fontWeight: FONT_WEIGHTS.bold,
  },
  debugBanner: {
    position: 'absolute',
    top: 30,
    left: 20,
    right: 20,
    backgroundColor: 'rgba(20, 20, 30, 0.95)',
    padding: 12,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#00E5FF',
    zIndex: 999,
  },
  debugBannerTitle: {
    color: '#00E5FF',
    fontSize: 12,
    fontWeight: 'bold',
    marginBottom: 4,
  },
  debugBannerSubtext: {
    color: '#0F0',
    fontSize: 11,
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
    marginTop: 2,
  },
  debugToast: {
    position: 'absolute',
    top: 90,
    backgroundColor: '#00E5FF',
    paddingVertical: 8,
    paddingHorizontal: 16,
    borderRadius: 20,
    zIndex: 1000,
  },
  debugToastText: {
    color: '#000',
    fontSize: 12,
    fontWeight: 'bold',
  },
  debugTouchIndicator: {
    backgroundColor: 'rgba(0,0,0,0.85)',
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#00E5FF',
    marginBottom: 8,
  },
  debugTouchText: {
    color: '#0F0',
    fontSize: 10,
    fontWeight: 'bold',
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
  },
  debugButtonOverlay: {
    marginBottom: 20,
    paddingVertical: 8,
    paddingHorizontal: 20,
    borderRadius: 15,
    backgroundColor: 'rgba(255, 255, 255, 0.05)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.1)',
  },
  debugButtonText: {
    color: 'rgba(255, 255, 255, 0.4)',
    fontSize: FONT_SIZES.body - 2,
    fontWeight: FONT_WEIGHTS.medium,
  },
  floatingCloseDebugButton: {
    backgroundColor: 'rgba(255, 59, 48, 0.9)',
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderRadius: 20,
    flexDirection: 'row',
    alignItems: 'center',
    zIndex: 999,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.3,
    shadowRadius: 3,
    elevation: 5,
  },
});
