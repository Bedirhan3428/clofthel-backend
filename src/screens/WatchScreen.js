import { Image } from 'expo-image';
import React, { useState, useEffect, useRef } from 'react';
import {
  View,
  Text,
  PixelRatio,
  findNodeHandle,
  StyleSheet,
  ActivityIndicator,
  TouchableOpacity,
  Dimensions,
  useWindowDimensions,
  StatusBar,
  Animated,
  ScrollView,
  Platform,
  TouchableWithoutFeedback,
  FlatList,
  Modal,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Ionicons from '@expo/vector-icons/Ionicons';
import { COLORS, SPACING, FONT_SIZES, FONT_WEIGHTS, BORDER_RADIUS, SHADOWS } from '../constants/theme';
import { addToHistory, cacheEpisodeVideoUrl, fetchEpisodeStreamFromDb, saveEpisodeStreamToDb, fetchAnimeCacheFromDb } from '../services/api';
import { fetchAnimeDetails as fetchAniListDetails, searchAnimes, fetchFullSeasonChain, fetchAniListEpisodeMetadata } from '../services/anilistService';
import { resolveEpisodeStream, searchAndExtractEpisodes } from '../services/lightweightResolver';
import { API_BASE_URL } from '../constants/config';
import TouchInjector from '../modules/TouchInjector';
import NetworkChallengeResolver from '../components/NetworkChallengeResolver';
import IntroOverlay from '../components/IntroOverlay';
import { scraperInjectedJs } from '../modules/ScraperScript';
import { shouldBlockNetworkRequest } from '../modules/ResourceFilter';
import * as ScreenOrientation from 'expo-screen-orientation';
import { getQualitySettings, saveQualitySettings } from '../utils/qualitySettings';
import { getPlayerPreferences, DEFAULT_PREFERENCES } from '../utils/preferences';
import { useAlert } from '../context/AlertContext';
import { syncFansubOffsetsWithBackend, fetchAniSkipTimes } from '../services/aniSkipService';
import { saveContinueWatching } from '../services/continueWatchingService';

let WebView = null;
if (Platform.OS !== 'web') {
  try {
    WebView = require('react-native-webview').WebView;
  } catch (e) {
    console.warn('[WatchScreen] react-native-webview not available:', e.message);
  }
}

const IS_WEB = Platform.OS === 'web';
const { width: SCREEN_WIDTH, height: SCREEN_HEIGHT } = Dimensions.get('window');

const cleanEpTitle = (title) => {
  if (!title) return '';
  return String(title).split('\n')[0].replace(/\s*İzle.*$/i, '').trim();
};

const detectSeasonFromTitle = (raw) => {
  if (!raw) return 1;
  if (/youkoso|classroom\s*of\s*the\s*elite/i.test(raw)) {
    if (/4th\s*season|4\.\s*sezon|\bseason\s*4\b|\bsezon\s*4\b/i.test(raw)) return 4;
    if (/2-nensei|2\.\s*s[ıi]n[ıi]f|2nd\s*year|second\s*year/i.test(raw)) return 4;
    if (/3rd\s*season|3\.\s*sezon|\bseason\s*3\b|\bsezon\s*3\b/i.test(raw)) return 3;
    if (/2nd\s*season|2\.\s*sezon|\bseason\s*2\b|\bsezon\s*2\b/i.test(raw)) return 2;
    if (/1st\s*season|1\.\s*sezon|\bseason\s*1\b|\bsezon\s*1\b/i.test(raw)) return 1;
  }
  const m = raw.match(/(\d+)\s*\.?\s*(?:st|nd|rd|th)?\s*(?:sezon|season)/i) ||
            raw.match(/[-_](\d+)(?:st|nd|rd|th)?[-_](?:sezon|season)/i) ||
            raw.match(/(?:sezon|season)\s*(\d+)/i);
  if (m) return parseInt(m[1], 10);
  if (/\b(?:iv|4th)\b/i.test(raw)) return 4;
  if (/\b(?:iii|3rd)\b/i.test(raw)) return 3;
  if (/\b(?:ii|2nd)\b/i.test(raw)) return 2;
  return 1;
};

const resolveAniListMedia = async ({ anilistId, animeId, animeTitle, episodeTitle, initialAnime }) => {
  let detail = null;

  // 1. Check numeric AniList ID
  let targetId = anilistId || (initialAnime?.id && typeof initialAnime.id === 'number' ? initialAnime.id : initialAnime?.anilist_id);
  if (!targetId && animeId && !isNaN(Number(animeId)) && Number(animeId) > 1000 && !/^[a-fA-F0-9]{24}$/.test(String(animeId))) {
    targetId = Number(animeId);
  }

  if (targetId) {
    try {
      detail = await fetchAniListDetails(targetId);
    } catch (e) {}
  }

  // 2. If no detail yet, search AniList with title
  if (!detail) {
    const rawSearch = animeTitle || episodeTitle || initialAnime?.title || initialAnime?.orijinal_ad || '';
    if (rawSearch) {
      const epClean = rawSearch.replace(/\s*\d+\.\s*bölüm.*$/i, '').replace(/\s*izle.*$/i, '').trim();
      const seasonNum = detectSeasonFromTitle(epClean);
      const convertedEng = epClean.replace(/(\d+)\.\s*sezon/gi, 'Season $1').replace(/sezon/gi, 'Season').trim();
      const numberEng = epClean.replace(/(\d+)\.\s*sezon/gi, '$1').trim();
      const baseTitle = epClean.replace(/\s*\d+\.\s*sezon.*$/i, '').replace(/\s*season\s*\d+.*$/i, '').trim();

      console.log(`[WatchScreen] AniList aranıyor: "${convertedEng}" (Hedef Sezon: ${seasonNum})`);
      
      let candidate = null;
      let results = await searchAnimes(convertedEng, 1, 5);
      if (results && results.length > 0) candidate = results[0];

      if (!candidate) {
        results = await searchAnimes(numberEng, 1, 5);
        if (results && results.length > 0) candidate = results[0];
      }

      if (!candidate || (seasonNum > 1 && detectSeasonFromTitle(candidate.title_english || candidate.title) !== seasonNum)) {
        results = await searchAnimes(baseTitle, 1, 10);
        if (results && results.length > 0) {
          const matchingSeason = results.find(r => detectSeasonFromTitle(r.title_english || r.title) === seasonNum);
          if (matchingSeason) candidate = matchingSeason;
          else if (!candidate) candidate = results[0];
        }
      }

      if (candidate?.id) {
        try {
          detail = await fetchAniListDetails(candidate.id) || candidate;
        } catch (e) {
          detail = candidate;
        }
      }
    }
  }

  return detail;
};

export default function WatchScreen({ route, navigation }) {
  const { width: winWidth, height: winHeight } = useWindowDimensions();
  const isDesktopWeb = IS_WEB && winWidth >= 900;
  const dynamicPlayerHeight = isDesktopWeb
    ? Math.min(Math.round((winWidth * 9) / 16), Math.round(winHeight * 0.64))
    : Math.round((winWidth * 9) / 16);
  const { 
    animeId, 
    episodeNumber: initialEpisodeNumber, 
    episodeTitle: initialEpisodeTitle, 
    videoUrl: initialVideoUrl, 
    fansub: initialFansub, 
    fansubs: initialFansubs,
    videoTimings: initialVideoTimings = null,
    anilistId: initialAnilistId,
    startAt,
    episodes: initialEpisodes,
    seasons: initialSeasons,
    anime: initialAnime
  } = route.params || {};
  const { showAlert } = useAlert();

  const [currentEpisodeNumber, setCurrentEpisodeNumber] = useState(initialEpisodeNumber);
  const [currentEpisodeTitle, setCurrentEpisodeTitle] = useState(initialEpisodeTitle);
  const [currentVideoUrl, setCurrentVideoUrl] = useState(initialVideoUrl);
  const [currentEpisodeFansub, setCurrentEpisodeFansub] = useState(initialFansub || null);
  const [currentVideoTimings, setCurrentVideoTimings] = useState(initialVideoTimings || null);
  const [currentAnilistId, setCurrentAnilistId] = useState(initialAnilistId || null);
  const [currentStartAt, setCurrentStartAt] = useState(startAt || 0);

  const [isInlineResolving, setIsInlineResolving] = useState(false);
  const [inlineResolveProgress, setInlineResolveProgress] = useState(10);
  const [inlineResolveState, setInlineResolveState] = useState('');
  const [inlineResolveUrl, setInlineResolveUrl] = useState(null);
  const [inlineTargetEp, setInlineTargetEp] = useState(null);

  const [showIntro, setShowIntro] = useState(() => !IS_WEB && Boolean(initialVideoUrl));
  const introReleasedRef = useRef(IS_WEB || !initialVideoUrl);

  const handleIntroReleaseMain = () => {
    introReleasedRef.current = true;
    if (!IS_WEB && webViewRef.current) {
      webViewRef.current.injectJavaScript('if (window.releaseIntroHold) { window.releaseIntroHold(); } true;');
    }
  };

  const handleIntroComplete = () => {
    setShowIntro(false);
  };

  useEffect(() => {
    setCurrentEpisodeNumber(initialEpisodeNumber);
    setCurrentEpisodeTitle(initialEpisodeTitle);
    setCurrentVideoUrl(initialVideoUrl);
    setCurrentEpisodeFansub(initialFansub || null);
    setCurrentVideoTimings(initialVideoTimings || null);
    if (initialAnilistId) setCurrentAnilistId(initialAnilistId);
    setCurrentStartAt(startAt || 0);
  }, [initialEpisodeNumber, initialEpisodeTitle, initialVideoUrl, initialFansub, initialVideoTimings, initialAnilistId, startAt]);

  // Bölüm açıldığında hangi fansubdan çekildiğini net şekilde logla
  useEffect(() => {
    if (!currentVideoUrl) return;
    const displayAnimeName = currentAnime?.title_english || currentAnime?.title || route.params?.animeTitle || 'Bilinmeyen Anime';
    console.log(`🎬 [WatchScreen] Bölüm Açıldı | Anime: "${displayAnimeName}" | Bölüm: ${currentEpisodeNumber} | Fansub: "${currentEpisodeFansub || 'Bilinmiyor'}" | URL: ${currentVideoUrl}`);
  }, [currentVideoUrl, currentEpisodeNumber, currentEpisodeFansub]);

  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isSeasonModalVisible, setIsSeasonModalVisible] = useState(false);
  const [settingsTab, setSettingsTab] = useState('main'); // 'main' | 'quality' | 'speed'
  const [qualityLevels, setQualityLevels] = useState([]);
  const [selectedQuality, setSelectedQuality] = useState(-1);
  const [selectedSpeed, setSelectedSpeed] = useState(1.0);
  const [currentQualityLabel, setCurrentQualityLabel] = useState('Otomatik');
  const [currentSpeedLabel, setCurrentSpeedLabel] = useState('1.0x');

  const [isLandscape, setIsLandscape] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [clarityMode, setClarityMode] = useState('off');

  const [episodes, setEpisodes] = useState(initialEpisodes || route.params?.episodes || []);
  const [seasons, setSeasons] = useState(initialSeasons || route.params?.seasons || []);
  const [currentAnime, setCurrentAnime] = useState(initialAnime || route.params?.anime || null);
  const [isFixingAnilist, setIsFixingAnilist] = useState(false);
  const [playerPrefs, setPlayerPrefs] = useState(DEFAULT_PREFERENCES);
  const [aniSkipData, setAniSkipData] = useState(null);
  const [fansubOffsetSeconds, setFansubOffsetSeconds] = useState(0);
  const currentVideoDurationRef = useRef(0);

  useEffect(() => {
    if (route.params?.episodes && route.params.episodes.length > 0) {
      setEpisodes(route.params.episodes);
    }
  }, [route.params?.episodes]);

  useEffect(() => {
    if (route.params?.seasons && route.params.seasons.length > 0) {
      setSeasons(route.params.seasons);
    }
  }, [route.params?.seasons]);

  // 0. If WatchScreen opened from Continue Watching without episodes list, fetch episodes automatically (DB first, then site)
  const episodesAutoFetchedRef = useRef(false);
  useEffect(() => {
    if (episodes && episodes.length > 0) return;
    if (episodesAutoFetchedRef.current) return;

    const activeAniId =
      currentAnilistId ||
      currentAnime?.anilist_id ||
      (typeof currentAnime?.id === 'number' ? currentAnime.id : null) ||
      (animeId && !isNaN(Number(animeId)) && !/^[a-fA-F0-9]{24}$/.test(String(animeId)) ? Number(animeId) : null);
    const activeTitle =
      currentAnime?.title_english ||
      currentAnime?.title ||
      currentAnime?.title_romaji ||
      route.params?.animeTitle ||
      '';

    if (!activeAniId && !activeTitle) return;
    episodesAutoFetchedRef.current = true;

    let cancelled = false;
    (async () => {
      try {
        // 1. Fast path: MongoDB cache
        if (activeAniId) {
          const dbCache = await fetchAnimeCacheFromDb(activeAniId).catch(() => null);
          if (!cancelled && dbCache && Array.isArray(dbCache.episodes) && dbCache.episodes.length > 0) {
            const normalized = dbCache.episodes.map((e) => ({
              _id: `${activeAniId}_${e.number || e.episode_number}`,
              episode_number: e.number || e.episode_number,
              episode_title: e.title || e.episode_title || `${e.number || e.episode_number}. Bölüm`,
              url: e.url || '',
              thumbnail: e.thumbnail || currentAnime?.bannerImage || currentAnime?.coverImage || null,
              stream_url: e.stream_url || e.m3u8_url || null,
              fansub: e.fansub || null,
              release_date: e.release_date || null,
            }));
            setEpisodes(normalized);
            console.log(`💾 [WatchScreen] Devam Et için ${normalized.length} bölüm DB'den yüklendi.`);
            return;
          }
        }

        // 2. Fallback: live catalog/episodes JSON API
        if (activeTitle) {
          const res = await searchAndExtractEpisodes(
            {
              anilist_id: activeAniId,
              idMal: currentAnime?.idMal || currentAnime?.mal_id || null,
              title: activeTitle,
              title_romaji: currentAnime?.title_romaji || activeTitle,
              title_english: currentAnime?.title_english || activeTitle,
              format: currentAnime?.format || 'TV',
            },
            1
          ).catch(() => null);
          const pool = res?.allEpisodes?.length ? res.allEpisodes : res?.episodes;
          if (!cancelled && Array.isArray(pool) && pool.length > 0) {
            const normalized = pool.map((e) => ({
              _id: `${activeAniId || animeId}_${e.number || e.episode_number}`,
              episode_number: e.number || e.episode_number,
              episode_title: e.title || e.episode_title || `${e.number || e.episode_number}. Bölüm`,
              url: e.url || '',
              thumbnail: e.thumbnail || currentAnime?.bannerImage || currentAnime?.coverImage || null,
              stream_url: e.stream_url || e.m3u8_url || null,
              fansub: e.fansub || null,
              release_date: e.release_date || null,
            }));
            setEpisodes(normalized);
            console.log(`🎬 [WatchScreen] Devam Et için ${normalized.length} bölüm siteden yüklendi.`);
          }
        }
      } catch (err) {
        console.warn('[WatchScreen] Auto-load episodes error:', err.message);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [episodes.length, currentAnilistId, currentAnime, animeId, route.params?.animeTitle]);

  useEffect(() => {
    syncFansubOffsetsWithBackend().catch(() => {});
  }, []);

  // 1. Fetch full anime detail from AniList on mount
  useEffect(() => {
    let isMounted = true;
    const loadDetail = async () => {
      try {
        console.log('[WatchScreen] AniList bilgileri sorgulanıyor...');
        const anilistDetail = await resolveAniListMedia({
          anilistId: currentAnilistId || initialAnilistId || route.params?.anilistId,
          animeId,
          animeTitle: route.params?.animeTitle,
          episodeTitle: initialEpisodeTitle || currentEpisodeTitle,
          initialAnime
        });

        if (anilistDetail && isMounted) {
          console.log(`[WatchScreen] AniList detayları yüklendi: ${anilistDetail.title_english || anilistDetail.title} (ID: ${anilistDetail.id})`);
          setCurrentAnime(anilistDetail);
          setCurrentAnilistId(anilistDetail.id || anilistDetail.anilist_id);

          // AniList / Kitsu bölüm başlıkları ile mevcut başlığı ve bölüm listesini sezona özel olarak zenginleştir
          const sNum = detectSeasonFromTitle(currentEpisodeTitle || route.params?.episodeTitle || anilistDetail.title_english || anilistDetail.title, 1);
          fetchAniListEpisodeMetadata(anilistDetail.id || anilistDetail.anilist_id, anilistDetail.title_english || anilistDetail.title, sNum).then(meta => {
            if (meta && Object.keys(meta).length > 0 && isMounted) {
              const currentMeta = meta[currentEpisodeNumber];
              if (currentMeta?.title) {
                const cleanCurrent = cleanEpTitle(currentEpisodeTitle);
                if (!cleanCurrent || !cleanCurrent.includes(' - ') || /izle/i.test(cleanCurrent)) {
                  setCurrentEpisodeTitle(`${currentEpisodeNumber}. Bölüm - ${currentMeta.title}`);
                }
              }

              setEpisodes(prev => {
                if (!prev || prev.length === 0) return prev;
                return prev.map(ep => {
                  const m = meta[ep.episode_number];
                  if (!m) return ep;
                  return {
                    ...ep,
                    episode_title: `${ep.episode_number}. Bölüm - ${m.title}`,
                    thumbnail: m.thumbnail || ep.thumbnail
                  };
                });
              });
            }
          }).catch(() => {});

          // If seasons not provided, automatically fetch the full franchise season chain from AniList
          if (!seasons || seasons.length === 0) {
            try {
              const chain = await fetchFullSeasonChain(anilistDetail);
              if (chain && chain.length > 0 && isMounted) {
                setSeasons(chain);
              }
            } catch (chainErr) {
              console.log('[WatchScreen] Season chain walk error:', chainErr.message);
            }
          }
        }
      } catch (err) {
        console.warn('[WatchScreen] Detail load error:', err);
      }
    };
    loadDetail();
    return () => { isMounted = false; };
  }, [animeId, initialAnilistId, route.params?.animeTitle]);

  // 2. Resolve AniList ID and load AniSkip times strictly using THIS video's fansub intro offset
  useEffect(() => {
    let isCancelled = false;
    const loadSkipTimes = async () => {
      if (!currentEpisodeNumber) return;
      // Clear stale skip times from any previous episode immediately
      setAniSkipData(null);
      setFansubOffsetSeconds(0);
      try {
        const isNumericId = (id) => id && !isNaN(Number(id)) && Number(id) > 0 && !/^[a-fA-F0-9]{24}$/.test(String(id));
        let anilistId = isNumericId(currentAnilistId)
          ? Number(currentAnilistId)
          : (isNumericId(currentAnime?.anilist_id)
              ? Number(currentAnime.anilist_id)
              : (isNumericId(currentAnime?.id) ? Number(currentAnime.id) : null));

        let resolved = null;
        // If AniList ID not resolved yet, attempt resolution using title
        if (!anilistId) {
          const targetTitle = currentAnime?.title_english || currentAnime?.title || route.params?.animeTitle || currentEpisodeTitle;
          if (targetTitle) {
            resolved = await resolveAniListMedia({
              anilistId: null,
              animeId,
              animeTitle: targetTitle,
              episodeTitle: currentEpisodeTitle,
              initialAnime
            });
            if (resolved?.id && !isCancelled) {
              anilistId = resolved.id;
              setCurrentAnilistId(resolved.id);
            }
          }
        }

        if (anilistId) {
          // Determine THIS video's exact fansub first (never mix other fansubs when video fansub is known!)
          const detectedFansubTag = (currentEpisodeTitle || '').match(/\[(.*?)\]/)?.[1] || null;
          const videoFansub = currentEpisodeFansub || detectedFansubTag || null;
          const fallbackFansubs = [];
          if (!videoFansub) {
            if (Array.isArray(currentAnime?.fansubs)) fallbackFansubs.push(...currentAnime.fansubs);
            if (Array.isArray(initialFansubs)) fallbackFansubs.push(...initialFansubs);
          }

          // Multi-season handling: check if current episode belongs to a specific season in seasons chain
          let targetMalId = resolved?.idMal || resolved?.mal_id || currentAnime?.idMal || currentAnime?.mal_id || null;
          let targetAnilistId = anilistId;
          const fallbackMalIds = [];

          if (targetMalId) fallbackMalIds.push(targetMalId);

          const detectedSeasonNum = detectSeasonFromTitle(currentEpisodeTitle || String(currentEpisodeNumber), 1);
          if (Array.isArray(seasons) && seasons.length > 0) {
            seasons.forEach(s => {
              const sMal = s.idMal || s.mal_id;
              if (sMal && !fallbackMalIds.includes(sMal)) fallbackMalIds.push(sMal);
            });

            if (detectedSeasonNum > 1) {
              const matchingSeason = seasons.find(s => 
                s.season_number === detectedSeasonNum || 
                s.season === detectedSeasonNum || 
                detectSeasonFromTitle(s.title || s.title_english || '', 1) === detectedSeasonNum
              );
              if (matchingSeason) {
                if (matchingSeason.idMal || matchingSeason.mal_id) {
                  targetMalId = matchingSeason.idMal || matchingSeason.mal_id;
                }
                if (matchingSeason.id || matchingSeason.anilist_id) {
                  targetAnilistId = matchingSeason.id || matchingSeason.anilist_id;
                }
              }
            }
          }

          console.log(`🎬 [WatchScreen AniSkip] Hesaplanıyor | AniList: ${targetAnilistId} | MAL: ${targetMalId || 'Oto'} | Bölüm: ${currentEpisodeNumber} | Video Fansub: "${videoFansub || 'Bilinmiyor'}"`);

          const skipTimes = await fetchAniSkipTimes({
            anilistId: targetAnilistId,
            episodeNumber: currentEpisodeNumber,
            episodeTitle: currentEpisodeTitle,
            episodeLength: 0,
            videoFansub,
            fansubList: fallbackFansubs,
            videoTimings: currentVideoTimings,
            malId: targetMalId,
            fallbackMalIds
          });

          if (!isCancelled && skipTimes) {
            setAniSkipData(skipTimes);
            setFansubOffsetSeconds(skipTimes.fansubOffset || 0);
            sendControlCommand('setSkipTimes', skipTimes);
          } else if (!isCancelled) {
            sendControlCommand('setSkipTimes', null);
          }
        } else {
          console.log(`ℹ️ [WatchScreen AniSkip] No numeric AniList ID available for anime ${animeId} yet.`);
        }
      } catch (e) {
        console.warn('[WatchScreen AniSkip] Error loading skip times:', e.message);
      }
    };

    loadSkipTimes();
    return () => { isCancelled = true; };
  }, [animeId, currentAnilistId, currentAnime, currentEpisodeNumber, currentEpisodeFansub, currentVideoTimings, currentEpisodeTitle, seasons]);

  useEffect(() => {
    const loadPrefs = async () => {
      try {
        const prefs = await getPlayerPreferences();
        setPlayerPrefs(prefs);
        setClarityMode(prefs.clarityMode);
        setSelectedSpeed(prefs.defaultSpeed);
        setCurrentSpeedLabel(prefs.defaultSpeed === 1.0 ? 'Normal (1.0x)' : `${prefs.defaultSpeed}x`);
        sendControlCommand('applyPlayerPrefs', prefs);
      } catch (err) {
        console.warn('[WatchScreen] Failed to load player preferences:', err);
      }
    };
    loadPrefs();

    const unsubscribe = navigation?.addListener ? navigation.addListener('focus', loadPrefs) : null;
    return () => {
      if (unsubscribe) unsubscribe();
    };
  }, [navigation]);

  const slideAnim = useRef(new Animated.Value(400)).current;
  const webViewRef = useRef(null);
  const bgWebViewRef = useRef(null);     // Arka plandaki N+1, N+2 kazayıcı için
  const inlineWebViewRef = useRef(null); // Oyuncu içindeki geçiş kazayıcı için
  const currentVideoTimeRef = useRef(startAt || 0);
  const wasPausedBySettings = useRef(false);
  const saveIntervalRef = useRef(null);

  useEffect(() => {
    const updateDimensions = () => {
      const { width, height } = Dimensions.get('window');
      setIsLandscape(width > height);
    };

    updateDimensions();
    const subscription = Dimensions.addEventListener('change', updateDimensions);
    return () => {
      subscription.remove();
    };
  }, []);

  useEffect(() => {
    if (isSettingsOpen) {
      wasPausedBySettings.current = true;
      Animated.spring(slideAnim, {
        toValue: 0,
        tension: 65,
        friction: 10,
        useNativeDriver: !IS_WEB,
      }).start();
    } else {
      Animated.timing(slideAnim, {
        toValue: 400,
        duration: 200,
        useNativeDriver: !IS_WEB,
      }).start();
      
      if (wasPausedBySettings.current) {
        sendControlCommand('playVideo', null);
        wasPausedBySettings.current = false;
      }
    }
  }, [isSettingsOpen]);

  useEffect(() => {
    return () => {
      if (Platform.OS !== 'web') {
        ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.PORTRAIT_UP).catch(err => {
          console.warn('[WatchScreen] ScreenOrientation lock portrait failed on unmount:', err);
        });
        if (Platform.OS === 'android') {
          try {
            const NavigationBar = require('expo-navigation-bar');
            NavigationBar.setVisibilityAsync("visible").catch(() => {});
          } catch (e) {}
        }
      }
    };
  }, []);

  // Fetch clean episode title from AniList in the background
  useEffect(() => {
    loadEpisodeTitle();
  }, [currentEpisodeNumber]);

  const loadEpisodeTitle = async () => {
    try {
      const detail = await fetchAnimeDetail(animeId);
      if (detail && detail.streamingEpisodes) {
        const cleanSearchPattern = `episode ${currentEpisodeNumber}`;
        const foundEp = detail.streamingEpisodes.find(ep => {
          const cleanTitle = ep.title.toLowerCase();
          return cleanTitle.startsWith(cleanSearchPattern) || 
                 cleanTitle.includes(`episode ${currentEpisodeNumber} `) || 
                 cleanTitle === cleanSearchPattern;
        });
        
        if (foundEp) {
          let cleanTitle = foundEp.title;
          const prefixRegex = new RegExp(`^episode\\s+${currentEpisodeNumber}\\s*-\\s*`, 'i');
          cleanTitle = cleanTitle.replace(prefixRegex, '');
          const exactRegex = new RegExp(`^episode\\s+${currentEpisodeNumber}$`, 'i');
          if (exactRegex.test(cleanTitle)) {
            cleanTitle = `${currentEpisodeNumber}. Bölüm`;
          }

          if (cleanTitle && cleanTitle !== `${currentEpisodeNumber}. Bölüm`) {
            setCurrentEpisodeTitle(cleanTitle);
            try {
              await fetch(`${API_BASE_URL}/animes/${animeId}/currentEpisodeNumber/title`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ title: cleanTitle })
              });
            } catch (saveErr) {
              console.warn('[WatchScreen] Failed to save episode title:', saveErr);
            }
          }
        }
      }
    } catch (e) {
      console.warn('[WatchScreen] AniList title fetch failed:', e);
    }
  };

  useEffect(() => {
    const persistProgress = (timeSec, forceServer = false) => {
      const epObj = episodes.find(e => e.episode_number === currentEpisodeNumber);
      const activeAniId = currentAnilistId || currentAnime?.anilist_id || currentAnime?.id || null;
      const displayTitle = currentAnime?.title_english || currentAnime?.title || route.params?.animeTitle || 'Anime';
      const coverImg = currentAnime?.coverImage || currentAnime?.cover_image || null;
      const bannerImg = currentAnime?.bannerImage || currentAnime?.banner_image || null;
      const epUrl = epObj?.url || route.params?.episodeUrl || null;
      const epTitle = currentEpisodeTitle || `${currentEpisodeNumber}. Bölüm`;
      const safeTime = Math.floor(timeSec || 0);
      const safeDur = Math.floor(currentVideoDurationRef.current || 0);

      saveContinueWatching({
        animeId,
        anilistId: activeAniId,
        animeTitle: displayTitle,
        episodeNumber: currentEpisodeNumber,
        episodeTitle: epTitle,
        coverImage: coverImg,
        bannerImage: bannerImg,
        episodeUrl: epUrl,
        streamUrl: currentVideoUrl || null,
        fansub: currentEpisodeFansub || null,
        currentTime: safeTime,
        duration: safeDur,
        episodes: episodes,
        seasons: seasons,
      });

      if (forceServer || safeTime > 5) {
        addToHistory({
          animeId,
          anilistId: activeAniId,
          animeTitle: displayTitle,
          coverImage: coverImg,
          bannerImage: bannerImg,
          episode: currentEpisodeNumber,
          episodeTitle: epTitle,
          episodeUrl: epUrl,
          streamUrl: currentVideoUrl || null,
          fansub: currentEpisodeFansub || null,
          currentTime: safeTime,
          duration: safeDur,
        });
      }
    };

    // Bölüm açılır açılmaz yerel ve sunucu "İzlemeye Devam Et" listesine kaydet
    persistProgress(currentVideoTimeRef.current || currentStartAt || 0, true);

    // Her 15 saniyede bir izleme pozisyonunu yerel ve backend'e kaydet
    saveIntervalRef.current = setInterval(() => {
      const time = currentVideoTimeRef.current;
      if (time > 5) {
        persistProgress(time);
      }
    }, 15000);

    return () => {
      // Ekrandan çıkarken son pozisyonu kaydet
      const time = currentVideoTimeRef.current;
      if (time > 5) {
        persistProgress(time);
      }
      if (saveIntervalRef.current) clearInterval(saveIntervalRef.current);
    };
  }, [animeId, currentEpisodeNumber, currentEpisodeTitle, currentVideoUrl, currentEpisodeFansub, currentAnilistId, currentAnime, episodes, seasons]);

  const [backgroundResolveUrl, setBackgroundResolveUrl] = useState(null);
  const [backgroundTargetEp, setBackgroundTargetEp] = useState(null);

  const checkAndResolveEp = async (epNum) => {
    try {
      const epObj = episodes.find(e => e.episode_number === epNum);
      const activeAniId = currentAnilistId || currentAnime?.anilist_id || currentAnime?.id || null;
      if (epObj?.stream_url || epObj?.m3u8_url) return true;
      const dbCheck = await fetchEpisodeStreamFromDb({ anilistId: activeAniId, animeId, episodeNumber: epNum });
      if (dbCheck?.found && dbCheck.streamUrl) return true;
      if (epObj?.url) {
        const res = await resolveEpisodeStream(epObj.url, playerPrefs?.fansubPriority);
        if (res?.streamUrl) {
          saveEpisodeStreamToDb({
            anilistId: activeAniId,
            animeId,
            animeTitle: currentAnime?.title || route.params?.animeTitle,
            titleRomaji: currentAnime?.title_romaji,
            titleEnglish: currentAnime?.title_english,
            episodeNumber: epNum,
            episodeTitle: epObj.episode_title || `${epNum}. Bölüm`,
            episodeUrl: epObj.url,
            streamUrl: res.streamUrl,
            m3u8Url: res.streamUrl,
            fansub: res.fansub || null,
            provider: res.provider || 'AitrVip',
          }).catch(() => {});
          return true;
        }
      }
    } catch (err) {
      console.warn('[WatchScreen Background Queue] checkAndResolveEp failed:', err.message);
    }
    return false;
  };

  const startBackgroundResolution = async () => {
    try {
      const nextEp1 = parseInt(currentEpisodeNumber, 10) + 1;
      const nextEp2 = parseInt(currentEpisodeNumber, 10) + 2;

      console.log(`[WatchScreen Background Queue] Starting pre-scraping checklist. Current episode: ${currentEpisodeNumber}`);
      
      const resolved1 = await checkAndResolveEp(nextEp1);
      if (resolved1) {
        await checkAndResolveEp(nextEp2);
      }
    } catch(err) {
      console.warn('[WatchScreen Background Queue] Queue check failed:', err.message);
    }
  };

  useEffect(() => {
    setBackgroundResolveUrl(null);
    setBackgroundTargetEp(null);

    // 18 seconds delay from video start
    const delayTimer = setTimeout(() => {
      startBackgroundResolution();
    }, 18000);

    return () => clearTimeout(delayTimer);
  }, [currentEpisodeNumber]);

  const handleBackgroundWebViewMessage = async (event) => {
    try {
      const data = JSON.parse(event.nativeEvent.data);
      if (data.type === 'log') {
        console.log(`[Bg Scraper Log for Ep ${backgroundTargetEp}]`, data.message);
      } else if (data.type === 'resolved') {
        const resolvedUrl = data.videoUrl;
        const resolvedFansub = data.fansub || null;
        console.log(`[Bg Scraper Ep ${backgroundTargetEp}] Resolved source:`, resolvedUrl, `(Fansub: ${resolvedFansub || 'N/A'})`);
        
        const resolvedEp = backgroundTargetEp;
        setBackgroundResolveUrl(null);
        setBackgroundTargetEp(null);

        // If we resolved N+1, proceed to N+2
        if (resolvedEp === parseInt(currentEpisodeNumber, 10) + 1) {
          setTimeout(() => {
            checkAndResolveEp(parseInt(currentEpisodeNumber, 10) + 2);
          }, 2000);
        }
      } else if (data.type === 'noSource' || data.type === 'error') {
        console.warn(`[Bg Scraper Ep ${backgroundTargetEp}] Resolution failed:`, data.message);
        setBackgroundResolveUrl(null);
        setBackgroundTargetEp(null);
      } else if (data.type === 'native_touch') {
        const { x, y, cssX, cssY, dpr, url } = data;
        if (TouchInjector && bgWebViewRef.current) {
          const reactTag = findNodeHandle(bgWebViewRef.current);
          if (reactTag) {
            const scale = PixelRatio.get();
            const scaledX = x / scale;
            const scaledY = y / scale;

            console.log(`[Bg Scraper Touch Fix] Density: ${scale} | DPR: ${dpr} | Scaled X:${scaledX} Y:${scaledY}`);
            
            fetch(`${API_BASE_URL}/internal/debug-log`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                action: 'bg_captcha_touch_event',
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
                episodeNumber: backgroundTargetEp,
                timestamp: Date.now()
              })
            }).catch(err => console.log('[Bg Debug Log Error]', err.message));

            setTimeout(() => {
              TouchInjector.simulateTouch(reactTag, scaledX, scaledY)
                .then(res => console.log('[Bg Touch Success]', res))
                .catch(err => console.error('[Bg Touch Error]', err));
            }, 25);
          }
        }
      }
    } catch(err) {
      console.error('[Bg Scraper Message Parse Error]', err);
    }
  };

  const handleTransitionToEpisode = async (epNum) => {
    if (epNum === currentEpisodeNumber && !isInlineResolving) return;

    // 1. Cancel background pre-resolution if running
    setBackgroundResolveUrl(null);
    setBackgroundTargetEp(null);
    
    // 2. Pause current video playback
    sendControlCommand('pauseVideo', null);
    
    // 3. Set inline resolving state
    setIsInlineResolving(true);
    setInlineResolveProgress(15);
    setInlineResolveState('Bölüm kontrol ediliyor...');
    setInlineTargetEp(epNum);
    
    // Try to find the episode title from episodes array
    let epObj = episodes.find(e => e.episode_number === epNum);
    let epTitle = epObj ? epObj.episode_title : `${epNum}. Bölüm`;
    let targetUrl = epObj?.url;

    // Fallback: If targetUrl is missing, try generating from existing episode URL
    if (!targetUrl && episodes.length > 0) {
      const sampleUrl = episodes.find(e => e.url)?.url;
      if (sampleUrl) {
        targetUrl = sampleUrl.replace(/(\d+)-bolum-izle/i, `${epNum}-bolum-izle`);
      }
    }

    if (!targetUrl) {
      showAlert("Hata", `${epNum}. bölüm izleme adresi bulunamadı.`);
      setIsInlineResolving(false);
      setInlineResolveUrl(null);
      setInlineTargetEp(null);
      return;
    }

    console.log(`🎬 [WatchScreen] Bölüm ${epNum} geçişi başlatılıyor -> URL: ${targetUrl}`);

    try {
      setInlineResolveState('Veritabanı kontrol ediliyor...');
      setInlineResolveProgress(20);

      const activeAniId = currentAnilistId || currentAnime?.anilist_id || currentAnime?.id || null;
      const epObjForCache = episodes.find(e => e.episode_number === epNum);
      let cachedStream = epObjForCache?.stream_url || epObjForCache?.m3u8_url || null;
      let cachedFansub = epObjForCache?.fansub || null;

      if (!cachedStream) {
        const dbLookup = await fetchEpisodeStreamFromDb({
          anilistId: activeAniId,
          animeId,
          episodeNumber: epNum,
        });
        if (dbLookup?.found && dbLookup.streamUrl) {
          cachedStream = dbLookup.streamUrl;
          cachedFansub = dbLookup.fansub || null;
        }
      }

      if (cachedStream) {
        let streamFinal = cachedStream;
        if (streamFinal.startsWith('sibnet-direct:')) {
          streamFinal = streamFinal.replace('sibnet-direct:', '');
        } else if (streamFinal.startsWith('sibnet:')) {
          const sId = streamFinal.replace('sibnet:', '');
          streamFinal = `${API_BASE_URL}/animes/sibnet-proxy?sibnetId=${sId}`;
        }

        console.log(`💾 [WatchScreen DB HIT] Bölüm ${epNum} veritabanından yüklendi | Fansub: "${cachedFansub || 'Bilinmiyor'}" | URL: ${streamFinal}`);
        setCurrentEpisodeNumber(epNum);
        setCurrentEpisodeTitle(cleanEpTitle(epTitle));
        setCurrentVideoUrl(streamFinal);
        setCurrentEpisodeFansub(cachedFansub);
        setCurrentVideoTimings(null);
        setCurrentStartAt(0);
        setIsInlineResolving(false);
        setInlineResolveUrl(null);
        setInlineTargetEp(null);
        return;
      }

      setInlineResolveState('Akış taranıyor...');
      setInlineResolveProgress(35);

      // 1. Fast Path: Direct stream extraction (takes ~50-150ms)
      try {
        const directStream = await resolveEpisodeStream(targetUrl, playerPrefs?.fansubPriority);
        if (directStream?.maintenance) {
          setIsInlineResolving(false);
          setInlineResolveUrl(null);
          setInlineTargetEp(null);
          showAlert('Sunucu Bakımda', 'Video kaynağı şu an bakımda. Lütfen daha sonra tekrar deneyin.');
          return;
        }
        if (directStream?.streamUrl) {
          const rawStreamToSave = directStream.streamUrl;
          let streamFinal = directStream.streamUrl;
          if (streamFinal.startsWith('sibnet-direct:')) {
            streamFinal = streamFinal.replace('sibnet-direct:', '');
          } else if (streamFinal.startsWith('sibnet:')) {
            const sId = streamFinal.replace('sibnet:', '');
            streamFinal = `${API_BASE_URL}/animes/sibnet-proxy?sibnetId=${sId}`;
          }

          console.log(`⚡ [WatchScreen Fast Path] Bölüm ${epNum} akışı bulundu | Fansub: "${directStream.fansub || 'Bilinmiyor'}" | Oynatıcı: ${directStream.provider || 'HLS'} | URL: ${streamFinal}`);

          // Background async cache to MongoDB (stream + m3u8 + fansub)
          saveEpisodeStreamToDb({
            anilistId: activeAniId,
            animeId,
            animeTitle: currentAnime?.title || route.params?.animeTitle,
            titleRomaji: currentAnime?.title_romaji,
            titleEnglish: currentAnime?.title_english,
            episodeNumber: epNum,
            episodeTitle: cleanEpTitle(epTitle),
            episodeUrl: targetUrl,
            streamUrl: rawStreamToSave,
            m3u8Url: rawStreamToSave,
            fansub: directStream.fansub || null,
            provider: directStream.provider || 'AitrVip',
          }).catch(() => {});

          setCurrentEpisodeNumber(epNum);
          setCurrentEpisodeTitle(cleanEpTitle(epTitle));
          setCurrentVideoUrl(streamFinal);
          setCurrentEpisodeFansub(directStream.fansub || null);
          setCurrentVideoTimings(
            (directStream.introStart != null && directStream.introEnd != null)
              ? { introStart: directStream.introStart, introEnd: directStream.introEnd, outroStart: directStream.outroStart ?? null, outroEnd: directStream.outroEnd ?? null }
              : null
          );
          setCurrentStartAt(0);

          setIsInlineResolving(false);
          setInlineResolveUrl(null);
          setInlineTargetEp(null);
          return;
        }
      } catch (fastErr) {
        console.warn('[WatchScreen Fast Path] Direct extract missed:', fastErr.message);
      }

      // 2. Full Resolver Path: Launch NetworkChallengeResolver with Section 4
      setInlineResolveProgress(50);
      setInlineResolveState('Video oynatıcı hazırlanıyor...');
      setInlineResolveUrl(targetUrl);
    } catch (err) {
      console.warn('[WatchScreen inline resolve] failed:', err);
      showAlert("Hata", "Ağ hatası oluştu.");
      setIsInlineResolving(false);
      setInlineResolveUrl(null);
      setInlineTargetEp(null);
    }
  };

  const handleInlineWebViewMessage = async (event) => {
    try {
      const data = JSON.parse(event.nativeEvent.data);
      if (data.type === 'log') {
        console.log(`[Inline Scraper Log for Ep ${inlineTargetEp}]`, data.message);
        const msg = data.message.toLowerCase();
        if (msg.includes('sayfa')) {
          setInlineResolveProgress(25);
          setInlineResolveState('Sayfa yükleniyor...');
        } else if (msg.includes('iframe') || msg.includes('yok')) {
          setInlineResolveProgress(40);
          setInlineResolveState('Video oynatıcı aranıyor...');
        } else if (msg.includes('captcha tespit')) {
          setInlineResolveProgress(60);
          setInlineResolveState('Bağlantı kuruluyor...');
        } else if (msg.includes('tekrar')) {
          setInlineResolveProgress(75);
          setInlineResolveState('Yeniden deneniyor...');
        } else if (msg.includes('tiklaniyor') || msg.includes('tıklanıyor') || msg.includes('basildi')) {
          setInlineResolveProgress(90);
          setInlineResolveState('Bölüm başlatılıyor...');
        }
      } else if (data.type === 'resolved') {
        const resolvedUrl = data.videoUrl;
        const resolvedFansub = data.fansub || null;
        console.log(`[Inline Scraper Ep ${inlineTargetEp}] Resolved source:`, resolvedUrl, `(Fansub: ${resolvedFansub || 'N/A'})`);
        setInlineResolveProgress(100);

        let finalUrl = resolvedUrl;
        if (finalUrl.startsWith('sibnet-direct:')) {
          finalUrl = finalUrl.replace('sibnet-direct:', '');
        } else if (finalUrl.startsWith('sibnet:')) {
          const sibnetId = finalUrl.replace('sibnet:', '');
          finalUrl = `${API_BASE_URL}/animes/sibnet-proxy?sibnetId=${sibnetId}`;
        }

        const epObj = episodes.find(e => e.episode_number === inlineTargetEp);
        const epTitle = epObj ? epObj.episode_title : `${inlineTargetEp}. Bölüm`;

        setCurrentEpisodeNumber(inlineTargetEp);
        setCurrentEpisodeTitle(epTitle);
        setCurrentVideoUrl(finalUrl);
        setCurrentEpisodeFansub(resolvedFansub);
        setCurrentStartAt(0); // Transitioned episode always starts at 0
        
        setIsInlineResolving(false);
        setInlineResolveUrl(null);
        setInlineTargetEp(null);
      } else if (data.type === 'noSource' || data.type === 'error') {
        console.warn(`[Inline Scraper Ep ${inlineTargetEp}] Resolution failed:`, data.message);
        showAlert("Hata", data.message || "Bölüm yüklenemedi.");
        setIsInlineResolving(false);
        setInlineResolveUrl(null);
        setInlineTargetEp(null);
      } else if (data.type === 'native_touch') {
        const { x, y } = data;
        if (TouchInjector && inlineWebViewRef.current) {
          const reactTag = findNodeHandle(inlineWebViewRef.current);
          if (reactTag) {
            const scale = PixelRatio.get();
            const scaledX = x / scale;
            const scaledY = y / scale;

            console.log(`[Inline Scraper Touch Fix] Ölçeklendi X:${scaledX} Y:${scaledY}`);
            
            setTimeout(() => {
              TouchInjector.simulateTouch(reactTag, scaledX, scaledY)
                .then(res => console.log('[Inline Touch Success]', res))
                .catch(err => console.error('[Inline Touch Error]', err));
            }, 25);
          }
        }
      }
    } catch(err) {
      console.error('[Inline Scraper Message Parse Error]', err);
    }
  };

  const handleFixAnilist = async () => {
    setIsFixingAnilist(true);
    try {
      const anilistDetail = await resolveAniListMedia({
        anilistId: null, // force fresh search
        animeId,
        animeTitle: route.params?.animeTitle || currentAnime?.title,
        episodeTitle: currentEpisodeTitle,
        initialAnime: null
      });

      if (anilistDetail) {
        setCurrentAnime(anilistDetail);
        setCurrentAnilistId(anilistDetail.id || anilistDetail.anilist_id);

        try {
          const chain = await fetchFullSeasonChain(anilistDetail);
          if (chain && chain.length > 0) {
            setSeasons(chain);
          }
        } catch (chainErr) {
          console.log('[WatchScreen] Season chain fetch error:', chainErr.message);
        }

        showAlert("Başarılı", `AniList verileri güncellendi: ${anilistDetail.title_english || anilistDetail.title}`);
      } else {
        showAlert("Bilgi", "AniList eşleşmesi bulunamadı.");
      }
    } catch (e) {
      console.warn('[WatchScreen] Fix AniList error:', e);
      showAlert("Hata", "AniList verileri güncellenirken sorun oluştu.");
    } finally {
      setIsFixingAnilist(false);
    }
  };

  const sendControlCommand = (command, val) => {
    if (Platform.OS === 'web') {
      try {
        if (webViewRef.current && webViewRef.current.contentWindow) {
          webViewRef.current.contentWindow.postMessage(
            JSON.stringify({ type: command, value: val }),
            '*'
          );
        }
      } catch (e) {
        console.warn('[WatchScreen] Failed to post message to web player:', e);
      }
    } else {
      const valJs = typeof val === 'string' && (val.startsWith('{') || val.startsWith('[') || val.startsWith('"') || val.startsWith("'"))
        ? val
        : JSON.stringify(val);
      webViewRef.current?.injectJavaScript(`if (window.${command}) { window.${command}(${valJs}); } true;`);
    }
  };

  // WebView Message Broker
  const handleWebViewMessage = async (event) => {
    try {
      const data = JSON.parse(event.nativeEvent.data);
      if (data.type !== 'timeupdate') {
        console.log('[WebView Player Log]', data.type);
      }

      if (data.type === 'playerReady') {
        if (introReleasedRef.current && !IS_WEB && webViewRef.current) {
          webViewRef.current.injectJavaScript('if (window.releaseIntroHold) { window.releaseIntroHold(); } true;');
        }
        console.log('[WatchScreen] Player is ready. Syncing skip times & prefs...');
        if (aniSkipData) {
          sendControlCommand('setSkipTimes', aniSkipData);
        }
        if (playerPrefs) {
          sendControlCommand('applyPlayerPrefs', { ...playerPrefs, clarityMode: clarityMode || playerPrefs.clarityMode });
        }
      }

      if (data.type === 'fullscreen') {
        if (IS_WEB) return; // Desktop/Web uses native HTML5 fullscreen without unmounting player
        setIsFullscreen(data.isFullscreen);
        if (Platform.OS !== 'web') {
          try {
            if (data.isFullscreen) {
              await ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.LANDSCAPE);
              if (Platform.OS === 'android') {
                try {
                  const NavigationBar = require('expo-navigation-bar');
                  await NavigationBar.setVisibilityAsync("hidden");
                  await NavigationBar.setBehaviorAsync("overlay-swipe");
                } catch (navErr) {
                  console.warn('[WatchScreen] Failed to hide navigation bar:', navErr);
                }
              }
            } else {
              await ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.PORTRAIT_UP);
              if (Platform.OS === 'android') {
                try {
                  const NavigationBar = require('expo-navigation-bar');
                  await NavigationBar.setVisibilityAsync("visible");
                } catch (navErr) {
                  console.warn('[WatchScreen] Failed to show navigation bar:', navErr);
                }
              }
            }
          } catch (orientationErr) {
            console.warn('[WatchScreen] Orientation lock failed:', orientationErr);
          }
        }
      }

      if (data.type === 'nextEpisode') {
        const nextNum = parseInt(currentEpisodeNumber, 10) + 1;
        const hasNext = episodes.some(ep => ep.episode_number === nextNum);
        if (hasNext || episodes.length === 0) {
          handleTransitionToEpisode(nextNum);
        } else {
          showAlert("Bilgi", "Bu serinin son bölümündesiniz.");
        }
      }

      if (data.type === 'openSettings') {
        setIsSettingsOpen(true);
        setSettingsTab('main');
      }

      if (data.type === 'qualityLevels') {
        setQualityLevels(data.levels || []);
      }

      if (data.type === 'qualitySelected') {
        setSelectedQuality(data.index);
        setCurrentQualityLabel(data.label);
      }

      if (data.type === 'speedSelected') {
        setSelectedSpeed(data.speed);
        setCurrentSpeedLabel(data.label);
      }

      if (data.type === 'timeupdate') {
        currentVideoTimeRef.current = data.currentTime;
        if (data.duration && data.duration > 0) {
          currentVideoDurationRef.current = data.duration;
        }
      }

      if (data.type === 'playerReady' && startAt > 0) {
        // Video hazır olduğunda kaldığı yerden devam ettir
        sendControlCommand('seekTo', startAt);
      }

      if (data.type === 'backgroundClick') {
        setIsSettingsOpen(prev => prev ? false : prev);
      }
    } catch (err) {
      console.error('[WebView Message Parse Error]', err);
    }
  };

  const renderPlayerElement = () => (
    <>
      {playerPrefs ? (
        IS_WEB ? (
          <WebVideoPlayer
            videoUrl={currentVideoUrl}
            onMessage={handleWebViewMessage}
            webViewRef={webViewRef}
            clarityMode={clarityMode}
            startAt={currentStartAt}
            playerPrefs={playerPrefs}
            isFullscreen={isFullscreen}
            aniSkipData={aniSkipData}
            key={`web_player_${playerPrefs?.buttonSize || 'medium'}`}
          />
        ) : (
          <VideoPlayerWrapper
            videoUrl={currentVideoUrl}
            onMessage={handleWebViewMessage}
            webViewRef={webViewRef}
            clarityMode={clarityMode}
            startAt={currentStartAt}
            playerPrefs={playerPrefs}
            isFullscreen={isFullscreen}
            aniSkipData={aniSkipData}
            holdForIntro={!introReleasedRef.current}
            key={`${currentEpisodeNumber}_${currentVideoUrl}_${playerPrefs?.buttonSize || 'medium'}`}
          />
        )
      ) : (
        <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: '#000' }}>
          <ActivityIndicator color={COLORS.accent} />
        </View>
      )}

      <IntroOverlay
        visible={showIntro}
        onReleaseMain={handleIntroReleaseMain}
        onComplete={handleIntroComplete}
      />

      {isInlineResolving && (
        <View style={styles.inlineLoadingOverlay}>
          <ActivityIndicator size="large" color={COLORS.accent} style={{ marginBottom: 10 }} />
          <Text style={styles.inlineLoadingState}>Bölüm Hazırlanıyor...</Text>
        </View>
      )}

      {!showIntro && !isDesktopWeb && (
        <TouchableOpacity
          style={styles.videoBackButton}
          activeOpacity={0.7}
          onPress={() => navigation.goBack()}
        >
          <Ionicons name="chevron-back" size={24} color="#FFF" />
        </TouchableOpacity>
      )}
    </>
  );

  const renderEpisodesListContent = () => (
    <>
      {seasons && seasons.length > 1 && (() => {
        const activeIdx = seasons.findIndex(
          s => s && (String(s._id) === String(animeId) || String(s.anilist_id) === String(currentAnilistId))
        );
        const activeS = activeIdx >= 0 ? seasons[activeIdx] : seasons[0];
        const sLabel = activeS?.label || activeS?.title_english || activeS?.title_romaji || activeS?.title || `Sezon ${activeIdx + 1}`;
        return (
          <TouchableOpacity
            style={styles.seasonDropdownBtn}
            activeOpacity={0.78}
            onPress={() => setIsSeasonModalVisible(true)}
          >
            <View style={styles.seasonDropdownTag}>
              <Text style={styles.seasonDropdownTagText}>
                Sezon {activeIdx >= 0 ? activeIdx + 1 : 1}
              </Text>
            </View>
            <Text style={styles.seasonDropdownTitle} numberOfLines={1}>
              {sLabel}
            </Text>
            <View style={styles.seasonDropdownRight}>
              <Text style={styles.seasonDropdownCount}>{seasons.length}</Text>
              <Ionicons name="chevron-down" size={16} color={COLORS.textSecondary} />
            </View>
          </TouchableOpacity>
        );
      })()}

      {episodes && episodes.length > 0 && (
        <View style={styles.episodesSection}>
          <View style={styles.episodesHeaderRow}>
            <Text style={styles.sectionTitle}>Bölümler</Text>
            <Text style={styles.episodesCountText}>
              {currentEpisodeNumber} / {episodes.length}
            </Text>
          </View>

          {episodes.map((ep, index) => {
            const isActive = currentEpisodeNumber === ep.episode_number;
            const thumbUri = ep.thumbnail || currentAnime?.bannerImage || currentAnime?.coverImage || null;
            return (
              <TouchableOpacity
                key={ep._id ? String(ep._id) : (ep.episode_number ? String(ep.episode_number) : String(index))}
                style={[styles.episodeRow, isActive && styles.episodeRowActive]}
                activeOpacity={0.75}
                disabled={isInlineResolving}
                onPress={() => {
                  if (isActive) return;
                  handleTransitionToEpisode(ep.episode_number);
                }}
              >
                <View style={styles.episodeThumbWrap}>
                  {thumbUri ? (
                    <Image
                      source={{ uri: thumbUri }}
                      style={styles.episodeThumbImg}
                      contentFit="cover"
                      transition={180}
                    />
                  ) : (
                    <View style={styles.episodeThumbPlaceholder}>
                      <Text style={styles.episodeThumbFallbackNum}>{ep.episode_number}</Text>
                    </View>
                  )}
                  <View style={[styles.episodeNumPill, isActive && styles.episodeNumPillActive]}>
                    <Text style={[styles.episodeNumPillText, isActive && styles.episodeNumPillTextActive]}>
                      {ep.episode_number}
                    </Text>
                  </View>
                </View>

                <View style={styles.episodeRowInfo}>
                  <Text
                    style={[styles.episodeRowTitle, isActive && styles.episodeRowTitleActive]}
                    numberOfLines={2}
                  >
                    {cleanEpTitle(ep.episode_title) || `${ep.episode_number}. Bölüm`}
                  </Text>
                  <Text style={[styles.episodeRowSub, isActive && styles.episodeRowSubActive]} numberOfLines={1}>
                    {isActive ? 'Şu an oynatılıyor' : (ep.release_date || `${ep.episode_number}. Bölüm · HD`)}
                  </Text>
                </View>

                <Ionicons
                  name={isActive ? 'volume-high' : 'play-circle-outline'}
                  size={20}
                  color={isActive ? COLORS.accent : COLORS.textMuted}
                />
              </TouchableOpacity>
            );
          })}
        </View>
      )}
    </>
  );

  const renderEpisodeHeaderAndControls = () => (
    <>
      <View style={styles.headerInfoContainer}>
        <View style={styles.animeTitleRow}>
          <Text style={styles.detailsSubTitle} numberOfLines={1}>
            {currentAnime?.title_english || currentAnime?.title || currentAnime?.title_romaji || route.params?.animeTitle || 'Anime'}
          </Text>
          {currentEpisodeFansub ? (
            <View style={styles.metaBadgeFansub}>
              <Text style={styles.metaBadgeFansubText}>{currentEpisodeFansub}</Text>
            </View>
          ) : null}
        </View>

        <Text style={styles.detailsTitle} numberOfLines={2}>
          {cleanEpTitle(currentEpisodeTitle) || `${currentEpisodeNumber}. Bölüm`}
        </Text>

        <View style={styles.metaLineRow}>
          {(currentAnime?.rating || currentAnime?.averageScore) ? (
            <>
              <Ionicons name="star" size={11} color={COLORS.accent} />
              <Text style={styles.metaScoreText}>
                {currentAnime?.rating ? currentAnime.rating : (currentAnime.averageScore / 10).toFixed(1)}
              </Text>
              <Text style={styles.metaDot}>·</Text>
            </>
          ) : null}
          <Text style={styles.metaLineText}>
            {[
              currentAnime?.format === 'MOVIE' ? 'Film' : (currentAnime?.format || 'TV'),
              (currentAnime?.totalEpisodes || episodes.length > 0)
                ? `${currentAnime?.totalEpisodes || episodes.length} Bölüm`
                : null,
            ].filter(Boolean).join(' · ')}
          </Text>
        </View>
      </View>

      <View style={styles.navigationWrapper}>
        <TouchableOpacity
          style={[styles.navButtonPrev, currentEpisodeNumber <= 1 && styles.navButtonDisabled]}
          disabled={currentEpisodeNumber <= 1 || isInlineResolving}
          onPress={() => handleTransitionToEpisode(currentEpisodeNumber - 1)}
          activeOpacity={0.78}
        >
          <Ionicons name="play-skip-back" size={14} color={currentEpisodeNumber <= 1 ? COLORS.textMuted : COLORS.textPrimary} />
          <Text style={[styles.navButtonPrevText, currentEpisodeNumber <= 1 && styles.navButtonTextDisabled]}>
            Önceki
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.navButtonNext, isInlineResolving && styles.navButtonNextDisabled]}
          disabled={isInlineResolving}
          onPress={() => handleTransitionToEpisode(currentEpisodeNumber + 1)}
          activeOpacity={0.85}
        >
          <Text style={styles.navButtonNextText}>Sonraki Bölüm</Text>
          <Ionicons name="play-skip-forward" size={14} color={COLORS.bgPrimary} />
        </TouchableOpacity>
      </View>

      {isDesktopWeb && (currentAnime?.description || currentAnime?.synopsis) ? (
        <View style={styles.desktopSynopsisBox}>
          <Text style={styles.desktopSynopsisText}>
            {String(currentAnime.description || currentAnime.synopsis).replace(/<[^>]+>/g, '').trim()}
          </Text>
        </View>
      ) : null}
    </>
  );

  const desktopPlayerBoxHeight = Math.min(
    Math.round(((Math.min(winWidth, 1480) - 448) * 9) / 16),
    Math.round(winHeight * 0.66)
  );

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor="#000" hidden={isFullscreen} />
      
      <SafeAreaView style={styles.playerWrapper} edges={isFullscreen ? [] : ['top', 'left', 'right']}>
        {isDesktopWeb && !isFullscreen ? (
          <View style={styles.desktopWatchShell}>
            <View style={styles.desktopTopBar}>
              <TouchableOpacity
                style={styles.desktopBackBtn}
                activeOpacity={0.75}
                onPress={() => navigation.goBack()}
              >
                <Ionicons name="chevron-back" size={20} color={COLORS.textPrimary} />
                <Text style={styles.desktopBackText}>Geri</Text>
              </TouchableOpacity>
              <Text style={styles.desktopTopTitle} numberOfLines={1}>
                {currentAnime?.title_english || currentAnime?.title || route.params?.animeTitle || 'Clofthel'}
              </Text>
              <TouchableOpacity
                style={styles.desktopSettingsBtn}
                activeOpacity={0.75}
                onPress={() => {
                  setSettingsTab('main');
                  setIsSettingsOpen(true);
                }}
              >
                <Ionicons name="settings-outline" size={18} color={COLORS.textPrimary} />
                <Text style={styles.desktopSettingsBtnText}>Ayarlar</Text>
              </TouchableOpacity>
            </View>

            <View style={styles.desktopColumns}>
              <ScrollView
                style={styles.desktopLeftCol}
                contentContainerStyle={styles.desktopLeftContent}
                showsVerticalScrollIndicator={false}
              >
                <View style={[styles.desktopPlayerCard, { height: Math.max(360, desktopPlayerBoxHeight) }]}>
                  {renderPlayerElement()}
                </View>
                <View style={styles.desktopDetailsBelow}>
                  {renderEpisodeHeaderAndControls()}
                </View>
              </ScrollView>

              <View style={styles.desktopRightSidebar}>
                <ScrollView
                  contentContainerStyle={styles.desktopRightSidebarContent}
                  showsVerticalScrollIndicator={false}
                >
                  {renderEpisodesListContent()}
                </ScrollView>
              </View>
            </View>
          </View>
        ) : (
          <>
            <View style={[
              styles.videoPlayerBox,
              !isFullscreen && { height: dynamicPlayerHeight },
              isFullscreen && styles.videoPlayerBoxFullscreen,
            ]}>
              {renderPlayerElement()}
            </View>

            {!isFullscreen && (
              <ScrollView
                style={styles.detailsScrollView}
                contentContainerStyle={styles.detailsContent}
                showsVerticalScrollIndicator={false}
              >
                {renderEpisodeHeaderAndControls()}
                {renderEpisodesListContent()}
              </ScrollView>
            )}
          </>
        )}
      </SafeAreaView>

      {/* ── Season Picker Bottom Sheet ───────────────── */}
      <Modal
        visible={isSeasonModalVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setIsSeasonModalVisible(false)}
      >
        <TouchableOpacity
          style={styles.seasonModalOverlay}
          activeOpacity={1}
          onPress={() => setIsSeasonModalVisible(false)}
        >
          <TouchableOpacity activeOpacity={1} style={styles.seasonSheet}>
            <View style={styles.sheetHandle} />
            <View style={styles.seasonSheetHeader}>
              <Text style={styles.seasonSheetTitle}>Sezon Seç</Text>
              <TouchableOpacity
                style={styles.seasonSheetCloseBtn}
                onPress={() => setIsSeasonModalVisible(false)}
                activeOpacity={0.7}
              >
                <Ionicons name="close" size={18} color={COLORS.textSecondary} />
              </TouchableOpacity>
            </View>
            <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.seasonSheetList}>
              {(seasons || []).map((s, idx) => {
                if (!s) return null;
                const isCurrentSeason = String(animeId) === String(s._id) || (currentAnilistId && String(s.anilist_id) === String(currentAnilistId));
                const sTitle = s.label || s.title_english || s.title_romaji || s.title || `Sezon ${idx + 1}`;
                const sThumb = s.cover_image || s.coverImage || currentAnime?.coverImage || null;
                const sYear = s.startDate?.year || s.seasonYear || null;
                const metaParts = [`Sezon ${idx + 1}`];
                if (sYear) metaParts.push(String(sYear));
                if (s.episodes > 0) metaParts.push(`${s.episodes} Bölüm`);

                return (
                  <TouchableOpacity
                    key={s._id || idx}
                    style={[styles.seasonSheetRow, isCurrentSeason && styles.seasonSheetRowActive]}
                    activeOpacity={0.78}
                    onPress={() => {
                      setIsSeasonModalVisible(false);
                      if (isCurrentSeason) return;
                      navigation.replace('AnimeDetail', {
                        anime: {
                          _id: s._id,
                          id: s.anilist_id || s._id,
                          anilist_id: s.anilist_id || s._id,
                          idMal: s.idMal || s.mal_id || null,
                          title: sTitle,
                          title_romaji: s.title_romaji || s.title || '',
                          title_english: s.title_english || s.label || '',
                          format: s.format || 'TV',
                          startDate: s.startDate || null,
                          seasonYear: s.seasonYear || null,
                        },
                      });
                    }}
                  >
                    {sThumb ? (
                      <Image source={{ uri: sThumb }} style={styles.seasonSheetThumb} contentFit="cover" />
                    ) : (
                      <View style={[styles.seasonSheetThumb, styles.seasonSheetThumbPlaceholder]}>
                        <Text style={styles.seasonSheetThumbNum}>{idx + 1}</Text>
                      </View>
                    )}
                    <View style={styles.seasonSheetInfo}>
                      <Text style={[styles.seasonSheetName, isCurrentSeason && styles.seasonSheetNameActive]} numberOfLines={2}>
                        {sTitle}
                      </Text>
                      <Text style={styles.seasonSheetMeta} numberOfLines={1}>
                        {metaParts.join(' · ')}
                      </Text>
                    </View>
                    {isCurrentSeason && (
                      <Ionicons name="checkmark-circle" size={20} color={COLORS.textPrimary} />
                    )}
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </TouchableOpacity>
        </TouchableOpacity>
      </Modal>

      {/* Settings Bottom Sheet (Modal on Web/Desktop so it always renders cleanly above the video iframe) */}
      {isSettingsOpen && (
        IS_WEB ? (
          <Modal
            visible={isSettingsOpen}
            transparent
            animationType="fade"
            onRequestClose={() => {
              setIsSettingsOpen(false);
              sendControlCommand('playVideo', null);
            }}
          >
            <View style={styles.desktopSettingsModalBackdrop}>
              <TouchableOpacity
                style={StyleSheet.absoluteFill}
                activeOpacity={1}
                onPress={() => {
                  setIsSettingsOpen(false);
                  sendControlCommand('playVideo', null);
                }}
              />
              <View style={styles.desktopSettingsModalCard}>
                <ScrollView bounces={false} showsVerticalScrollIndicator={false}>
                  {settingsTab === 'main' && (
                    <View>
                      <View style={styles.sheetHeader}>
                        <Text style={styles.sheetHeaderText}>Oynatma Ayarları</Text>
                      </View>
                      <TouchableOpacity style={styles.sheetItem} onPress={() => setSettingsTab('quality')}>
                        <Text style={styles.sheetItemText}>Kalite</Text>
                        <Text style={styles.sheetItemValue}>{currentQualityLabel}</Text>
                      </TouchableOpacity>
                      <TouchableOpacity style={styles.sheetItem} onPress={() => setSettingsTab('speed')}>
                        <Text style={styles.sheetItemText}>Oynatma Hızı</Text>
                        <Text style={styles.sheetItemValue}>{currentSpeedLabel}</Text>
                      </TouchableOpacity>
                      <TouchableOpacity style={styles.sheetItem} onPress={() => setSettingsTab('clarity')}>
                        <Text style={styles.sheetItemText}>Görüntü Netliği (AI)</Text>
                        <Text style={[styles.sheetItemValue, clarityMode !== 'off' ? { color: COLORS.accent } : {}]}>
                          {clarityMode === 'off' && 'Kapalı'}
                          {clarityMode === 'performance' && 'Performans'}
                          {clarityMode === 'balanced' && 'Dengeli'}
                          {clarityMode === 'ai-native' && 'AI Native'}
                        </Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={styles.sheetItem}
                        onPress={() => {
                          setIsSettingsOpen(false);
                          navigation.navigate('PlayerSettings');
                        }}
                      >
                        <Text style={styles.sheetItemText}>Player & Buton Ayarları</Text>
                        <Ionicons name="chevron-forward" size={16} color={COLORS.textSecondary} />
                      </TouchableOpacity>
                    </View>
                  )}

                  {settingsTab === 'quality' && (
                    <View>
                      <TouchableOpacity style={styles.sheetSubHeader} onPress={() => setSettingsTab('main')}>
                        <Ionicons name="chevron-back" size={20} color="#FFF" style={{ marginRight: 8 }} />
                        <Text style={styles.sheetHeaderText}>Kalite Seçin</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={[styles.sheetOption, selectedQuality === -1 && styles.sheetOptionActive]}
                        onPress={() => {
                          setSelectedQuality(-1);
                          setCurrentQualityLabel('Otomatik');
                          sendControlCommand('selectQuality', -1);
                          setIsSettingsOpen(false);
                          sendControlCommand('playVideo', null);
                        }}
                      >
                        <Text style={styles.sheetOptionText}>Otomatik</Text>
                        {selectedQuality === -1 && <Ionicons name="checkmark" size={18} color="#FFF" />}
                      </TouchableOpacity>
                      {qualityLevels.map((lvl) => (
                        <TouchableOpacity
                          key={lvl.index}
                          style={[styles.sheetOption, selectedQuality === lvl.index && styles.sheetOptionActive]}
                          onPress={() => {
                            setSelectedQuality(lvl.index);
                            setCurrentQualityLabel(lvl.height ? `${lvl.height}p` : `Kalite ${lvl.index + 1}`);
                            sendControlCommand('selectQuality', lvl.index);
                            setIsSettingsOpen(false);
                            sendControlCommand('playVideo', null);
                          }}
                        >
                          <Text style={styles.sheetOptionText}>{lvl.height ? `${lvl.height}p` : `Kalite ${lvl.index + 1}`}</Text>
                          {selectedQuality === lvl.index && <Ionicons name="checkmark" size={18} color="#FFF" />}
                        </TouchableOpacity>
                      ))}
                    </View>
                  )}

                  {settingsTab === 'speed' && (
                    <View>
                      <TouchableOpacity style={styles.sheetSubHeader} onPress={() => setSettingsTab('main')}>
                        <Ionicons name="chevron-back" size={20} color="#FFF" style={{ marginRight: 8 }} />
                        <Text style={styles.sheetHeaderText}>Hız Seçin</Text>
                      </TouchableOpacity>
                      {[0.5, 1.0, 1.25, 1.5, 2.0, 3.0, 4.0, 5.0].map((speed) => (
                        <TouchableOpacity
                          key={speed}
                          style={[styles.sheetOption, selectedSpeed === speed && styles.sheetOptionActive]}
                          onPress={() => {
                            setSelectedSpeed(speed);
                            setCurrentSpeedLabel(speed === 1.0 ? 'Normal (1.0x)' : `${speed}x`);
                            sendControlCommand('setPlaySpeed', speed);
                            setIsSettingsOpen(false);
                            sendControlCommand('playVideo', null);
                          }}
                        >
                          <Text style={styles.sheetOptionText}>{speed === 1.0 ? 'Normal (1.0x)' : `${speed}x`}</Text>
                          {selectedSpeed === speed && <Ionicons name="checkmark" size={18} color="#FFF" />}
                        </TouchableOpacity>
                      ))}
                    </View>
                  )}

                  {settingsTab === 'clarity' && (
                    <View>
                      <TouchableOpacity style={styles.sheetSubHeader} onPress={() => setSettingsTab('main')}>
                        <Ionicons name="chevron-back" size={20} color="#FFF" style={{ marginRight: 8 }} />
                        <Text style={styles.sheetHeaderText}>Netlik Modu Seçin</Text>
                      </TouchableOpacity>
                      {[
                        { label: 'Kapalı (Orijinal)', value: 'off' },
                        { label: 'Performans (Düşük Güç)', value: 'performance' },
                        { label: 'Dengeli (Önerilen)', value: 'balanced' },
                        { label: 'AI Native (Maksimum)', value: 'ai-native' },
                      ].map((mode) => (
                        <TouchableOpacity
                          key={mode.value}
                          style={[styles.sheetOption, clarityMode === mode.value && styles.sheetOptionActive]}
                          onPress={() => {
                            setClarityMode(mode.value);
                            sendControlCommand('setClarityMode', mode.value);
                            sendControlCommand('playVideo', null);
                            setIsSettingsOpen(false);
                          }}
                        >
                          <Text style={styles.sheetOptionText}>{mode.label}</Text>
                          {clarityMode === mode.value && <Ionicons name="checkmark" size={18} color="#FFF" />}
                        </TouchableOpacity>
                      ))}
                    </View>
                  )}
                </ScrollView>
              </View>
            </View>
          </Modal>
        ) : (
        <View style={styles.sheetContainer}>
          <TouchableOpacity
            style={styles.sheetBackdrop}
            activeOpacity={1}
            onPress={() => {
              setIsSettingsOpen(false);
              sendControlCommand('playVideo', null);
            }}
          />
          <Animated.View style={[
            styles.bottomSheet,
            isFullscreen && styles.bottomSheetLandscape,
            { transform: [{ translateY: slideAnim }] }
          ]}>
            <View style={styles.sheetHandle} />
            <ScrollView bounces={false} showsVerticalScrollIndicator={false}>
            {settingsTab === 'main' && (
              <View>
                <View style={styles.sheetHeader}>
                  <Text style={styles.sheetHeaderText}>Oynatma Ayarları</Text>
                </View>
                <TouchableOpacity style={styles.sheetItem} onPress={() => setSettingsTab('quality')}>
                  <Text style={styles.sheetItemText}>Kalite</Text>
                  <Text style={styles.sheetItemValue}>{currentQualityLabel}</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.sheetItem} onPress={() => setSettingsTab('speed')}>
                  <Text style={styles.sheetItemText}>Oynatma Hızı</Text>
                  <Text style={styles.sheetItemValue}>{currentSpeedLabel}</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.sheetItem} onPress={() => setSettingsTab('clarity')}>
                  <Text style={styles.sheetItemText}>Görüntü Netliği (AI)</Text>
                  <Text style={[styles.sheetItemValue, clarityMode !== 'off' ? {color: COLORS.accent} : {}]}>
                    {clarityMode === 'off' && 'Kapalı'}
                    {clarityMode === 'performance' && 'Performans'}
                    {clarityMode === 'balanced' && 'Dengeli'}
                    {clarityMode === 'ai-native' && 'AI Native'}
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity 
                  style={styles.sheetItem} 
                  onPress={() => {
                    setIsSettingsOpen(false);
                    navigation.navigate('PlayerSettings');
                  }}
                >
                  <Text style={styles.sheetItemText}>Player & Buton Ayarları</Text>
                  <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                    <Text style={styles.sheetItemValue}>
                      {playerPrefs?.buttonSize === 'small' ? 'Küçük' : playerPrefs?.buttonSize === 'large' ? 'Büyük' : 'Normal'}
                    </Text>
                    <Ionicons name="chevron-forward" size={16} color={COLORS.textSecondary} style={{ marginLeft: 4 }} />
                  </View>
                </TouchableOpacity>
              </View>
            )}
            
            {settingsTab === 'quality' && (
              <View>
                <TouchableOpacity style={styles.sheetSubHeader} onPress={() => setSettingsTab('main')}>
                  <Ionicons name="chevron-back" size={20} color="#FFF" style={{ marginRight: 8 }} />
                  <Text style={styles.sheetHeaderText}>Kalite Seçin</Text>
                </TouchableOpacity>
                
                <TouchableOpacity
                  style={[styles.sheetOption, selectedQuality === -1 && styles.sheetOptionActive]}
                  onPress={() => {
                    setSelectedQuality(-1);
                    setCurrentQualityLabel('Otomatik');
                    sendControlCommand('selectQuality', -1);
                    setIsSettingsOpen(false);
                  }}
                >
                  <Text style={styles.sheetOptionText}>Otomatik</Text>
                  {selectedQuality === -1 && <Ionicons name="checkmark" size={18} color="#FFF" />}
                </TouchableOpacity>

                {qualityLevels.map((lvl) => (
                  <TouchableOpacity
                    key={lvl.index}
                    style={[styles.sheetOption, selectedQuality === lvl.index && styles.sheetOptionActive]}
                    onPress={() => {
                      setSelectedQuality(lvl.index);
                      setCurrentQualityLabel(lvl.height ? `${lvl.height}p` : `Kalite ${lvl.index + 1}`);
                      sendControlCommand('selectQuality', lvl.index);
                      setIsSettingsOpen(false);
                      sendControlCommand('playVideo', null);
                    }}
                  >
                    <Text style={styles.sheetOptionText}>{lvl.height ? `${lvl.height}p` : `Kalite ${lvl.index + 1}`}</Text>
                    {selectedQuality === lvl.index && <Ionicons name="checkmark" size={18} color="#FFF" />}
                  </TouchableOpacity>
                ))}
              </View>
            )}

            {settingsTab === 'speed' && (
              <View>
                <TouchableOpacity style={styles.sheetSubHeader} onPress={() => setSettingsTab('main')}>
                  <Ionicons name="chevron-back" size={20} color="#FFF" style={{ marginRight: 8 }} />
                  <Text style={styles.sheetHeaderText}>Hız Seçin</Text>
                </TouchableOpacity>

                {[0.5, 1.0, 1.25, 1.5, 2.0, 3.0, 4.0, 5.0].map((speed) => (
                  <TouchableOpacity
                    key={speed}
                    style={[styles.sheetOption, selectedSpeed === speed && styles.sheetOptionActive]}
                    onPress={() => {
                      setSelectedSpeed(speed);
                      setCurrentSpeedLabel(speed === 1.0 ? 'Normal (1.0x)' : `${speed}x`);
                      sendControlCommand('setPlaySpeed', speed);
                      setIsSettingsOpen(false);
                      sendControlCommand('playVideo', null);
                    }}
                  >
                    <Text style={styles.sheetOptionText}>{speed === 1.0 ? 'Normal (1.0x)' : `${speed}x`}</Text>
                    {selectedSpeed === speed && <Ionicons name="checkmark" size={18} color="#FFF" />}
                  </TouchableOpacity>
                ))}
              </View>
            )}

            {settingsTab === 'clarity' && (
              <View>
                <TouchableOpacity style={styles.sheetSubHeader} onPress={() => setSettingsTab('main')}>
                  <Ionicons name="chevron-back" size={20} color="#FFF" style={{ marginRight: 8 }} />
                  <Text style={styles.sheetHeaderText}>Netlik Modu Seçin</Text>
                </TouchableOpacity>

                {[
                  { label: 'Kapalı (Orijinal)', value: 'off' },
                  { label: 'Performans (Düşük Güç)', value: 'performance' },
                  { label: 'Dengeli (Önerilen)', value: 'balanced' },
                  { label: 'AI Native (Maksimum)', value: 'ai-native' },
                ].map((mode) => (
                  <TouchableOpacity
                    key={mode.value}
                    style={[styles.sheetOption, clarityMode === mode.value && styles.sheetOptionActive]}
                    onPress={() => {
                      setClarityMode(mode.value);
                      sendControlCommand('setClarityMode', mode.value);
                      sendControlCommand('playVideo', null);
                      setIsSettingsOpen(false);
                    }}
                  >
                    <Text style={styles.sheetOptionText}>{mode.label}</Text>
                    {clarityMode === mode.value && <Ionicons name="checkmark" size={18} color="#FFF" />}
                  </TouchableOpacity>
                ))}
              </View>
            )}
            </ScrollView>
          </Animated.View>
        </View>
        )
      )}
      {Platform.OS !== 'web' && WebView && backgroundResolveUrl && (
        <View style={{ width: 1, height: 1, position: 'absolute', opacity: 0.01, pointerEvents: 'none' }}>
          <WebView
            ref={bgWebViewRef}
            source={{ uri: backgroundResolveUrl }}
            injectedJavaScriptBeforeContentLoaded={`window.__FANSUB_PRIORITY = ${JSON.stringify(playerPrefs?.fansubPriority || ['TRanimeizle', 'seicode', 'BabaPro Fansub'])}; true;\n${scraperInjectedJs}`}
            injectedJavaScript={`window.__FANSUB_PRIORITY = ${JSON.stringify(playerPrefs?.fansubPriority || ['TRanimeizle', 'seicode', 'BabaPro Fansub'])}; true;\n${scraperInjectedJs}`}
            onMessage={handleBackgroundWebViewMessage}
            javaScriptEnabled={true}
            domStorageEnabled={true}
            mixedContentMode="always"
            mediaPlaybackRequiresUserAction={false}
            setSupportMultipleWindows={false}
            onShouldStartLoadWithRequest={(request) => {
              if (shouldBlockNetworkRequest(request.url)) {
                return false;
              }
              const url = request.url || '';
              return url.includes('tranimeizle.io') || url.includes('Captcha') || url.includes('challenge') || url.startsWith('about:blank') || url.startsWith('data:');
            }}
          />
        </View>
      )}
      {/* Arka Planda Sessizce Çalışan Video Akış Çözücü */}
      {isInlineResolving && inlineResolveUrl && (
        <View
          style={{
            position: 'absolute',
            top: -9999,
            left: -9999,
            width: SCREEN_WIDTH,
            height: 400,
            opacity: 0,
            pointerEvents: 'none',
            zIndex: -9999,
          }}
        >
          <NetworkChallengeResolver
            targetUrl={inlineResolveUrl}
            visible={true}
            silent={true}
            fansubPriority={playerPrefs?.fansubPriority}
            onResolved={(data) => {
              let finalUrl = data?.videoUrl;
              if (!finalUrl) {
                console.warn('[WatchScreen Arka Plan Çözücü] videoUrl bulunamadı:', data);
                return;
              }

              if (finalUrl.startsWith('sibnet-direct:')) {
                finalUrl = finalUrl.replace('sibnet-direct:', '');
              } else if (finalUrl.startsWith('sibnet:')) {
                const sId = finalUrl.replace('sibnet:', '');
                finalUrl = `${API_BASE_URL}/animes/sibnet-proxy?sibnetId=${sId}`;
              }

              const detectedFansub = data.fansub || null;
              const epObj = episodes.find(e => e.episode_number === inlineTargetEp);
              const epTitle = epObj ? epObj.episode_title : `${inlineTargetEp}. Bölüm`;

              console.log(`🚀 [WatchScreen Arka Plan Çözücü] Bölüm ${inlineTargetEp} akışı bulundu:`, finalUrl, 'Fansub:', detectedFansub);

              // Backend MongoDB cache'e kaydet (stream + m3u8 + fansub)
              const activeAniId = currentAnilistId || currentAnime?.anilist_id || currentAnime?.id || null;
              saveEpisodeStreamToDb({
                anilistId: activeAniId,
                animeId,
                animeTitle: currentAnime?.title || route.params?.animeTitle,
                titleRomaji: currentAnime?.title_romaji,
                titleEnglish: currentAnime?.title_english,
                episodeNumber: inlineTargetEp,
                episodeTitle: cleanEpTitle(epTitle),
                episodeUrl: inlineResolveUrl || epObj?.url || '',
                streamUrl: data?.videoUrl || finalUrl,
                m3u8Url: data?.videoUrl || finalUrl,
                fansub: detectedFansub,
                provider: data?.sourceType || 'AitrVip',
              }).catch(() => {});

              setCurrentEpisodeNumber(inlineTargetEp);
              setCurrentEpisodeTitle(cleanEpTitle(epTitle));
              setCurrentVideoUrl(finalUrl);
              setCurrentEpisodeFansub(detectedFansub);
              setCurrentVideoTimings(null);
              setCurrentStartAt(0);

              setIsInlineResolving(false);
              setInlineResolveUrl(null);
              setInlineTargetEp(null);
            }}
            onError={(err) => {
              console.warn(`[WatchScreen Arka Plan Çözücü Hatası] Ep ${inlineTargetEp}:`, err);
              showAlert('Hata', err || 'Bölüm yüklenemedi.');
              setIsInlineResolving(false);
              setInlineResolveUrl(null);
              setInlineTargetEp(null);
            }}
            onClose={() => {
              setIsInlineResolving(false);
              setInlineResolveUrl(null);
              setInlineTargetEp(null);
            }}
          />
        </View>
      )}
    </View>
  );
}

const getRefererForUrl = (url) => {
  if (!url) return 'https://www.tranimeizle.live/';
  try {
    if (url.includes('tranimeizle.live') || url.includes('/api/watch/') || url.includes('/w/')) {
      return 'https://www.tranimeizle.live/';
    }
    if (url.includes('sibnet.ru')) {
      return 'https://video.sibnet.ru/';
    }
    if (url.includes('/plateau/')) {
      const parts = url.split('/plateau/');
      const baseUrl = parts[0];
      const remaining = parts[1].split('/');
      const uuid = remaining[0];
      const hash = remaining[1].replace('.m3u8', '');
      return `${baseUrl}/explorer/${uuid}/${hash}`;
    }
  } catch (e) {
    console.error('[getRefererForUrl] Error:', e);
  }
  return 'https://www.tranimeizle.live/';
};

const generatePlayerHtml = (videoUrl, isMp4, clarityMode = 'off', startAt = 0, playerPrefs = {}, initialSkipTimes = null, holdForIntro = false) => {
  const prefs = {
    doubleTapEnabled: true,
    swipeSeekEnabled: true,
    skipInterval: 10,
    buttonSize: 'medium',
    defaultSpeed: 1.0,
    clarityMode: 'off',
    autoSkipIntro: false,
    autoNextEpisode: true,
    defaultAspectMode: 'contain',
    ...playerPrefs
  };
  let btnSizeMultiplier = 1.0;
  if (prefs.buttonSize === 'small') btnSizeMultiplier = 0.82;
  if (prefs.buttonSize === 'large') btnSizeMultiplier = 1.22;

  // Resolve active clarity mode
  const activeClarity = clarityMode || prefs.clarityMode || 'off';
  let activeFilter = 'none';
  if (activeClarity === 'performance') {
    activeFilter = 'contrast(1.06) saturate(1.10)';
  } else if (activeClarity === 'balanced') {
    activeFilter = 'contrast(1.12) saturate(1.18)';
  } else if (activeClarity === 'ai-native') {
    activeFilter = 'contrast(1.18) saturate(1.26) brightness(1.02)';
  }

  return `
    <!DOCTYPE html>
    <html lang="tr">
    <head>
      <meta charset="utf-8">
      <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no">
      <title>Premium Video Player</title>
      <script src="https://cdn.jsdelivr.net/npm/hls.js@1.4.12/dist/hls.min.js"></script>
      <style>
        :root {
          --accent-color: #F43F5E;
          --accent-glow: rgba(244, 63, 94, 0.30);
          --glass-bg: rgba(16, 16, 20, 0.58);
          --glass-border: rgba(255, 255, 255, 0.14);
          --btn-pref-scale: ${btnSizeMultiplier};

          /* Portrait Embed Mode */
          --center-btn-size: calc(40px * var(--btn-pref-scale));
          --play-btn-size: calc(52px * var(--btn-pref-scale));
          --center-icon-size: calc(20px * var(--btn-pref-scale));
          --play-icon-size: calc(22px * var(--btn-pref-scale));
          --center-gap: 24px;
          --btn-label-size: calc(8px * var(--btn-pref-scale));
          --top-btn-size: 34px;
          --top-btn-icon: 16px;
          --top-gap: 8px;
          --top-offset: 12px;
          --bottom-offset: 8px;
          --bottom-pad: 0 14px;
          --time-font-size: 11.5px;
          --progress-height: 3.5px;
          --progress-hover-height: 5.5px;
          --progress-knob-size: 12px;
        }

        /* Fullscreen / Landscape Cinema Mode */
        body.is-fullscreen,
        body.is-spacious,
        .player-container.fullscreen {
          --center-btn-size: calc(54px * var(--btn-pref-scale));
          --play-btn-size: calc(68px * var(--btn-pref-scale));
          --center-icon-size: calc(26px * var(--btn-pref-scale));
          --play-icon-size: calc(30px * var(--btn-pref-scale));
          --center-gap: 44px;
          --btn-label-size: calc(9.5px * var(--btn-pref-scale));
          --top-btn-size: 40px;
          --top-btn-icon: 19px;
          --top-gap: 10px;
          --top-offset: 18px;
          --bottom-offset: 16px;
          --bottom-pad: 0 26px;
          --time-font-size: 13px;
          --progress-height: 4.5px;
          --progress-hover-height: 7px;
          --progress-knob-size: 14px;
        }

        @media (min-height: 290px) and (min-width: 480px) {
          :root {
            --center-btn-size: calc(54px * var(--btn-pref-scale));
            --play-btn-size: calc(68px * var(--btn-pref-scale));
            --center-icon-size: calc(26px * var(--btn-pref-scale));
            --play-icon-size: calc(30px * var(--btn-pref-scale));
            --center-gap: 44px;
            --btn-label-size: calc(9.5px * var(--btn-pref-scale));
            --top-btn-size: 40px;
            --top-btn-icon: 19px;
            --top-gap: 10px;
            --top-offset: 18px;
            --bottom-offset: 16px;
            --bottom-pad: 0 26px;
            --time-font-size: 13px;
            --progress-height: 4.5px;
            --progress-hover-height: 7px;
            --progress-knob-size: 14px;
          }
        }

        * {
          -webkit-tap-highlight-color: transparent;
          outline: none;
          box-sizing: border-box;
        }
        body, html {
          margin: 0; padding: 0; width: 100%; height: 100%;
          background-color: #000; overflow: hidden;
          font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
          user-select: none; -webkit-user-select: none;
          touch-action: manipulation;
        }
        .player-container {
          position: relative; width: 100%; height: 100%;
          background: #000; display: flex; justify-content: center; align-items: center;
          overflow: hidden;
          contain: layout style paint;
          touch-action: manipulation;
        }
        video {
          width: 100%; height: 100%; object-fit: contain; z-index: 1;
          transform: translateZ(0); -webkit-transform: translateZ(0);
          ${activeFilter !== 'none' ? `filter: ${activeFilter};` : ''}
        }
        .click-backdrop {
          position: absolute; top: 0; left: 0; width: 100%; height: 100%;
          z-index: 5; background: transparent; pointer-events: auto;
          touch-action: manipulation;
        }
        .loading-overlay {
          position: absolute; top: 0; left: 0; width: 100%; height: 100%;
          background: rgba(0, 0, 0, 0.55); z-index: 50; display: flex; flex-direction: column;
          justify-content: center; align-items: center; pointer-events: none;
          transition: opacity 0.18s ease;
        }
        .spinner {
          width: 34px; height: 34px; border: 2.5px solid rgba(255,255,255,0.14);
          border-top-color: var(--accent-color); border-radius: 50%;
          animation: spin 0.75s linear infinite;
        }
        @keyframes spin { 100% { transform: rotate(360deg); } }
        .controls-overlay {
          position: absolute; top: 0; left: 0; width: 100%; height: 100%;
          z-index: 10; opacity: 1; visibility: visible;
          transition: opacity 0.18s cubic-bezier(0.22, 1, 0.36, 1), visibility 0.18s ease;
          pointer-events: auto;
          background: linear-gradient(
            180deg,
            rgba(10, 10, 12, 0.72) 0%,
            rgba(10, 10, 12, 0.12) 28%,
            rgba(10, 10, 12, 0.14) 64%,
            rgba(10, 10, 12, 0.88) 100%
          );
          transform: translateZ(0);
          will-change: opacity;
          touch-action: manipulation;
        }
        .controls-overlay.hidden {
          opacity: 0; visibility: hidden; pointer-events: none !important;
        }
        .controls-overlay.hidden * {
          pointer-events: none !important;
        }
        .top-controls {
          position: absolute; top: var(--top-offset); right: var(--top-offset);
          display: flex; align-items: center; gap: var(--top-gap); z-index: 20;
          transform: translateZ(0);
        }
        .control-btn {
          width: var(--top-btn-size); height: var(--top-btn-size);
          background: var(--glass-bg);
          backdrop-filter: blur(14px);
          -webkit-backdrop-filter: blur(14px);
          border: 1px solid var(--glass-border);
          color: #F5F5F7 !important;
          cursor: pointer; padding: 0; border-radius: 50%;
          display: flex; align-items: center; justify-content: center;
          transition: background 0.14s ease, transform 0.1s ease, border-color 0.14s ease;
          outline: none;
          touch-action: manipulation;
        }
        .control-btn svg {
          width: var(--top-btn-icon); height: var(--top-btn-icon);
          display: block; pointer-events: none;
          color: #F5F5F7 !important;
          stroke: #F5F5F7 !important;
        }
        .control-btn:active {
          transform: scale(0.90);
          background: rgba(255, 255, 255, 0.22);
        }
        #btn-settings:active svg {
          transform: rotate(35deg);
        }
        .center-controls {
          position: absolute; top: 50%; left: 50%;
          transform: translate(-50%, -50%) translateZ(0);
          display: flex; align-items: center; justify-content: center;
          gap: var(--center-gap); z-index: 15;
          will-change: transform;
        }
        .center-btn {
          background: rgba(16, 16, 20, 0.44);
          backdrop-filter: blur(14px);
          -webkit-backdrop-filter: blur(14px);
          border: 1px solid rgba(255, 255, 255, 0.14);
          color: #F5F5F7 !important;
          width: var(--center-btn-size); height: var(--center-btn-size); border-radius: 50%;
          position: relative; display: flex; align-items: center; justify-content: center;
          cursor: pointer;
          transition: transform 0.1s ease, background 0.14s ease, border-color 0.14s ease;
          will-change: transform; touch-action: manipulation;
        }
        .center-btn:active {
          transform: scale(0.88);
          background: rgba(255, 255, 255, 0.20);
        }
        .center-btn svg {
          width: var(--center-icon-size); height: var(--center-icon-size);
          display: block; pointer-events: none;
          color: #F5F5F7 !important;
          stroke: #F5F5F7 !important;
        }
        .center-btn .btn-label {
          position: absolute; font-size: var(--btn-label-size); font-weight: 800;
          color: #F5F5F7 !important; top: 53%; left: 50%; transform: translate(-50%, -50%);
          letter-spacing: -0.4px; pointer-events: none;
          font-variant-numeric: tabular-nums;
        }
        .play-btn {
          width: var(--play-btn-size); height: var(--play-btn-size);
          background: rgba(245, 245, 247, 0.94);
          border: none;
          box-shadow: 0 8px 28px rgba(0, 0, 0, 0.55);
        }
        .play-btn:active {
          transform: scale(0.90);
          background: #FFFFFF;
        }
        .play-btn svg {
          width: var(--play-icon-size); height: var(--play-icon-size);
          color: #0A0A0C !important;
          fill: #0A0A0C !important;
        }
        .play-btn #play-icon {
          margin-left: 2px;
        }
        .play-btn svg polygon,
        .play-btn svg rect {
          fill: #0A0A0C !important;
          stroke: none !important;
        }
        .bottom-controls {
          position: absolute; bottom: var(--bottom-offset); left: 0; width: 100%;
          display: flex; flex-direction: column; gap: 6px; z-index: 15;
          padding: var(--bottom-pad); box-sizing: border-box;
          transform: translateZ(0);
        }
        .bottom-bar-row {
          display: flex; align-items: center; justify-content: space-between;
          width: 100%; gap: 10px;
        }
        .bottom-right-actions {
          display: flex; align-items: center; gap: 8px;
        }
        .time-display {
          color: rgba(245, 245, 247, 0.92);
          font-size: var(--time-font-size); font-weight: 600;
          pointer-events: none; letter-spacing: 0.2px;
          font-variant-numeric: tabular-nums;
        }
        .next-ep-pill {
          display: flex; align-items: center; gap: 5px;
          background: var(--glass-bg);
          backdrop-filter: blur(12px);
          -webkit-backdrop-filter: blur(12px);
          border: 1px solid var(--glass-border);
          color: #F5F5F7;
          border-radius: 999px;
          padding: 4px 10px;
          font-size: 11px; font-weight: 600;
          cursor: pointer; touch-action: manipulation;
          transition: transform 0.1s ease, background 0.14s ease;
        }
        body.is-fullscreen .next-ep-pill,
        body.is-spacious .next-ep-pill {
          padding: 6px 13px; font-size: 12.5px;
        }
        .next-ep-pill:active {
          transform: scale(0.92);
          background: rgba(255, 255, 255, 0.20);
        }
        .next-ep-pill svg {
          width: 12px; height: 12px; pointer-events: none;
        }
        .bottom-icon-btn {
          width: 30px; height: 30px;
          background: transparent;
          border: none;
          color: #F5F5F7;
          border-radius: 50%;
          display: flex; align-items: center; justify-content: center;
          cursor: pointer; padding: 0; touch-action: manipulation;
          transition: transform 0.1s ease, background 0.14s ease;
        }
        body.is-fullscreen .bottom-icon-btn,
        body.is-spacious .bottom-icon-btn {
          width: 36px; height: 36px;
        }
        .bottom-icon-btn:active {
          transform: scale(0.88);
          background: rgba(255, 255, 255, 0.14);
        }
        .bottom-icon-btn svg {
          width: 18px; height: 18px; pointer-events: none;
          stroke: #F5F5F7 !important;
        }
        body.is-fullscreen .bottom-icon-btn svg,
        body.is-spacious .bottom-icon-btn svg {
          width: 21px; height: 21px;
        }
        .progress-bar-container {
          position: relative; width: 100%; height: var(--progress-height);
          background: rgba(255, 255, 255, 0.22); cursor: pointer;
          transition: height 0.12s ease; pointer-events: auto;
          border-radius: 999px; transform: translateZ(0);
          touch-action: none;
        }
        /* Invisible generous thumb hit area */
        .progress-bar-container::before {
          content: '';
          position: absolute; top: -12px; bottom: -12px; left: 0; right: 0;
        }
        .progress-bar-container:hover, .progress-bar-container.seeking {
          height: var(--progress-hover-height);
        }
        .progress-fill {
          position: absolute; top: 0; left: 0; height: 100%; width: 0%;
          background: var(--accent-color); z-index: 2; border-radius: 999px;
        }
        .buffer-fill {
          position: absolute; top: 0; left: 0; height: 100%; width: 0%;
          background: rgba(255, 255, 255, 0.34); z-index: 1; border-radius: 999px;
        }
        .progress-knob {
          position: absolute; top: 50%; left: 0%;
          width: var(--progress-knob-size); height: var(--progress-knob-size);
          border-radius: 50%; background: #F5F5F7;
          box-shadow: 0 1px 6px rgba(0, 0, 0, 0.55); z-index: 5;
          transform: translate(-50%, -50%) scale(0.82);
          transition: transform 0.12s ease, box-shadow 0.12s ease; pointer-events: none;
        }
        .progress-bar-container:hover .progress-knob,
        .progress-bar-container.seeking .progress-knob {
          transform: translate(-50%, -50%) scale(1.25);
          box-shadow: 0 0 0 6px var(--accent-glow), 0 2px 8px rgba(0, 0, 0, 0.55);
        }
        .progress-tooltip {
          position: absolute; bottom: 20px; background: rgba(16, 16, 20, 0.92);
          backdrop-filter: blur(12px); -webkit-backdrop-filter: blur(12px);
          color: #F5F5F7; padding: 4px 10px; border-radius: 999px;
          font-size: 11px; font-weight: 700; pointer-events: none;
          display: none; z-index: 100; transform: translateX(-50%);
          border: 1px solid rgba(255, 255, 255, 0.16);
          font-variant-numeric: tabular-nums;
          box-shadow: 0 4px 14px rgba(0, 0, 0, 0.55); white-space: nowrap;
        }

        /* Double Tap & Swipe HUD */
        .double-tap-overlay {
          position: absolute; top: 0; bottom: 0; width: 32%;
          display: flex; flex-direction: column; align-items: center; justify-content: center;
          z-index: 8; opacity: 0; pointer-events: none;
          background: radial-gradient(circle, rgba(255, 255, 255, 0.10) 0%, rgba(255, 255, 255, 0) 70%);
          transition: opacity 0.15s ease;
        }
        .double-tap-overlay.left { left: 0; border-radius: 0 50% 50% 0; }
        .double-tap-overlay.right { right: 0; border-radius: 50% 0 0 50%; }
        .double-tap-overlay.active { opacity: 1; }
        .ripple-container {
          position: absolute; width: 68px; height: 68px; display: flex; align-items: center; justify-content: center;
        }
        body.is-fullscreen .ripple-container, body.is-spacious .ripple-container {
          width: 96px; height: 96px;
        }
        .ripple-circle {
          position: absolute; width: 100%; height: 100%; border-radius: 50%;
          background: rgba(255, 255, 255, 0.18); transform: scale(0);
        }
        .double-tap-overlay.active .ripple-circle:nth-child(1) {
          animation: rippleEffect 0.5s cubic-bezier(0.1, 0.8, 0.3, 1) forwards;
        }
        .double-tap-overlay.active .ripple-circle:nth-child(2) {
          animation: rippleEffect 0.5s cubic-bezier(0.1, 0.8, 0.3, 1) 0.1s forwards;
        }
        .double-tap-overlay.active .ripple-circle:nth-child(3) {
          animation: rippleEffect 0.5s cubic-bezier(0.1, 0.8, 0.3, 1) 0.2s forwards;
        }
        @keyframes rippleEffect {
          0% { transform: scale(0.2); opacity: 1; }
          100% { transform: scale(1.4); opacity: 0; }
        }
        .double-tap-text {
          display: flex; flex-direction: row; align-items: center; gap: 4px;
          color: #F5F5F7; font-size: 12px; font-weight: 700;
          font-variant-numeric: tabular-nums;
          text-shadow: 0 1px 4px rgba(0, 0, 0, 0.85);
          z-index: 9;
        }
        body.is-fullscreen .double-tap-text, body.is-spacious .double-tap-text {
          font-size: 15px;
        }
        .double-tap-text svg { width: 16px; height: 16px; }
        body.is-fullscreen .double-tap-text svg, body.is-spacious .double-tap-text svg {
          width: 20px; height: 20px;
        }
        .swipe-hud {
          position: absolute; top: 16px; left: 50%;
          transform: translateX(-50%) scale(0.92);
          background: rgba(14, 14, 18, 0.82);
          backdrop-filter: blur(16px);
          -webkit-backdrop-filter: blur(16px);
          border: 1px solid rgba(255, 255, 255, 0.16);
          border-radius: 999px; padding: 6px 18px;
          display: flex; flex-direction: row; align-items: baseline; justify-content: center; gap: 8px;
          z-index: 40; pointer-events: none; opacity: 0;
          transition: opacity 0.12s ease, transform 0.12s ease;
          box-shadow: 0 6px 22px rgba(0, 0, 0, 0.55);
          font-variant-numeric: tabular-nums;
        }
        body.is-fullscreen .swipe-hud, body.is-spacious .swipe-hud {
          top: 22px; padding: 8px 22px;
        }
        .swipe-hud.active {
          opacity: 1; transform: translateX(-50%) scale(1);
        }
        .swipe-hud-time {
          color: #F5F5F7; font-size: 14px; font-weight: 700;
        }
        body.is-fullscreen .swipe-hud-time, body.is-spacious .swipe-hud-time {
          font-size: 16px;
        }
        .swipe-hud-change {
          color: var(--accent-color); font-size: 12px; font-weight: 700;
        }

        /* Crisp Cinema Skip Intro Pill */
        .skip-intro-btn {
          position: absolute;
          bottom: calc(var(--bottom-offset) + 48px);
          right: 16px;
          display: none;
          align-items: center;
          gap: 7px;
          background: rgba(245, 245, 247, 0.94);
          backdrop-filter: blur(14px);
          -webkit-backdrop-filter: blur(14px);
          border: none;
          border-radius: 999px;
          padding: 7px 15px;
          color: #0A0A0C !important;
          font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
          font-size: 12px;
          font-weight: 700;
          letter-spacing: 0.1px;
          cursor: pointer;
          z-index: 35;
          box-shadow: 0 6px 22px rgba(0, 0, 0, 0.55);
          transition: transform 0.12s ease, background 0.14s ease, opacity 0.2s ease;
          touch-action: manipulation;
          user-select: none;
          -webkit-user-select: none;
        }
        .skip-intro-btn.visible {
          display: flex;
        }
        .skip-intro-btn.auto-counting {
          background: rgba(16, 16, 20, 0.90);
          border: 1px solid rgba(244, 63, 94, 0.72);
          color: #F5F5F7 !important;
          box-shadow: 0 6px 24px rgba(0, 0, 0, 0.7), 0 0 14px var(--accent-glow);
        }
        .skip-intro-btn.auto-counting span {
          color: #F5F5F7 !important;
        }
        .skip-intro-btn.auto-counting svg polygon {
          fill: #F43F5E !important;
        }
        .skip-intro-btn.auto-counting svg line {
          stroke: #F43F5E !important;
        }
        .skip-intro-btn:active {
          transform: scale(0.93);
        }
        .skip-intro-btn svg {
          width: 14px; height: 14px;
          pointer-events: none;
        }
        .skip-intro-btn svg polygon {
          fill: #0A0A0C !important; stroke: none !important;
        }
        .skip-intro-btn svg line {
          stroke: #0A0A0C !important;
        }
        .skip-intro-btn span {
          color: #0A0A0C !important;
          pointer-events: none;
        }

        body.is-fullscreen .skip-intro-btn,
        body.is-spacious .skip-intro-btn {
          bottom: calc(var(--bottom-offset) + 64px);
          right: 28px;
          padding: 9px 19px;
          font-size: 13.5px;
        }
        body.is-fullscreen .skip-intro-btn svg,
        body.is-spacious .skip-intro-btn svg {
          width: 16px; height: 16px;
        }

        /* Minimal Obsidian Toast (Skip Intro / Aspect Mode) */
        .skip-intro-toast {
          position: absolute;
          bottom: calc(var(--bottom-offset) + 48px);
          left: 16px;
          display: flex;
          align-items: center;
          gap: 7px;
          background: rgba(16, 16, 20, 0.88);
          backdrop-filter: blur(16px);
          -webkit-backdrop-filter: blur(16px);
          border: 1px solid rgba(255, 255, 255, 0.16);
          border-radius: 999px;
          padding: 6px 14px;
          color: #F5F5F7 !important;
          font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
          font-size: 12px;
          font-weight: 600;
          z-index: 45;
          box-shadow: 0 6px 20px rgba(0, 0, 0, 0.6);
          opacity: 0;
          transform: translateY(8px);
          pointer-events: none;
          transition: opacity 0.2s ease, transform 0.2s ease;
          user-select: none;
          -webkit-user-select: none;
        }
        .skip-intro-toast.show {
          opacity: 1;
          transform: translateY(0);
        }
        .skip-intro-toast svg {
          width: 14px; height: 14px;
        }
        .skip-intro-toast svg polygon {
          fill: var(--accent-color) !important; stroke: none !important;
        }
        .skip-intro-toast svg line {
          stroke: var(--accent-color) !important;
        }
        body.is-fullscreen .skip-intro-toast,
        body.is-spacious .skip-intro-toast {
          bottom: calc(var(--bottom-offset) + 64px);
          left: 28px;
          padding: 8px 18px;
          font-size: 13.5px;
        }

        /* Desktop Inline Settings Popover directly under #btn-settings */
        .inline-settings-menu {
          position: absolute;
          top: 56px;
          right: 14px;
          width: 248px;
          max-height: calc(100% - 110px);
          overflow-y: auto;
          background: rgba(16, 16, 20, 0.94);
          backdrop-filter: blur(18px);
          -webkit-backdrop-filter: blur(18px);
          border: 1px solid rgba(255, 255, 255, 0.14);
          border-radius: 12px;
          padding: 6px;
          z-index: 90;
          box-shadow: 0 12px 32px rgba(0, 0, 0, 0.72);
          display: none;
          font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
          color: #F5F5F7;
        }
        .inline-settings-menu.open {
          display: block;
        }
        .ism-header {
          display: flex;
          align-items: center;
          gap: 8px;
          padding: 8px 10px;
          font-size: 12.5px;
          font-weight: 700;
          color: #F5F5F7;
          border-bottom: 1px solid rgba(255, 255, 255, 0.08);
          margin-bottom: 4px;
          cursor: pointer;
        }
        .ism-item {
          display: flex;
          align-items: center;
          justify-content: space-between;
          width: 100%;
          padding: 9px 10px;
          border: none;
          background: transparent;
          color: #F5F5F7;
          font-size: 13px;
          font-weight: 500;
          border-radius: 8px;
          cursor: pointer;
          text-align: left;
          transition: background 0.12s ease;
        }
        .ism-item:hover {
          background: rgba(255, 255, 255, 0.09);
        }
        .ism-item.active {
          color: var(--accent-color);
          font-weight: 700;
          background: rgba(244, 63, 94, 0.12);
        }
        .ism-val {
          color: rgba(255, 255, 255, 0.62);
          font-size: 12px;
          font-weight: 600;
        }
      </style>
    </head>
    <body>
      <div class="player-container" id="player-container" tabindex="0">
        <video id="player" playsinline preload="auto"></video>
        <div class="inline-settings-menu" id="inline-settings-menu"></div>
        <div class="loading-overlay" id="loading-overlay">
          <div class="spinner"></div>
        </div>
        <div class="click-backdrop" id="click-backdrop"></div>
        <div class="controls-overlay" id="controls-overlay">
          <div class="top-controls">
            <button class="control-btn" id="btn-aspect" aria-label="Ekran Oranı">
              <svg viewBox="0 0 24 24" fill="none" stroke="#F5F5F7" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="5" width="20" height="14" rx="2"></rect><polyline points="9 9 6 9 6 12"></polyline><polyline points="15 15 18 15 18 12"></polyline></svg>
            </button>
            <button class="control-btn" id="btn-settings" aria-label="Ayarlar">
              <svg viewBox="0 0 24 24" fill="none" stroke="#F5F5F7" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"></circle><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"></path></svg>
            </button>
          </div>

          <div class="center-controls">
            <button class="center-btn" id="btn-rewind" aria-label="${prefs.skipInterval} Saniye Geri">
              <svg viewBox="0 0 24 24" fill="none" stroke="#F5F5F7" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"></path><path d="M3 3v5h5"></path></svg>
              <span class="btn-label">${prefs.skipInterval}</span>
            </button>
            <button class="center-btn play-btn" id="btn-play-pause" aria-label="Oynat/Duraklat">
              <svg id="play-icon" viewBox="0 0 24 24" fill="#0A0A0C" stroke="none"><polygon points="6 3 20 12 6 21 6 3"></polygon></svg>
              <svg id="pause-icon" style="display: none;" viewBox="0 0 24 24" fill="#0A0A0C" stroke="none"><rect x="6" y="4" width="4" height="16" rx="1.2"></rect><rect x="14" y="4" width="4" height="16" rx="1.2"></rect></svg>
            </button>
            <button class="center-btn" id="btn-forward" aria-label="${prefs.skipInterval} Saniye İleri">
              <svg viewBox="0 0 24 24" fill="none" stroke="#F5F5F7" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 1 1-9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"></path><path d="M21 3v5h-5"></path></svg>
              <span class="btn-label">${prefs.skipInterval}</span>
            </button>
          </div>

          <div class="bottom-controls">
            <div class="progress-bar-container" id="progress-bar">
              <div class="buffer-fill" id="buffer-fill"></div>
              <div class="progress-fill" id="progress-fill"></div>
              <div class="progress-knob" id="progress-knob"></div>
              <div class="progress-tooltip" id="progress-tooltip">00:00</div>
            </div>
            <div class="bottom-bar-row">
              <div class="time-display" id="time-display">00:00 / 00:00</div>
              <div class="bottom-right-actions">
                <button class="next-ep-pill" id="btn-next-episode" aria-label="Sonraki Bölüm">
                  <span>Sonraki</span>
                  <svg viewBox="0 0 24 24" fill="#F5F5F7" stroke="#F5F5F7" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="5 4 15 12 5 20 5 4"></polygon><line x1="19" y1="5" x2="19" y2="19"></line></svg>
                </button>
                <button class="bottom-icon-btn" id="btn-fullscreen" aria-label="Tam Ekran">
                  <svg id="fs-icon-maximize" viewBox="0 0 24 24" fill="none" stroke="#F5F5F7" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 3H5a2 2 0 0 0-2 2v3m18 0V5a2 2 0 0 0-2-2h-3m0 18h3a2 2 0 0 0 2-2v-3M3 16v3a2 2 0 0 0 2 2h3"></path></svg>
                  <svg id="fs-icon-minimize" style="display: none;" viewBox="0 0 24 24" fill="none" stroke="#F5F5F7" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 3v3a2 2 0 0 1-2 2H3m18 0h-3a2 2 0 0 1-2-2V3m0 18v-3a2 2 0 0 1 2-2h3M3 16h3a2 2 0 0 1 2 2v3"></path></svg>
                </button>
              </div>
            </div>
          </div>
        </div>

        <!-- Double Tap Seek Overlays -->
        <div class="double-tap-overlay left" id="double-tap-left">
          <div class="ripple-container">
            <div class="ripple-circle"></div>
            <div class="ripple-circle"></div>
            <div class="ripple-circle"></div>
          </div>
          <div class="double-tap-text">
            <svg viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="11 17 6 12 11 7"></polyline><polyline points="18 17 13 12 18 7"></polyline></svg>
            <span>${prefs.skipInterval}s</span>
          </div>
        </div>
        <div class="double-tap-overlay right" id="double-tap-right">
          <div class="ripple-container">
            <div class="ripple-circle"></div>
            <div class="ripple-circle"></div>
            <div class="ripple-circle"></div>
          </div>
          <div class="double-tap-text">
            <span>${prefs.skipInterval}s</span>
            <svg viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="13 17 18 12 13 7"></polyline><polyline points="6 17 11 12 6 7"></polyline></svg>
          </div>
        </div>

        <!-- Swipe Seek HUD Overlay -->
        <div class="swipe-hud" id="swipe-hud">
          <div class="swipe-hud-time" id="swipe-hud-time">00:00</div>
          <div class="swipe-hud-change" id="swipe-hud-change">[+0:00]</div>
        </div>

        <!-- Frosted Glass Skip Intro Button (In-DOM) -->
        <button class="skip-intro-btn" id="btn-skip-intro" aria-label="İntroyu Geç">
          <svg viewBox="0 0 24 24"><polygon points="5 4 15 12 5 20 5 4" fill="#FFFFFF"></polygon><line x1="19" y1="5" x2="19" y2="19" stroke="#FFFFFF" stroke-width="2.5" stroke-linecap="round"></line></svg>
          <span>İntroyu Geç</span>
        </button>

        <!-- Frosted Glass Skip Intro Toast -->
        <div class="skip-intro-toast" id="skip-intro-toast">
          <svg viewBox="0 0 24 24"><polygon points="5 4 15 12 5 20 5 4" fill="#FFFFFF"></polygon><line x1="19" y1="5" x2="19" y2="19" stroke="#FFFFFF" stroke-width="2.5" stroke-linecap="round"></line></svg>
          <span>İntro Atlandı</span>
        </div>
      </div>
      
      <script>
        const video = document.getElementById('player');
        const videoUrl = '${videoUrl}';
        const isMp4 = ${isMp4};
        
        let hlsInstance = null;
        let _isFullscreenLocal = false;
        let isSwiping = false;
        let controlsWereHiddenOnSwipeStart = false;
        
        function sendToParent(obj) {
          if (window.ReactNativeWebView && window.ReactNativeWebView.postMessage) {
            window.ReactNativeWebView.postMessage(JSON.stringify(obj));
          } else {
            window.parent.postMessage(JSON.stringify(obj), '*');
          }
        }

        // Fast tap utility to eliminate 300ms mobile browser delay
        function bindFastClick(el, fn) {
          if (!el) return;
          let handled = false;
          el.addEventListener('touchend', (e) => {
            handled = true;
            setTimeout(() => { handled = false; }, 300);
            e.stopPropagation();
            fn(e);
          }, { passive: false });
          el.addEventListener('click', (e) => {
            if (handled) {
              e.stopPropagation();
              e.preventDefault();
              return;
            }
            e.stopPropagation();
            fn(e);
          });
        }

        let currentSkipTimes = ${initialSkipTimes ? JSON.stringify(initialSkipTimes) : 'null'};
        let autoSkipIntro = ${prefs.autoSkipIntro ? 'true' : 'false'};
        let hasSkippedIntro = false;
        let autoSkipTimer = null;
        let autoSkipCountdown = 3;
        let isCountingDown = false;

        const btnSkipIntro = document.getElementById('btn-skip-intro');
        const skipIntroToast = document.getElementById('skip-intro-toast');
        let toastTimeout = null;

        function showSkipToast(text) {
          if (!skipIntroToast) return;
          if (text) {
            const span = skipIntroToast.querySelector('span');
            if (span) span.textContent = text;
          }
          skipIntroToast.classList.add('show');
          if (toastTimeout) clearTimeout(toastTimeout);
          toastTimeout = setTimeout(() => {
            skipIntroToast.classList.remove('show');
          }, 2500);
        }

        function cancelAutoSkipCountdown() {
          if (autoSkipTimer) {
            clearInterval(autoSkipTimer);
            autoSkipTimer = null;
          }
          isCountingDown = false;
          autoSkipCountdown = 3;
          if (btnSkipIntro) {
            btnSkipIntro.classList.remove('auto-counting');
            const span = btnSkipIntro.querySelector('span');
            if (span) span.textContent = 'İntroyu Geç';
          }
        }

        function performIntroSkip(isAuto = false) {
          cancelAutoSkipCountdown();
          if (currentSkipTimes && currentSkipTimes.op) {
            hasSkippedIntro = true;
            video.currentTime = currentSkipTimes.op.endTime;
            if (btnSkipIntro) btnSkipIntro.classList.remove('visible');
            showSkipToast('İntro Atlandı');
            if (isAuto) {
              sendToParent({ type: 'introAutoSkipped' });
            }
          }
        }

        function startAutoSkipCountdown() {
          if (isCountingDown || hasSkippedIntro) return;
          if (!currentSkipTimes || !currentSkipTimes.op) return;

          isCountingDown = true;
          autoSkipCountdown = 3;

          if (btnSkipIntro) {
            btnSkipIntro.classList.add('visible', 'auto-counting');
            const span = btnSkipIntro.querySelector('span');
            if (span) span.textContent = 'Atlanıyor (3)';
          }

          autoSkipTimer = setInterval(() => {
            if (video.paused || isSeeking || isSwiping) return;
            autoSkipCountdown--;
            if (autoSkipCountdown > 0) {
              if (btnSkipIntro) {
                const span = btnSkipIntro.querySelector('span');
                if (span) span.textContent = 'Atlanıyor (' + autoSkipCountdown + ')';
              }
            } else {
              performIntroSkip(true);
            }
          }, 1000);
        }

        window.setAutoSkipIntro = function(enabled) {
          autoSkipIntro = !!enabled;
          if (!autoSkipIntro) {
            cancelAutoSkipCountdown();
          }
        };

        window.setSkipTimes = function(data) {
          if (typeof data === 'string') {
            try { data = JSON.parse(data); } catch(e) { data = null; }
          }
          currentSkipTimes = data;
          hasSkippedIntro = false;
          cancelAutoSkipCountdown();
          if (!currentSkipTimes || !currentSkipTimes.op) {
            if (btnSkipIntro) btnSkipIntro.classList.remove('visible');
          }
        };

        if (btnSkipIntro) {
          bindFastClick(btnSkipIntro, (e) => {
            performIntroSkip(false);
          });
        }

        video.addEventListener('ended', () => {
          hasSkippedIntro = false;
          cancelAutoSkipCountdown();
        }, { passive: true });

        function updateLayoutMode() {
          const isLandscapeOrLarge = (window.innerHeight > 280 && window.innerWidth > 480) || _isFullscreenLocal;
          document.body.classList.toggle('is-fullscreen', _isFullscreenLocal);
          document.body.classList.toggle('is-spacious', isLandscapeOrLarge);
          const container = document.getElementById('player-container');
          if (container) container.classList.toggle('fullscreen', _isFullscreenLocal);
        }
        window.addEventListener('resize', updateLayoutMode, { passive: true });
        window.addEventListener('orientationchange', updateLayoutMode, { passive: true });
        
        const loadingOverlay = document.getElementById('loading-overlay');
        let hasStartedPlaying = false;
        
        video.addEventListener('waiting', () => {
          if (!hasStartedPlaying) loadingOverlay.style.opacity = '1';
        }, { passive: true });
        
        video.addEventListener('playing', () => {
          loadingOverlay.style.opacity = '0';
          hasStartedPlaying = true;
        }, { passive: true });
        
        let holdForIntro = ${holdForIntro ? 'true' : 'false'};

        video.addEventListener('canplay', () => {
          loadingOverlay.style.opacity = '0';
          if (!holdForIntro && !hasStartedPlaying && video.paused) {
            video.play().catch(() => {});
          }
        }, { passive: true });

        function hideControlsForIntro() {
          const ov = document.getElementById('controls-overlay');
          if (ov) ov.classList.add('hidden');
        }

        function tryStartMainPlayback() {
          if (holdForIntro) {
            video.pause();
            hideControlsForIntro();
            return;
          }
          video.play().catch(e => {
            console.log('Autoplay error, retrying:', e);
            video.play().catch(() => {});
          });
        }

        function initPlayer() {
          const defaultSpeed = ${prefs.defaultSpeed};
          if (isMp4) {
            video.preload = 'auto';
            video.src = videoUrl;
            video.addEventListener('loadedmetadata', function() {
              if (${startAt} > 0) video.currentTime = ${startAt};
              video.playbackRate = defaultSpeed;
              tryStartMainPlayback();
            });
            sendToParent({ type: 'qualityLevels', levels: [] });
            sendToParent({ type: 'qualitySelected', index: -1, label: 'Otomatik' });
            sendToParent({ type: 'speedSelected', speed: defaultSpeed, label: defaultSpeed === 1.0 ? 'Normal (1.0x)' : defaultSpeed + 'x' });
          } else if (Hls.isSupported()) {
            const hlsOptions = {
              maxBufferLength: 25,
              maxMaxBufferLength: 50,
              maxBufferSize: 30 * 1024 * 1024,
              backBufferLength: 15,
              maxBufferHole: 0.8,
              lowLatencyMode: false,
              startFragPrefetch: false,
              progressive: false,
              enableWorker: true,
              fragLoadingTimeOut: 15000,
              manifestLoadingTimeOut: 12000,
              levelLoadingTimeOut: 12000,
              fragLoadingMaxRetry: 5,
              levelLoadingMaxRetry: 5,
              capLevelToPlayerSize: ${activeClarity === 'ai-native' ? 'false' : 'true'},
              xhrSetup: function(xhr, reqUrl) {
                if (window.ReactNativeWebView && reqUrl && reqUrl.indexOf('tranimeizle.') !== -1) {
                  xhr.withCredentials = true;
                }
              }
            };
            const hls = new Hls(hlsOptions);
            hlsInstance = hls;
            const startHls = (srcUrl) => {
              hls.loadSource(srcUrl);
              hls.attachMedia(video);
            };
            if (videoUrl && videoUrl.indexOf('/api/watch/') !== -1) {
              fetch(videoUrl, window.ReactNativeWebView ? { credentials: 'include' } : {})
                .then(res => res.text())
                .then(rawPath => {
                  const trimmed = (rawPath || '').trim();
                  if (trimmed.indexOf('/w/') === 0) {
                    startHls('https://www.tranimeizle.live' + trimmed);
                  } else if (trimmed.indexOf('http') === 0) {
                    startHls(trimmed);
                  } else {
                    startHls(videoUrl);
                  }
                })
                .catch(err => {
                  console.error('Watch API fetch error:', err);
                  startHls(videoUrl);
                });
            } else {
              startHls(videoUrl);
            }
            
            hls.on(Hls.Events.MANIFEST_PARSED, function() {
              populateQualityLevels(hls.levels);
              if (${activeClarity === 'ai-native'}) {
                selectQuality(hls.levels.length - 1);
              } else {
                sendToParent({ type: 'qualitySelected', index: -1, label: 'Otomatik' });
              }
              video.playbackRate = defaultSpeed;
              sendToParent({ type: 'speedSelected', speed: defaultSpeed, label: defaultSpeed === 1.0 ? 'Normal (1.0x)' : defaultSpeed + 'x' });
              if (${startAt} > 0) video.currentTime = ${startAt};
              tryStartMainPlayback();
            });
            
            hls.on(Hls.Events.ERROR, function(event, data) {
              if (data.fatal) {
                switch(data.type) {
                  case Hls.ErrorTypes.NETWORK_ERROR:
                    hls.startLoad();
                    break;
                  case Hls.ErrorTypes.MEDIA_ERROR:
                    hls.recoverMediaError();
                    break;
                }
              }
            });
          } else if (video.canPlayType('application/vnd.apple.mpegurl')) {
            video.src = videoUrl;
            video.addEventListener('loadedmetadata', function() {
              if (${startAt} > 0) video.currentTime = ${startAt};
              video.playbackRate = defaultSpeed;
              tryStartMainPlayback();
            });
            sendToParent({ type: 'qualityLevels', levels: [] });
            sendToParent({ type: 'qualitySelected', index: -1, label: 'Otomatik' });
            sendToParent({ type: 'speedSelected', speed: defaultSpeed, label: defaultSpeed === 1.0 ? 'Normal (1.0x)' : defaultSpeed + 'x' });
          }
          sendToParent({ type: 'playerReady' });
        }

        window.loadNewSource = function(payload) {
          if (!payload || !payload.url) return;
          if (hlsInstance) {
            try { hlsInstance.destroy(); } catch (e) {}
            hlsInstance = null;
          }
          hasStartedPlaying = false;
          if (loadingOverlay) loadingOverlay.style.opacity = '1';
          const nextUrl = payload.url;
          const nextIsMp4 = !!payload.isMp4;
          const nextStartAt = Number(payload.startAt) || 0;
          if (nextIsMp4) {
            video.src = nextUrl;
            const onMeta = function() {
              video.removeEventListener('loadedmetadata', onMeta);
              if (nextStartAt > 0) video.currentTime = nextStartAt;
              video.play().catch(() => {});
            };
            video.addEventListener('loadedmetadata', onMeta);
          } else if (Hls.isSupported()) {
            const hls = new Hls({
              maxBufferLength: 25,
              maxMaxBufferLength: 50,
              maxBufferSize: 30 * 1024 * 1024,
              backBufferLength: 15,
              maxBufferHole: 0.8,
              enableWorker: true,
              capLevelToPlayerSize: ${activeClarity === 'ai-native' ? 'false' : 'true'},
            });
            hlsInstance = hls;
            hls.loadSource(nextUrl);
            hls.attachMedia(video);
            hls.on(Hls.Events.MANIFEST_PARSED, function() {
              populateQualityLevels(hls.levels);
              if (nextStartAt > 0) video.currentTime = nextStartAt;
              video.play().catch(() => {});
            });
          } else {
            video.src = nextUrl;
            video.play().catch(() => {});
          }
        };
        
        function populateQualityLevels(levels) {
          const formattedLevels = levels.map((lvl, idx) => ({
            index: idx,
            height: lvl.height
          }));
          sendToParent({ type: 'qualityLevels', levels: formattedLevels });
        }
        
        function selectQuality(index) {
          if (hlsInstance) {
            hlsInstance.nextLevel = index;
            const label = index === -1 ? 'Otomatik' : (hlsInstance.levels[index].height ? hlsInstance.levels[index].height + 'p' : 'Seviye ' + (index + 1));
            sendToParent({ type: 'qualitySelected', index: index, label: label });
          }
        }
        
        function setPlaySpeed(speed) {
          video.playbackRate = speed;
          sendToParent({ type: 'speedSelected', speed: speed, label: speed === 1.0 ? 'Normal (1.0x)' : speed + 'x' });
        }
        
        const btnPlayPause = document.getElementById('btn-play-pause');
        const playIcon = document.getElementById('play-icon');
        const pauseIcon = document.getElementById('pause-icon');
        
        bindFastClick(btnPlayPause, () => {
          togglePlay();
        });
        
        function togglePlay() {
          if (video.paused) {
            video.play().catch(e => console.log('Playback error:', e));
            playIcon.style.display = 'none';
            pauseIcon.style.display = 'block';
          } else {
            video.pause();
            playIcon.style.display = 'block';
            pauseIcon.style.display = 'none';
          }
          resetControlsTimeout();
        }
        
        video.addEventListener('play', () => {
          playIcon.style.display = 'none';
          pauseIcon.style.display = 'block';
          resetControlsTimeout();
        }, { passive: true });
        
        video.addEventListener('pause', () => {
          playIcon.style.display = 'block';
          pauseIcon.style.display = 'none';
          if (!isSwiping) {
            showControls();
          }
        }, { passive: true });
        
        const btnRewind = document.getElementById('btn-rewind');
        const btnForward = document.getElementById('btn-forward');
        let skipInterval = ${prefs.skipInterval};
        let doubleTapEnabled = ${prefs.doubleTapEnabled ? 'true' : 'false'};
        let swipeSeekEnabled = ${prefs.swipeSeekEnabled ? 'true' : 'false'};
        let autoNextEpisode = ${prefs.autoNextEpisode !== false ? 'true' : 'false'};
        
        bindFastClick(btnRewind, () => {
          video.currentTime = Math.max(0, video.currentTime - skipInterval);
          resetControlsTimeout();
        });
        
        bindFastClick(btnForward, () => {
          video.currentTime = Math.min(video.duration || 0, video.currentTime + skipInterval);
          resetControlsTimeout();
        });
        
        const btnFullscreen = document.getElementById('btn-fullscreen');
        const btnAspect = document.getElementById('btn-aspect');
        const container = document.getElementById('player-container');
        let isFillMode = ${prefs.defaultAspectMode === 'cover' ? 'true' : 'false'};
        video.style.objectFit = isFillMode ? 'cover' : 'contain';

        video.addEventListener('ended', () => {
          if (autoNextEpisode) {
            sendToParent({ type: 'nextEpisode' });
          }
        });

        if (btnAspect) {
          bindFastClick(btnAspect, () => {
            isFillMode = !isFillMode;
            video.style.objectFit = isFillMode ? 'cover' : 'contain';
            showSkipToast(isFillMode ? 'Ekranı Doldur' : 'Orijinal Oran');
            resetControlsTimeout();
          });
        }
        
        bindFastClick(btnFullscreen, () => {
          toggleFullscreen();
        });
        
        function toggleFullscreen() {
          if (window.ReactNativeWebView) {
            _isFullscreenLocal = !_isFullscreenLocal;
            updateFullscreenIcons(_isFullscreenLocal);
            updateLayoutMode();
            sendToParent({ type: 'fullscreen', isFullscreen: _isFullscreenLocal });
          } else {
            if (!document.fullscreenElement &&
                !document.mozFullScreenElement &&
                !document.webkitFullscreenElement &&
                !document.msFullscreenElement) {
              if (container.requestFullscreen) {
                container.requestFullscreen();
              } else if (container.msRequestFullscreen) {
                container.msRequestFullscreen();
              } else if (container.mozRequestFullScreen) {
                container.mozRequestFullScreen();
              } else if (container.webkitRequestFullscreen) {
                container.webkitRequestFullscreen(Element.ALLOW_KEYBOARD_INPUT);
              }
            } else {
              if (document.exitFullscreen) {
                document.exitFullscreen();
              } else if (document.msExitFullscreen) {
                document.msExitFullscreen();
              } else if (document.mozCancelFullScreen) {
                document.mozCancelFullScreen();
              } else if (document.webkitExitFullscreen) {
                document.webkitExitFullscreen();
              }
            }
          }
          resetControlsTimeout();
        }

        function updateFullscreenIcons(isFS) {
          const maxIcon = document.getElementById('fs-icon-maximize');
          const minIcon = document.getElementById('fs-icon-minimize');
          if (maxIcon && minIcon) {
            if (isFS) {
              maxIcon.style.display = 'none';
              minIcon.style.display = 'block';
            } else {
              maxIcon.style.display = 'block';
              minIcon.style.display = 'none';
            }
          }
        }

        function onFullscreenChange() {
          const isFS = !!(document.fullscreenElement ||
                       document.webkitFullscreenElement ||
                       document.mozFullScreenElement ||
                       document.msFullscreenElement);
          _isFullscreenLocal = isFS;
          updateFullscreenIcons(isFS);
          updateLayoutMode();
          sendToParent({ type: 'fullscreen', isFullscreen: isFS });
        }

        document.addEventListener('fullscreenchange', onFullscreenChange, { passive: true });
        document.addEventListener('webkitfullscreenchange', onFullscreenChange, { passive: true });
        document.addEventListener('mozfullscreenchange', onFullscreenChange, { passive: true });
        document.addEventListener('MSFullscreenChange', onFullscreenChange, { passive: true });
        
        const timeDisplay = document.getElementById('time-display');
        const progressFill = document.getElementById('progress-fill');
        const bufferFill = document.getElementById('buffer-fill');
        const progressBar = document.getElementById('progress-bar');
        const progressKnob = document.getElementById('progress-knob');
        
        function formatTime(seconds) {
          if (isNaN(seconds) || seconds === Infinity) return '00:00';
          const s = Math.floor(seconds % 60);
          const m = Math.floor((seconds / 60) % 60);
          const h = Math.floor(seconds / 3600);
          const pad = (n) => n.toString().padStart(2, '0');
          if (h > 0) return pad(h) + ':' + pad(m) + ':' + pad(s);
          return pad(m) + ':' + pad(s);
        }
        
        let lastSentTime = 0;
        video.addEventListener('timeupdate', () => {
          const current = video.currentTime;
          const duration = video.duration || 0;
          timeDisplay.textContent = formatTime(current) + ' / ' + formatTime(duration);
          
          if (duration > 0) {
            const pct = (current / duration) * 100;
            progressFill.style.width = pct + '%';
            if (!isSeeking) {
              progressKnob.style.left = pct + '%';
            }
          }

          if (currentSkipTimes && currentSkipTimes.op) {
            const opStart = currentSkipTimes.op.startTime;
            const opEnd = currentSkipTimes.op.endTime;
            const inIntro = current >= opStart && current < opEnd;

            if (inIntro) {
              if (autoSkipIntro && !hasSkippedIntro) {
                startAutoSkipCountdown();
              } else {
                if (!isCountingDown && btnSkipIntro) {
                  btnSkipIntro.classList.add('visible');
                  btnSkipIntro.classList.remove('auto-counting');
                  const span = btnSkipIntro.querySelector('span');
                  if (span) span.textContent = 'İntroyu Geç';
                }
              }
            } else {
              if (isCountingDown) {
                cancelAutoSkipCountdown();
              }
              if (btnSkipIntro) btnSkipIntro.classList.remove('visible');
            }
          } else {
            if (isCountingDown) {
              cancelAutoSkipCountdown();
            }
            if (btnSkipIntro) btnSkipIntro.classList.remove('visible');
          }

          if (Math.abs(current - lastSentTime) > 1.2) {
            sendToParent({
              type: 'timeupdate',
              currentTime: current,
              duration: isFinite(video.duration) ? video.duration : 0,
            });
            lastSentTime = current;
          }
        }, { passive: true });
        
        video.addEventListener('progress', () => {
          const duration = video.duration || 0;
          if (duration > 0 && video.buffered.length > 0) {
            const bufferedEnd = video.buffered.end(video.buffered.length - 1);
            bufferFill.style.width = (bufferedEnd / duration) * 100 + '%';
          }
        }, { passive: true });
        
        video.addEventListener('loadedmetadata', () => {
          timeDisplay.textContent = '00:00 / ' + formatTime(video.duration || 0);
        }, { passive: true });
        
        let isSeeking = false;
        const progressTooltip = document.getElementById('progress-tooltip');
        
        function seekTo(event) {
          const rect = progressBar.getBoundingClientRect();
          const clientX = event.clientX || (event.touches && event.touches[0] ? event.touches[0].clientX : 0);
          let pct = (clientX - rect.left) / rect.width;
          pct = Math.max(0, Math.min(1, pct));
          const duration = video.duration || 0;
          const targetTime = pct * duration;
          video.currentTime = targetTime;
          progressFill.style.width = (pct * 100) + '%';
          progressKnob.style.left = (pct * 100) + '%';
          resetControlsTimeout();
          updateTooltip(clientX, rect.left, rect.width, targetTime);
        }

        function updateTooltip(clientX, rectLeft, rectWidth, time) {
          progressTooltip.style.display = 'block';
          progressTooltip.textContent = formatTime(time);
          const relativeX = clientX - rectLeft;
          const posX = Math.max(0, Math.min(rectWidth, relativeX));
          progressTooltip.style.left = posX + 'px';
        }

        function hideTooltip() {
          progressTooltip.style.display = 'none';
        }
        
        progressBar.addEventListener('click', (e) => {
          e.stopPropagation();
          seekTo(e);
          setTimeout(hideTooltip, 1000);
        });
        
        progressBar.addEventListener('touchstart', (e) => {
          e.stopPropagation();
          isSeeking = true;
          progressBar.classList.add('seeking');
          seekTo(e.touches[0]);
        }, { passive: false });
        
        progressBar.addEventListener('touchmove', (e) => {
          if (isSeeking) {
            e.preventDefault();
            seekTo(e.touches[0]);
          }
        }, { passive: false });
        
        progressBar.addEventListener('touchend', (e) => {
          if (isSeeking) {
            e.stopPropagation();
            isSeeking = false;
            progressBar.classList.remove('seeking');
            setTimeout(hideTooltip, 800);
          }
        }, { passive: false });
        
        const btnSettings = document.getElementById('btn-settings');
        const inlineMenu = document.getElementById('inline-settings-menu');
        let isInlineSettingsOpen = false;
        let inlineMenuTab = 'main';
        let currentQualityIdx = -1;
        let currentQualityText = 'Otomatik';
        let currentSpeedVal = ${prefs.defaultSpeed};
        let currentClarityVal = '${activeClarity}';
        let availableLevelsCache = [];

        function closeInlineSettings() {
          isInlineSettingsOpen = false;
          if (inlineMenu) inlineMenu.classList.remove('open');
        }

        function renderInlineSettings() {
          if (!inlineMenu) return;
          const clarityLabels = { off: 'Kapalı', performance: 'Performans', balanced: 'Dengeli', 'ai-native': 'AI Native' };
          if (inlineMenuTab === 'main') {
            inlineMenu.innerHTML =
              '<button class="ism-item" data-tab="quality"><span>Kalite</span><span class="ism-val">' + currentQualityText + ' ›</span></button>' +
              '<button class="ism-item" data-tab="speed"><span>Oynatma Hızı</span><span class="ism-val">' + (currentSpeedVal === 1 ? 'Normal' : currentSpeedVal + 'x') + ' ›</span></button>' +
              '<button class="ism-item" data-tab="clarity"><span>Görüntü Netliği</span><span class="ism-val">' + (clarityLabels[currentClarityVal] || 'Kapalı') + ' ›</span></button>';
          } else if (inlineMenuTab === 'quality') {
            let html = '<div class="ism-header" data-back="1">‹ Kalite</div>';
            html += '<button class="ism-item ' + (currentQualityIdx === -1 ? 'active' : '') + '" data-quality="-1"><span>Otomatik</span>' + (currentQualityIdx === -1 ? '<span>✓</span>' : '') + '</button>';
            availableLevelsCache.forEach(function(lvl) {
              const lbl = lvl.height ? (lvl.height + 'p') : ('Kalite ' + (lvl.index + 1));
              const act = currentQualityIdx === lvl.index;
              html += '<button class="ism-item ' + (act ? 'active' : '') + '" data-quality="' + lvl.index + '"><span>' + lbl + '</span>' + (act ? '<span>✓</span>' : '') + '</button>';
            });
            inlineMenu.innerHTML = html;
          } else if (inlineMenuTab === 'speed') {
            let html = '<div class="ism-header" data-back="1">‹ Oynatma Hızı</div>';
            [0.5, 0.75, 1, 1.25, 1.5, 2, 3].forEach(function(sp) {
              const act = Math.abs(currentSpeedVal - sp) < 0.01;
              html += '<button class="ism-item ' + (act ? 'active' : '') + '" data-speed="' + sp + '"><span>' + (sp === 1 ? 'Normal (1x)' : sp + 'x') + '</span>' + (act ? '<span>✓</span>' : '') + '</button>';
            });
            inlineMenu.innerHTML = html;
          } else if (inlineMenuTab === 'clarity') {
            let html = '<div class="ism-header" data-back="1">‹ Görüntü Netliği</div>';
            [
              { v: 'off', l: 'Kapalı' },
              { v: 'performance', l: 'Performans' },
              { v: 'balanced', l: 'Dengeli' },
              { v: 'ai-native', l: 'AI Native' }
            ].forEach(function(m) {
              const act = currentClarityVal === m.v;
              html += '<button class="ism-item ' + (act ? 'active' : '') + '" data-clarity="' + m.v + '"><span>' + m.l + '</span>' + (act ? '<span>✓</span>' : '') + '</button>';
            });
            inlineMenu.innerHTML = html;
          }
        }

        if (inlineMenu) {
          inlineMenu.addEventListener('click', function(e) {
            e.stopPropagation();
            const el = e.target.closest('[data-tab],[data-back],[data-quality],[data-speed],[data-clarity]');
            if (!el) return;
            if (el.dataset.back) {
              inlineMenuTab = 'main';
              renderInlineSettings();
              return;
            }
            if (el.dataset.tab) {
              inlineMenuTab = el.dataset.tab;
              renderInlineSettings();
              return;
            }
            if (el.dataset.quality !== undefined) {
              const idx = parseInt(el.dataset.quality, 10);
              currentQualityIdx = idx;
              const found = availableLevelsCache.find(function(l) { return l.index === idx; });
              currentQualityText = idx === -1 ? 'Otomatik' : (found && found.height ? (found.height + 'p') : ('Kalite ' + (idx + 1)));
              if (window.selectQuality) window.selectQuality(idx);
              closeInlineSettings();
              return;
            }
            if (el.dataset.speed !== undefined) {
              const sp = parseFloat(el.dataset.speed);
              currentSpeedVal = sp;
              if (window.setPlaySpeed) window.setPlaySpeed(sp);
              closeInlineSettings();
              return;
            }
            if (el.dataset.clarity !== undefined) {
              const cm = el.dataset.clarity;
              currentClarityVal = cm;
              if (window.setClarityMode) window.setClarityMode(cm);
              closeInlineSettings();
              return;
            }
          });
        }

        bindFastClick(btnSettings, () => {
          if (!window.ReactNativeWebView) {
            isInlineSettingsOpen = !isInlineSettingsOpen;
            if (isInlineSettingsOpen) {
              inlineMenuTab = 'main';
              if (hlsInstance && Array.isArray(hlsInstance.levels)) {
                availableLevelsCache = hlsInstance.levels.map(function(l, i) { return { index: i, height: l.height }; });
              }
              renderInlineSettings();
              if (inlineMenu) inlineMenu.classList.add('open');
              showControls();
            } else {
              closeInlineSettings();
            }
            return;
          }
          video.pause();
          sendToParent({ type: 'openSettings' });
          resetControlsTimeout();
        });

        const btnNextEpisode = document.getElementById('btn-next-episode');
        if (btnNextEpisode) {
          bindFastClick(btnNextEpisode, () => {
            sendToParent({ type: 'nextEpisode' });
          });
        }
        
        const controlsOverlay = document.getElementById('controls-overlay');
        const clickBackdrop = document.getElementById('click-backdrop');
        let controlsTimer = null;
        
        function showControls() {
          controlsOverlay.classList.remove('hidden');
          resetControlsTimeout();
        }
        
        function hideControls() {
          if (!video.paused && !isInlineSettingsOpen) {
            controlsOverlay.classList.add('hidden');
          }
        }

        // Desktop mouse hover reveals controls cleanly and hides on mouseleave
        container.addEventListener('mousemove', () => {
          showControls();
        }, { passive: true });
        container.addEventListener('mouseenter', () => {
          showControls();
        }, { passive: true });
        container.addEventListener('mouseleave', () => {
          if (!video.paused && !isInlineSettingsOpen) {
            controlsOverlay.classList.add('hidden');
          }
        }, { passive: true });
        container.addEventListener('click', () => {
          if (isInlineSettingsOpen) closeInlineSettings();
          container.focus({ preventScroll: true });
        });

        // Native HTML5 fullscreenchange sync (single-click fullscreen without React remount)
        document.addEventListener('fullscreenchange', () => {
          const fsNow = Boolean(document.fullscreenElement);
          _isFullscreenLocal = fsNow;
          if (typeof updateFullscreenIcons === 'function') updateFullscreenIcons(fsNow);
          updateLayoutMode();
          showControls();
        });

        // Desktop Keyboard Shortcuts: Left/Right arrows, Space, F, M, Up/Down volume
        window.addEventListener('keydown', (e) => {
          if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;
          if (e.key === 'ArrowRight') {
            e.preventDefault();
            video.currentTime = Math.min(video.duration || 0, video.currentTime + skipInterval);
            showSkipToast('+' + skipInterval + ' sn');
            showControls();
          } else if (e.key === 'ArrowLeft') {
            e.preventDefault();
            video.currentTime = Math.max(0, video.currentTime - skipInterval);
            showSkipToast('-' + skipInterval + ' sn');
            showControls();
          } else if (e.key === ' ' || e.key === 'k' || e.key === 'K') {
            e.preventDefault();
            togglePlay();
            showControls();
          } else if (e.key === 'f' || e.key === 'F') {
            e.preventDefault();
            toggleFullscreen();
          } else if (e.key === 'm' || e.key === 'M') {
            e.preventDefault();
            video.muted = !video.muted;
            showSkipToast(video.muted ? 'Sessiz' : 'Ses Açık');
            showControls();
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            video.volume = Math.min(1, (video.volume || 1) + 0.1);
            showSkipToast('Ses %' + Math.round(video.volume * 100));
            showControls();
          } else if (e.key === 'ArrowDown') {
            e.preventDefault();
            video.volume = Math.max(0, (video.volume || 1) - 0.1);
            showSkipToast('Ses %' + Math.round(video.volume * 100));
            showControls();
          } else if (e.key === 'Escape' && isInlineSettingsOpen) {
            closeInlineSettings();
          }
        });
        
        function resetControlsTimeout() {
          clearTimeout(controlsTimer);
          if (!video.paused && !controlsOverlay.classList.contains('hidden')) {
            controlsTimer = setTimeout(hideControls, 3500);
          }
        }
        
        let dtTimerLeft = null;
        let dtTimerRight = null;
        function triggerDoubleTapFeedback(side) {
          const overlay = document.getElementById('double-tap-' + side);
          if (!overlay) return;
          if (side === 'left') {
            clearTimeout(dtTimerLeft);
            overlay.classList.remove('active');
            void overlay.offsetWidth;
            overlay.classList.add('active');
            dtTimerLeft = setTimeout(() => overlay.classList.remove('active'), 550);
          } else {
            clearTimeout(dtTimerRight);
            overlay.classList.remove('active');
            void overlay.offsetWidth;
            overlay.classList.add('active');
            dtTimerRight = setTimeout(() => overlay.classList.remove('active'), 550);
          }
        }

        // INSTANT TAP & DOUBLE-TAP ENGINE
        let singleTapTimer = null;
        let lastTapTime = 0;
        let lastTapX = 0;
        let lastSeekTapTime = 0;
        let lastSeekSide = null;
        
        function handleInstantTap(touchX) {
          const now = Date.now();
          const timeSinceLastTap = now - lastTapTime;
          const timeSinceLastSeek = now - lastSeekTapTime;
          const rect = document.getElementById('player-container').getBoundingClientRect();
          const relativeX = touchX - rect.left;
          const isHidden = controlsOverlay.classList.contains('hidden');
          const isLeftSide = relativeX < rect.width * 0.38;
          const isRightSide = relativeX > rect.width * 0.62;
          
          // 1. Multi-tap seek continuation (3rd, 4th quick tap within 420ms on the same seek side)
          if (${prefs.doubleTapEnabled} && timeSinceLastSeek < 420 && lastSeekSide && ((lastSeekSide === 'left' && isLeftSide) || (lastSeekSide === 'right' && isRightSide))) {
            if (singleTapTimer) {
              clearTimeout(singleTapTimer);
              singleTapTimer = null;
            }
            lastSeekTapTime = now;
            lastTapTime = now;
            lastTapX = touchX;
            if (lastSeekSide === 'left') {
              video.currentTime = Math.max(0, video.currentTime - skipInterval);
              triggerDoubleTapFeedback('left');
            } else {
              video.currentTime = Math.min(video.duration || 0, video.currentTime + skipInterval);
              triggerDoubleTapFeedback('right');
            }
            if (isHidden) {
              controlsOverlay.classList.add('hidden');
            }
            return;
          }

          // 2. Double-tap detection (2nd tap within 280ms)
          if (doubleTapEnabled && timeSinceLastTap < 280 && timeSinceLastTap > 0 && Math.abs(touchX - lastTapX) < 130 && (isLeftSide || isRightSide)) {
            // Cancel pending single tap toggle before controls ever show!
            if (singleTapTimer) {
              clearTimeout(singleTapTimer);
              singleTapTimer = null;
            }
            lastTapTime = 0; // consumed
            const side = isLeftSide ? 'left' : 'right';
            lastSeekSide = side;
            lastSeekTapTime = now;
            
            if (side === 'left') {
              video.currentTime = Math.max(0, video.currentTime - skipInterval);
              triggerDoubleTapFeedback('left');
            } else {
              video.currentTime = Math.min(video.duration || 0, video.currentTime + skipInterval);
              triggerDoubleTapFeedback('right');
            }

            // CRITICAL: Keep controls hidden if they were hidden!
            if (isHidden) {
              controlsOverlay.classList.add('hidden');
            } else {
              resetControlsTimeout();
            }
            return;
          }
          
          // Record this tap
          lastTapTime = now;
          lastTapX = touchX;
          lastSeekSide = null;
          
          // 3. Single-tap handling:
          if (!isHidden) {
            // Controls currently visible: tapping empty area immediately hides controls (0ms)
            if (singleTapTimer) {
              clearTimeout(singleTapTimer);
              singleTapTimer = null;
            }
            hideControls();
          } else {
            // Controls currently hidden:
            // Wait 175ms so double-tap can cancel it before controls ever appear!
            if (singleTapTimer) {
              clearTimeout(singleTapTimer);
            }
            if (doubleTapEnabled) {
              singleTapTimer = setTimeout(() => {
                showControls();
                singleTapTimer = null;
              }, 175);
            } else {
              showControls();
            }
          }
        }

        let backdropTouchStartX = 0;
        let backdropTouchStartY = 0;
        let backdropHasMoved = false;

        function onBackdropTouchStart(e) {
          const touch = e.touches[0];
          backdropTouchStartX = touch.clientX;
          backdropTouchStartY = touch.clientY;
          backdropHasMoved = false;
        }

        function onBackdropTouchEnd(e) {
          if (backdropHasMoved) return;
          const touch = e.changedTouches ? e.changedTouches[0] : null;
          const touchX = touch ? touch.clientX : backdropTouchStartX;
          e.preventDefault();
          handleInstantTap(touchX);
        }

        function onBackdropClick(e) {
          if (backdropHasMoved) {
            backdropHasMoved = false;
            return;
          }
          if (e.target.closest('button, .progress-bar-container')) return;
          const touchX = e.clientX || backdropTouchStartX;
          handleInstantTap(touchX);
        }

        clickBackdrop.addEventListener('touchstart', onBackdropTouchStart, { passive: true });
        clickBackdrop.addEventListener('touchmove', (e) => {
          const touch = e.touches[0];
          if (Math.abs(touch.clientX - backdropTouchStartX) > 10 || Math.abs(touch.clientY - backdropTouchStartY) > 10) {
            backdropHasMoved = true;
          }
        }, { passive: true });
        clickBackdrop.addEventListener('touchend', onBackdropTouchEnd, { passive: false });
        clickBackdrop.addEventListener('click', onBackdropClick);

        controlsOverlay.addEventListener('touchstart', onBackdropTouchStart, { passive: true });
        controlsOverlay.addEventListener('touchmove', (e) => {
          const touch = e.touches[0];
          if (Math.abs(touch.clientX - backdropTouchStartX) > 10 || Math.abs(touch.clientY - backdropTouchStartY) > 10) {
            backdropHasMoved = true;
          }
        }, { passive: true });
        controlsOverlay.addEventListener('touchend', (e) => {
          if (e.target.closest('button, .progress-bar-container')) return;
          onBackdropTouchEnd(e);
        }, { passive: false });
        controlsOverlay.addEventListener('click', (e) => {
          if (e.target.closest('button, .progress-bar-container')) return;
          onBackdropClick(e);
        });

        // Swipe to Seek functionality (Passive with active scrub check)
        const swipeHud = document.getElementById('swipe-hud');
        const swipeHudTime = document.getElementById('swipe-hud-time');
        const swipeHudChange = document.getElementById('swipe-hud-change');
        
        function showSwipeHud(targetTime, delta) {
          swipeHudTime.textContent = formatTime(targetTime);
          const sign = delta >= 0 ? '+' : '';
          swipeHudChange.textContent = '[' + sign + formatTime(delta) + ']';
          swipeHud.classList.add('active');
        }
        
        function hideSwipeHud() {
          swipeHud.classList.remove('active');
        }

        let swipeStartX = 0;
        let swipeStartY = 0;
        let swipeInitialTime = 0;
        let swipeCurrentTargetTime = 0;
        
        function handleSwipeStart(e) {
          if (!swipeSeekEnabled) return;
          if (e.target.closest('button, .progress-bar-container')) return;
          const touch = e.touches[0];
          swipeStartX = touch.clientX;
          swipeStartY = touch.clientY;
          swipeInitialTime = video.currentTime;
          isSwiping = false;
          controlsWereHiddenOnSwipeStart = controlsOverlay.classList.contains('hidden');
        }

        function handleSwipeMove(e) {
          if (!swipeSeekEnabled || swipeStartX === 0) return;
          const touch = e.touches[0];
          const deltaX = touch.clientX - swipeStartX;
          const deltaY = touch.clientY - swipeStartY;
          
          if (!isSwiping && Math.abs(deltaX) > 15 && Math.abs(deltaX) > Math.abs(deltaY) * 1.3) {
            isSwiping = true;
            backdropHasMoved = true;
            if (singleTapTimer) {
              clearTimeout(singleTapTimer);
              singleTapTimer = null;
            }
            video.pause();
            // DO NOT show controls! Media buttons must NOT pop up!
            clearTimeout(controlsTimer);
          }
          
          if (isSwiping) {
            e.preventDefault();
            const rect = clickBackdrop.getBoundingClientRect();
            const swipeSensitivity = 180; 
            const deltaSeconds = -(deltaX / rect.width) * swipeSensitivity;
            swipeCurrentTargetTime = Math.max(0, Math.min(video.duration || 0, swipeInitialTime + deltaSeconds));
            showSwipeHud(swipeCurrentTargetTime, deltaSeconds);
          }
        }

        function handleSwipeEnd(e) {
          if (!swipeSeekEnabled || !isSwiping) {
            swipeStartX = 0;
            return;
          }
          video.currentTime = swipeCurrentTargetTime;
          hideSwipeHud();
          video.play().catch(() => {});
          isSwiping = false;
          swipeStartX = 0;
          if (controlsWereHiddenOnSwipeStart) {
            controlsOverlay.classList.add('hidden');
          } else {
            resetControlsTimeout();
          }
        }

        clickBackdrop.addEventListener('touchstart', handleSwipeStart, { passive: true });
        clickBackdrop.addEventListener('touchmove', handleSwipeMove, { passive: false });
        clickBackdrop.addEventListener('touchend', handleSwipeEnd, { passive: true });

        controlsOverlay.addEventListener('touchstart', handleSwipeStart, { passive: true });
        controlsOverlay.addEventListener('touchmove', handleSwipeMove, { passive: false });
        controlsOverlay.addEventListener('touchend', handleSwipeEnd, { passive: true });
        
        window.setFullscreenMode = function(isFS) {
          _isFullscreenLocal = !!isFS;
          updateFullscreenIcons(_isFullscreenLocal);
          updateLayoutMode();
        };

        window.setButtonSize = function(size) {
          let scale = 1.0;
          if (size === 'small') scale = 0.82;
          if (size === 'large') scale = 1.22;
          document.documentElement.style.setProperty('--btn-pref-scale', scale);
        };

        window.playVideo = function() {
          const vid = document.getElementById('player');
          if (vid && vid.paused) vid.play();
        };

        window.setClarityMode = function(mode) {
          const vid = document.getElementById('player');
          if (!vid) return;
          
          if (mode === 'performance') {
            vid.style.filter = 'contrast(1.06) saturate(1.10)';
          } else if (mode === 'balanced') {
            vid.style.filter = 'contrast(1.12) saturate(1.18)';
          } else if (mode === 'ai-native') {
            vid.style.filter = 'contrast(1.18) saturate(1.26) brightness(1.02)';
          } else {
            vid.style.filter = '';
          }
        };

        window.applyPlayerPrefs = function(p) {
          if (!p || typeof p !== 'object') return;
          if (typeof p.doubleTapEnabled === 'boolean') doubleTapEnabled = p.doubleTapEnabled;
          if (typeof p.swipeSeekEnabled === 'boolean') swipeSeekEnabled = p.swipeSeekEnabled;
          if (typeof p.autoNextEpisode === 'boolean') autoNextEpisode = p.autoNextEpisode;
          if (typeof p.autoSkipIntro === 'boolean' && window.setAutoSkipIntro) {
            window.setAutoSkipIntro(p.autoSkipIntro);
          }
          if (p.skipInterval && Number(p.skipInterval) > 0) {
            skipInterval = Number(p.skipInterval);
            document.querySelectorAll('.btn-label').forEach((el) => {
              el.textContent = String(skipInterval);
            });
            const dtLeft = document.querySelector('#double-tap-left .double-tap-text span');
            const dtRight = document.querySelector('#double-tap-right .double-tap-text span');
            if (dtLeft) dtLeft.textContent = skipInterval + 's';
            if (dtRight) dtRight.textContent = skipInterval + 's';
          }
          if (p.buttonSize && window.setButtonSize) {
            window.setButtonSize(p.buttonSize);
          }
          if (p.clarityMode && window.setClarityMode) {
            window.setClarityMode(p.clarityMode);
          }
          if (p.defaultSpeed && Number(p.defaultSpeed) > 0) {
            video.playbackRate = Number(p.defaultSpeed);
          }
          if (p.defaultAspectMode) {
            isFillMode = p.defaultAspectMode === 'cover';
            video.style.objectFit = isFillMode ? 'cover' : 'contain';
          }
        };

        window.addEventListener('message', (event) => {
          try {
            let data = event.data;
            if (typeof data === 'string') data = JSON.parse(data);
            if (data && data.type) {
              if (data.type === 'selectQuality') {
                selectQuality(data.value);
              } else if (data.type === 'setPlaySpeed') {
                setPlaySpeed(data.value);
              } else if (data.type === 'setClarityMode') {
                if (window.setClarityMode) window.setClarityMode(data.value);
              } else if (data.type === 'setFullscreenMode') {
                if (window.setFullscreenMode) window.setFullscreenMode(data.value);
              } else if (data.type === 'setButtonSize') {
                if (window.setButtonSize) window.setButtonSize(data.value);
              } else if (data.type === 'setSkipTimes') {
                if (window.setSkipTimes) window.setSkipTimes(data.value);
              } else if (data.type === 'desktopKey') {
                window.dispatchEvent(new KeyboardEvent('keydown', { key: data.value, bubbles: true, cancelable: true }));
              } else if (data.type === 'loadSource' && window.loadNewSource) {
                window.loadNewSource(data.value);
              } else if (data.type === 'setAutoSkipIntro') {
                if (window.setAutoSkipIntro) window.setAutoSkipIntro(data.value);
              } else if (data.type === 'applyPlayerPrefs') {
                if (window.applyPlayerPrefs) window.applyPlayerPrefs(data.value);
              } else if (data.type === 'playVideo') {
                if (window.playVideo) window.playVideo();
              }
            }
          } catch (e) {
            console.error('Error handling parent message in iframe:', e);
          }
        });

        window.releaseIntroHold = function() {
          holdForIntro = false;
          clearTimeout(controlsTimer);
          controlsOverlay.classList.add('hidden');
          loadingOverlay.style.opacity = '0';
          video.play().catch(e => {
            console.log('Post-intro play retry:', e);
            video.play().catch(() => {});
          });
        };

        initPlayer();
        if (!holdForIntro) {
          showControls();
        } else {
          clearTimeout(controlsTimer);
          controlsOverlay.classList.add('hidden');
          loadingOverlay.style.opacity = '0';
        }
        updateLayoutMode();
      <\/script>
    </body>
    </html>
  `;
};

function VideoPlayerWrapper({ videoUrl, onMessage, webViewRef, clarityMode, startAt, playerPrefs, isFullscreen, aniSkipData, holdForIntro = false }) {
  const refererUrl = getRefererForUrl(videoUrl);
  console.log('[WatchScreen] Playing video directly with Referer baseUrl:', refererUrl);

  const isSibnet = videoUrl && (videoUrl.includes('sibnet.ru') || videoUrl.toLowerCase().includes('.mp4'));
  let videoSourceUrl = videoUrl;
  let isMp4 = false;

  if (isSibnet) {
    isMp4 = true;
    console.log('[WatchScreen] Playing Sibnet tokenized video via custom player:', videoSourceUrl);
  } else if (videoUrl && videoUrl.toLowerCase().includes('.mp4')) {
    isMp4 = true;
  }

  const [initialHtml] = useState(() => generatePlayerHtml(videoSourceUrl, isMp4, clarityMode, startAt, playerPrefs, aniSkipData, holdForIntro));

  useEffect(() => {
    if (webViewRef.current) {
      webViewRef.current.injectJavaScript(`if(window.setClarityMode) { window.setClarityMode('${clarityMode}'); } true;`);
    }
  }, [clarityMode]);

  useEffect(() => {
    if (webViewRef.current) {
      webViewRef.current.injectJavaScript(`if(window.setFullscreenMode) { window.setFullscreenMode(${!!isFullscreen}); } true;`);
    }
  }, [isFullscreen]);

  useEffect(() => {
    if (webViewRef.current && playerPrefs) {
      webViewRef.current.injectJavaScript(`if(window.applyPlayerPrefs) { window.applyPlayerPrefs(${JSON.stringify(playerPrefs)}); } true;`);
    }
  }, [playerPrefs]);

  useEffect(() => {
    if (webViewRef.current && typeof playerPrefs?.autoSkipIntro !== 'undefined') {
      webViewRef.current.injectJavaScript(`if(window.setAutoSkipIntro) { window.setAutoSkipIntro(${!!playerPrefs.autoSkipIntro}); } true;`);
    }
  }, [playerPrefs?.autoSkipIntro]);

  useEffect(() => {
    if (webViewRef.current && aniSkipData) {
      webViewRef.current.injectJavaScript(`if(window.setSkipTimes) { window.setSkipTimes(${JSON.stringify(aniSkipData)}); } true;`);
    }
  }, [aniSkipData]);

  return (
    <WebView
      ref={webViewRef}
      source={{ html: initialHtml, baseUrl: refererUrl }}
      originWhitelist={['*']}
      sharedCookiesEnabled={true}
      thirdPartyCookiesEnabled={true}
      javaScriptEnabled={true}
      domStorageEnabled={true}
      cacheEnabled={true}
      cacheMode="LOAD_DEFAULT"
      allowsFullscreenVideo={true}
      mediaPlaybackRequiresUserAction={false}
      allowsInlineMediaPlayback={true}
      mixedContentMode="always"
      androidLayerType="none"
      scrollEnabled={false}
      bounces={false}
      style={styles.videoPlayer}
      onMessage={onMessage}
    />
  );
}

function WebVideoPlayer({ videoUrl, onMessage, webViewRef, clarityMode, startAt, playerPrefs, isFullscreen, aniSkipData }) {
  const isSibnet = videoUrl && (videoUrl.includes('sibnet.ru') || videoUrl.toLowerCase().includes('.mp4'));
  let videoSourceUrl = videoUrl;
  let isMp4 = false;

  if (isSibnet) {
    isMp4 = true;
  } else if (videoUrl && videoUrl.toLowerCase().includes('.mp4')) {
    isMp4 = true;
  }

  // On Electron desktop, always route tranimeizle HLS / watch URLs through local Node.js /__hls__ proxy
  if (
    typeof window !== 'undefined' &&
    window.__CLOFTHEL_DESKTOP__?.isDesktop &&
    videoSourceUrl &&
    !isMp4 &&
    !videoSourceUrl.includes('/__hls__') &&
    (videoSourceUrl.includes('tranimeizle.') || videoSourceUrl.includes('/api/watch/'))
  ) {
    videoSourceUrl = `${window.location.origin}/__hls__?url=${encodeURIComponent(videoSourceUrl)}`;
  }

  // Keep iframe mounted across episode changes so HTML5 fullscreen NEVER exits!
  const [initialHtml] = useState(() =>
    generatePlayerHtml(videoSourceUrl, isMp4, clarityMode, startAt, playerPrefs, aniSkipData)
  );
  const lastLoadedUrlRef = useRef(videoSourceUrl);

  useEffect(() => {
    if (!videoSourceUrl || videoSourceUrl === lastLoadedUrlRef.current) return;
    lastLoadedUrlRef.current = videoSourceUrl;
    if (webViewRef.current && webViewRef.current.contentWindow) {
      webViewRef.current.contentWindow.postMessage(
        JSON.stringify({
          type: 'loadSource',
          value: { url: videoSourceUrl, isMp4, startAt: startAt || 0 },
        }),
        '*'
      );
    }
  }, [videoSourceUrl, isMp4, startAt]);

  useEffect(() => {
    if (webViewRef.current && webViewRef.current.contentWindow) {
      webViewRef.current.contentWindow.postMessage(JSON.stringify({ type: 'setClarityMode', value: clarityMode }), '*');
    }
  }, [clarityMode]);

  useEffect(() => {
    if (webViewRef.current && webViewRef.current.contentWindow) {
      webViewRef.current.contentWindow.postMessage(JSON.stringify({ type: 'setFullscreenMode', value: !!isFullscreen }), '*');
    }
  }, [isFullscreen]);

  useEffect(() => {
    if (webViewRef.current && webViewRef.current.contentWindow && playerPrefs?.buttonSize) {
      webViewRef.current.contentWindow.postMessage(JSON.stringify({ type: 'setButtonSize', value: playerPrefs.buttonSize }), '*');
    }
  }, [playerPrefs?.buttonSize]);

  useEffect(() => {
    if (webViewRef.current && webViewRef.current.contentWindow && typeof playerPrefs?.autoSkipIntro !== 'undefined') {
      webViewRef.current.contentWindow.postMessage(JSON.stringify({ type: 'setAutoSkipIntro', value: !!playerPrefs.autoSkipIntro }), '*');
    }
  }, [playerPrefs?.autoSkipIntro]);

  useEffect(() => {
    if (webViewRef.current && webViewRef.current.contentWindow && aniSkipData) {
      webViewRef.current.contentWindow.postMessage(JSON.stringify({ type: 'setSkipTimes', value: aniSkipData }), '*');
    }
  }, [aniSkipData]);

  useEffect(() => {
    if (Platform.OS !== 'web') return;

    const handler = (event) => {
      try {
        let data = event.data;
        if (typeof data === 'string') {
          data = JSON.parse(data);
        }
        if (data && data.type) {
          onMessage({ nativeEvent: { data: JSON.stringify(data) } });
        }
      } catch (e) {
        // Ignore cross-origin or parse errors
      }
    };

    window.addEventListener('message', handler);

    const keyHandler = (e) => {
      if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;
      const iframeWin = webViewRef.current && webViewRef.current.contentWindow;
      if (!iframeWin) return;
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft' || e.key === ' ' || e.key === 'f' || e.key === 'F' || e.key === 'm' || e.key === 'M') {
        e.preventDefault();
        iframeWin.postMessage(JSON.stringify({ type: 'desktopKey', value: e.key }), '*');
      }
    };
    window.addEventListener('keydown', keyHandler);

    return () => {
      window.removeEventListener('message', handler);
      window.removeEventListener('keydown', keyHandler);
    };
  }, [onMessage]);

  return (
    <View style={styles.videoPlayer}>
      <iframe
        ref={webViewRef}
        srcDoc={initialHtml}
        style={{
          width: '100%',
          height: '100%',
          border: 'none',
          backgroundColor: '#000',
        }}
        sandbox="allow-scripts allow-same-origin allow-popups"
        allow="autoplay; fullscreen; picture-in-picture"
        allowFullScreen
        title="Video Player"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.bgPrimary,
  },
  desktopWatchShell: {
    flex: 1,
    backgroundColor: COLORS.bgPrimary,
  },
  desktopTopBar: {
    height: 56,
    maxWidth: 1480,
    width: '100%',
    alignSelf: 'center',
    paddingHorizontal: 24,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 16,
  },
  desktopBackBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 10,
    backgroundColor: 'rgba(255,255,255,0.06)',
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  desktopBackText: {
    color: COLORS.textPrimary,
    fontSize: 13,
    fontWeight: '600',
  },
  desktopTopTitle: {
    flex: 1,
    color: COLORS.textSecondary,
    fontSize: 14,
    fontWeight: '600',
    textAlign: 'center',
  },
  desktopSettingsBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 10,
    backgroundColor: 'rgba(255,255,255,0.06)',
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  desktopSettingsBtnText: {
    color: COLORS.textPrimary,
    fontSize: 13,
    fontWeight: '600',
  },
  desktopColumns: {
    flex: 1,
    flexDirection: 'row',
    maxWidth: 1480,
    width: '100%',
    alignSelf: 'center',
    paddingHorizontal: 24,
    paddingBottom: 20,
    gap: 24,
  },
  desktopLeftCol: {
    flex: 1,
    minWidth: 0,
  },
  desktopLeftContent: {
    paddingBottom: 32,
  },
  desktopPlayerCard: {
    width: '100%',
    backgroundColor: '#000',
    borderRadius: 14,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: COLORS.border,
    position: 'relative',
  },
  desktopDetailsBelow: {
    paddingTop: 16,
  },
  desktopSynopsisBox: {
    marginTop: 16,
    padding: 16,
    borderRadius: 12,
    backgroundColor: 'rgba(255,255,255,0.03)',
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  desktopSynopsisText: {
    color: COLORS.textSecondary,
    fontSize: 13.5,
    lineHeight: 21,
  },
  desktopRightSidebar: {
    width: 380,
    backgroundColor: COLORS.bgCard,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
    overflow: 'hidden',
  },
  desktopRightSidebarContent: {
    padding: 14,
    paddingBottom: 24,
  },
  desktopSettingsModalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.68)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  desktopSettingsModalCard: {
    width: '100%',
    maxWidth: 420,
    maxHeight: '80%',
    backgroundColor: '#141418',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.12)',
    padding: 18,
  },
  playerWrapper: {
    flex: 1,
    backgroundColor: COLORS.bgPrimary,
  },
  videoPlayerBox: {
    width: '100%',
    height: SCREEN_WIDTH * 9 / 16,
    backgroundColor: '#000',
    position: 'relative',
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: COLORS.border,
    overflow: 'hidden',
  },
  videoPlayerBoxFullscreen: {
    width: '100%',
    height: '100%',
    borderBottomWidth: 0,
    borderRadius: 0,
  },
  videoPlayer: {
    width: '100%',
    height: '100%',
  },
  videoBackButton: {
    position: 'absolute',
    top: 12,
    left: 12,
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(10, 10, 12, 0.62)',
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 10,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.14)',
  },
  detailsScrollView: {
    flex: 1,
    backgroundColor: COLORS.bgPrimary,
  },
  detailsContent: {
    paddingHorizontal: SPACING.lg,
    paddingTop: 14,
    paddingBottom: 32,
  },
  headerInfoContainer: {
    marginBottom: 14,
  },
  animeTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginBottom: 4,
  },
  detailsSubTitle: {
    flex: 1,
    color: COLORS.textSecondary,
    fontSize: 12.5,
    fontWeight: FONT_WEIGHTS.semibold,
    letterSpacing: -0.1,
  },
  detailsTitle: {
    color: COLORS.textPrimary,
    fontSize: 18,
    fontWeight: FONT_WEIGHTS.bold,
    lineHeight: 23,
    letterSpacing: -0.3,
    marginBottom: 6,
  },
  metaLineRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  metaScoreText: {
    color: COLORS.textPrimary,
    fontSize: 12,
    fontWeight: FONT_WEIGHTS.bold,
  },
  metaDot: {
    color: COLORS.textMuted,
    fontSize: 12,
  },
  metaLineText: {
    color: COLORS.textMuted,
    fontSize: 12,
    fontWeight: FONT_WEIGHTS.medium,
  },
  metaBadgeFansub: {
    backgroundColor: COLORS.accentGlowSubtle,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: COLORS.borderAccent,
  },
  metaBadgeFansubText: {
    color: COLORS.accentLight,
    fontSize: 10.5,
    fontWeight: FONT_WEIGHTS.bold,
  },
  navigationWrapper: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 16,
  },
  navButtonPrev: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    height: 40,
    borderRadius: BORDER_RADIUS.pill,
    backgroundColor: COLORS.bgSecondary,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  navButtonDisabled: {
    opacity: 0.4,
  },
  navButtonPrevText: {
    color: COLORS.textPrimary,
    fontSize: 13,
    fontWeight: FONT_WEIGHTS.semibold,
  },
  navButtonTextDisabled: {
    color: COLORS.textMuted,
  },
  navButtonNext: {
    flex: 1.4,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    height: 40,
    borderRadius: BORDER_RADIUS.pill,
    backgroundColor: COLORS.textPrimary,
  },
  navButtonNextDisabled: {
    opacity: 0.5,
  },
  navButtonNextText: {
    color: COLORS.bgPrimary,
    fontSize: 13.5,
    fontWeight: FONT_WEIGHTS.bold,
  },
  // ── Season Dropdown & Bottom Sheet ──────────────
  seasonDropdownBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.bgSecondary,
    borderRadius: BORDER_RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 12,
    paddingVertical: 11,
    marginBottom: 18,
    gap: 10,
  },
  seasonDropdownTag: {
    backgroundColor: COLORS.textPrimary,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  seasonDropdownTagText: {
    color: COLORS.bgPrimary,
    fontSize: 11,
    fontWeight: FONT_WEIGHTS.bold,
  },
  seasonDropdownTitle: {
    flex: 1,
    color: COLORS.textPrimary,
    fontSize: 13.5,
    fontWeight: FONT_WEIGHTS.semibold,
  },
  seasonDropdownRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  seasonDropdownCount: {
    color: COLORS.textMuted,
    fontSize: 12,
    fontWeight: FONT_WEIGHTS.semibold,
  },
  seasonModalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.72)',
    justifyContent: 'flex-end',
  },
  seasonSheet: {
    backgroundColor: COLORS.bgSecondary,
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    borderTopWidth: 1,
    borderColor: COLORS.border,
    paddingTop: 10,
    paddingBottom: 28,
    maxHeight: '72%',
  },
  sheetHandle: {
    width: 36,
    height: 4,
    borderRadius: 2,
    backgroundColor: 'rgba(255, 255, 255, 0.22)',
    alignSelf: 'center',
    marginBottom: 14,
  },
  seasonSheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: SPACING.xl,
    marginBottom: 12,
  },
  seasonSheetTitle: {
    color: COLORS.textPrimary,
    fontSize: 17,
    fontWeight: FONT_WEIGHTS.bold,
    letterSpacing: -0.3,
  },
  seasonSheetCloseBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  seasonSheetList: {
    paddingHorizontal: SPACING.lg,
    paddingBottom: 12,
    gap: 8,
  },
  seasonSheetRow: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 9,
    borderRadius: BORDER_RADIUS.md,
    backgroundColor: 'rgba(255, 255, 255, 0.02)',
    borderWidth: 1,
    borderColor: 'transparent',
    gap: 12,
  },
  seasonSheetRowActive: {
    backgroundColor: 'rgba(255, 255, 255, 0.07)',
    borderColor: 'rgba(255, 255, 255, 0.16)',
  },
  seasonSheetThumb: {
    width: 42,
    height: 58,
    borderRadius: 7,
    backgroundColor: COLORS.bgCard,
  },
  seasonSheetThumbPlaceholder: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.bgElevated,
  },
  seasonSheetThumbNum: {
    color: COLORS.textSecondary,
    fontSize: 15,
    fontWeight: FONT_WEIGHTS.bold,
  },
  seasonSheetInfo: {
    flex: 1,
  },
  seasonSheetName: {
    color: COLORS.textSecondary,
    fontSize: 14,
    fontWeight: FONT_WEIGHTS.semibold,
    lineHeight: 19,
  },
  seasonSheetNameActive: {
    color: COLORS.textPrimary,
    fontWeight: FONT_WEIGHTS.bold,
  },
  seasonSheetMeta: {
    color: COLORS.textMuted,
    fontSize: 12,
    marginTop: 3,
  },
  // ── Settings Bottom Sheet ───────────────────────
  sheetContainer: {
    ...StyleSheet.absoluteFillObject,
    zIndex: 9999,
    justifyContent: 'flex-end',
  },
  sheetBackdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0, 0, 0, 0.72)',
  },
  bottomSheet: {
    backgroundColor: COLORS.bgSecondary,
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    paddingHorizontal: SPACING.xl,
    paddingTop: 10,
    paddingBottom: 34,
    borderTopWidth: 1,
    borderColor: COLORS.border,
    maxHeight: '80%',
  },
  bottomSheetLandscape: {
    maxHeight: '90%',
    paddingBottom: 16,
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: SPACING.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: COLORS.divider,
    paddingBottom: SPACING.sm,
  },
  sheetSubHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: SPACING.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: COLORS.divider,
    paddingBottom: SPACING.sm,
  },
  sheetHeaderText: {
    color: COLORS.textPrimary,
    fontSize: 16,
    fontWeight: FONT_WEIGHTS.bold,
    letterSpacing: -0.2,
  },
  sheetItem: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 13,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: COLORS.divider,
  },
  sheetItemText: {
    color: COLORS.textPrimary,
    fontSize: 14,
    fontWeight: FONT_WEIGHTS.medium,
  },
  sheetItemValue: {
    color: COLORS.textSecondary,
    fontSize: 13,
  },
  sheetOption: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 12,
    paddingHorizontal: 10,
    borderRadius: 10,
    marginBottom: 4,
  },
  sheetOptionActive: {
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
  },
  sheetOptionText: {
    color: COLORS.textPrimary,
    fontSize: 14,
    fontWeight: FONT_WEIGHTS.medium,
  },
  // ── Flat Vertical Episodes List ─────────────────
  episodesSection: {
    marginTop: 2,
  },
  episodesHeaderRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  sectionTitle: {
    color: COLORS.textPrimary,
    fontSize: 16,
    fontWeight: FONT_WEIGHTS.bold,
    letterSpacing: -0.2,
  },
  episodesCountText: {
    color: COLORS.textMuted,
    fontSize: 12.5,
    fontWeight: FONT_WEIGHTS.semibold,
  },
  episodeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 9,
    paddingHorizontal: 6,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: COLORS.divider,
    borderRadius: 10,
    gap: 12,
  },
  episodeRowActive: {
    backgroundColor: 'rgba(244, 63, 94, 0.09)',
    borderBottomColor: 'transparent',
    marginVertical: 2,
  },
  episodeThumbWrap: {
    width: 108,
    height: 62,
    borderRadius: 8,
    overflow: 'hidden',
    backgroundColor: COLORS.bgCard,
    position: 'relative',
  },
  episodeThumbImg: {
    width: '100%',
    height: '100%',
  },
  episodeThumbPlaceholder: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.bgElevated,
  },
  episodeThumbFallbackNum: {
    color: COLORS.textSecondary,
    fontSize: 15,
    fontWeight: FONT_WEIGHTS.bold,
  },
  episodeNumPill: {
    position: 'absolute',
    bottom: 4,
    left: 5,
    backgroundColor: 'rgba(10, 10, 12, 0.78)',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  episodeNumPillActive: {
    backgroundColor: COLORS.accent,
  },
  episodeNumPillText: {
    color: COLORS.textPrimary,
    fontSize: 10,
    fontWeight: FONT_WEIGHTS.bold,
  },
  episodeNumPillTextActive: {
    color: '#FFF',
  },
  episodeRowInfo: {
    flex: 1,
  },
  episodeRowTitle: {
    color: COLORS.textPrimary,
    fontSize: 13.5,
    fontWeight: FONT_WEIGHTS.semibold,
    lineHeight: 18,
  },
  episodeRowTitleActive: {
    color: COLORS.textPrimary,
    fontWeight: FONT_WEIGHTS.bold,
  },
  episodeRowSub: {
    color: COLORS.textMuted,
    fontSize: 11.5,
    marginTop: 3,
  },
  episodeRowSubActive: {
    color: COLORS.accentLight,
    fontWeight: FONT_WEIGHTS.semibold,
  },
  inlineLoadingOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0, 0, 0, 0.85)',
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 100,
  },
  inlineLoadingState: {
    color: '#FFF',
    fontSize: FONT_SIZES.body,
    fontWeight: FONT_WEIGHTS.medium,
    marginBottom: 6,
  },
  inlineLoadingPercent: {
    color: COLORS.accent,
    fontSize: FONT_SIZES.subtitle,
    fontWeight: FONT_WEIGHTS.bold,
    marginBottom: 12,
  },
  inlineProgressBarContainer: {
    width: '60%',
    height: 4,
    backgroundColor: 'rgba(255, 255, 255, 0.15)',
    borderRadius: 2,
    overflow: 'hidden',
    marginBottom: 16,
  },
  inlineProgressBar: {
    height: '100%',
    backgroundColor: COLORS.accent,
    borderRadius: 2,
  },
  inlineCancelButton: {
    paddingHorizontal: 20,
    paddingVertical: 8,
    borderRadius: BORDER_RADIUS.md,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.2)',
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
  },
  inlineCancelText: {
    color: '#FFF',
    fontSize: FONT_SIZES.small,
    fontWeight: FONT_WEIGHTS.medium,
  },
});
