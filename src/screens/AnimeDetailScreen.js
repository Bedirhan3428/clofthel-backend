/**
 * Clofthel — AnimeDetailScreen (Dual-Core Architecture)
 * 
 * Orchestrator Layer: seasons and related movies are loaded from the backend (queried from orchestrator_state in DB).
 * MongoDB Layer: episodes, imagery, and details are fetched from the database for the active season's mongo_db_id.
 */
import { Image } from 'expo-image';
import React, { useState, useEffect, useCallback, useContext, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  Dimensions,
  useWindowDimensions,
  FlatList,
  Animated,
  Modal,
  TextInput,
  Platform,
  Share,
  StatusBar,
} from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import Ionicons from '@expo/vector-icons/Ionicons';
import {
  COLORS,
  SPACING,
  FONT_SIZES,
  FONT_WEIGHTS,
  BORDER_RADIUS,
} from '../constants/theme';
import AnimeTitleLogo from '../components/AnimeTitleLogo';
import { addToHistory, toggleFavorite, getProfileData, toggleAnimeInList, syncAnimeCacheApi, fetchAnimeCacheFromDb } from '../services/api';
import { 
  searchTranimeizleMatch, 
  fetchEpisodesForAnime, 
  parseEpisodesHtml,
  searchAndExtractEpisodes,
  getFirstAnimeLinkFromSearch,
  fetchHtml, 
  parseSearchResultsHtml, 
  isBotBlocked, 
  matchCandidateForSeason,
  getCleanSearchQuery,
  detectSeasonNumber,
  detectPartNumber,
  detectCandidateSeason,
  extractSeasonsFromCandidates,
  completeMissingEpisodes,
  fetchNextEpisodesBatch,
  normalizeTurkish,
  isSpecial,
  isMovie,
  hasExplicitSeasonNumber,
  getFranchiseBaseTitle,
  getDistinctSeasonTokens,
  BASE_URL 
} from '../services/lightweightResolver';
import { 
  fetchAnimeDetails as fetchAniListDetails, 
  fetchFullSeasonChain,
  isAnimeUpcoming,
  formatReleaseDateTr,
  fetchAniListEpisodeMetadata,
  getReleasedEpisodeCount,
  formatAniListMedia
} from '../services/anilistService';
import { scraperInjectedJs } from '../modules/ScraperScript';
import { challengeHeartbeatJs } from '../modules/ChallengeHeartbeat';
import { shouldBlockNetworkRequest } from '../modules/ResourceFilter';
import { useAlert } from '../context/AlertContext';
import { AuthContext } from '../context/AuthContext';

let WebView = null;
if (Platform.OS !== 'web') {
  try {
    WebView = require('react-native-webview').WebView;
  } catch (e) {
    console.warn('[AnimeDetailScreen] react-native-webview not available:', e.message);
  }
}

const { width: SCREEN_WIDTH } = Dimensions.get('window');
const HERO_HEIGHT = 460;
const STICKY_HEADER_HEIGHT = 56;
const LOGO_BOX_HEIGHT = 132;
const INITIAL_LOGO_TOP = HERO_HEIGHT - 178;

const toPureAniListId = (val) => {
  if (typeof val === 'number' && Number.isFinite(val) && val > 0) return val;
  if (typeof val === 'string' && /^\d+$/.test(val.trim())) return Number(val.trim());
  return null;
};

export default function AnimeDetailScreen({ route, navigation }) {
  const { width: winWidth } = useWindowDimensions();
  const isDesktopWeb = Platform.OS === 'web' && winWidth >= 960;
  const insets = useSafeAreaInsets();
  const { showAlert } = useAlert();
  const { user } = useContext(AuthContext);

  // Params passed from navigation
  const passedAnime = route.params?.anime;
  const passedEntry = route.params?.orchestratorEntry;

  const initialId = passedAnime?._id || passedAnime?.id || passedAnime?.anilist_id || passedEntry?.seasons?.[0]?.mongo_db_id || route.params?.id || route.params?.anilist_id;
  const initialTitle = passedAnime?.title || passedAnime?.anime_title || passedAnime?.title_romaji || passedAnime?.title_english || passedAnime?.orijinal_ad || passedEntry?.main_title_en || route.params?.title || '';
  const clickedSeasonNum = detectSeasonNumber(initialTitle, 0);
  const clickedPartNum = detectPartNumber(initialTitle, 1);
  const clickedIsFinal = Boolean(/(?:final\s*(?:season|sezon)|the\s*final|son\s*sezon|\(final\))/i.test(initialTitle));

  if (!initialId) {
    return (
      <SafeAreaView style={styles.screen}>
        <View style={styles.centerContainer}>
          <Text style={styles.errorText}>Anime verisi bulunamadı.</Text>
        </View>
      </SafeAreaView>
    );
  }

  // ── States ───────────────────────────────────────────────────
  const [activeMongoId, setActiveMongoId] = useState(initialId);
  const [anime, setAnime] = useState(passedAnime || null);
  const [loading, setLoading] = useState(true);
  const [loadingEpisodes, setLoadingEpisodes] = useState(true);
  const [episodes, setEpisodes] = useState([]);
  
  // Pre-populate from passed entry (KESİNLİKLE SPECIAL / OVA SEZON OLARAK EKLENMEZ)
  const [seasons, setSeasons] = useState(passedEntry?.seasons?.filter(s => {
    if (!s) return false;
    const t = normalizeTurkish(s.season_title || s.title || '').toLowerCase();
    const hasExplicitSeason = /\b(\d+)\s*\.?\s*(?:st|nd|rd|th)?\s*(?:sezon|season)\b/i.test(t) || s.season_number > 0;
    const isExplicitSpecialOrOva = /\b(?:ozel\s*bolum|special\s*episode|ova|oad|ona|recap|ozet)\b/i.test(t);
    if (isExplicitSpecialOrOva) return false;
    if (hasExplicitSeason) return true;
    return !/(?:ozel|ozet|\b(?:ova|oad|ona|sp|special|specials|recap)\b)/i.test(t);
  }).map(s => ({
    _id: s.mongo_db_id,
    season_number: s.season_number,
    label: s.season_title,
    category: 'seasons',
    cover_image: passedEntry?.cover_image || null,
    banner_image: passedEntry?.banner_image || null
  })) || []);

  const [relatedMoviesOvas, setRelatedMoviesOvas] = useState(passedEntry?.related_movies_or_ovas?.filter(m => {
    if (!m) return false;
    const fmt = (m.format || '').toUpperCase();
    if (['SPECIAL', 'OVA', 'ONA', 'MUSIC'].includes(fmt)) return false;
    const t = m.title || '';
    if (/(?:özel|ozel|özet|\b(?:ova|oad|ona|sp|special|specials|recap)\b)/i.test(t)) return false;
    return fmt === 'MOVIE' || /(?:film|movie)/i.test(t);
  }).map(m => ({
    _id: m.mongo_db_id,
    title: m.title,
    format: m.format,
    category: 'movies'
  })) || []);

  const [showFullDescription, setShowFullDescription] = useState(false);

  // User-related state
  const [isFavorite, setIsFavorite] = useState(false);
  const [customLists, setCustomLists] = useState([]);
  const [isListModalVisible, setIsListModalVisible] = useState(false);
  const [isSeasonModalVisible, setIsSeasonModalVisible] = useState(false);

  // Animation and Season Cache
  const useRefValue = useRef(new Animated.Value(0));
  const fadeAnim = useRefValue.current;
  const scrollY = useRef(new Animated.Value(0)).current;
  const seasonCacheRef = useRef({});
  const episodeMetadataRef = useRef({});
  const allCandidatesRef = useRef([]);
  const isAlertOpenRef = useRef(false);
  const webViewRef = useRef(null);
  const hasAppliedInitialSeasonRef = useRef(false);
  const hasRetriedSeasonSearchRef = useRef({});

  // ── Tranimeizle Canlı İstek & Arama Konsolu Durumları ────────
  const [logs, setLogs] = useState([]);
  const [searchStatus, setSearchStatus] = useState('idle'); // 'idle' | 'searching' | 'blocked' | 'success' | 'empty' | 'error'
  const [searchCandidates, setSearchCandidates] = useState([]);
  const [searchQueryInput, setSearchQueryInput] = useState('');
  const [isLogExpanded, setIsLogExpanded] = useState(true);
  const [selectedCandidateUrl, setSelectedCandidateUrl] = useState(null);
  const [isChallengeModalVisible, setIsChallengeModalVisible] = useState(false);
  const [challengeUrl, setChallengeUrl] = useState('');
  const [isJsonModalVisible, setIsJsonModalVisible] = useState(false);
  const [isJsonCopied, setIsJsonCopied] = useState(false);

  // ── 50'şerli Kademeli Bölüm Yükleme (Lazy Pagination) ───────
  const [loadingMoreEpisodes, setLoadingMoreEpisodes] = useState(false);
  const [hasMoreEpisodes, setHasMoreEpisodes] = useState(false);
  const [totalEpisodesCount, setTotalEpisodesCount] = useState(0);
  const episodePaginationRef = useRef({
    overviewUrl: '',
    paginationLinks: [],
    targetTotal: 0,
    currentLimit: 50,
    rawPool: []
  });
  const isFetchingMoreRef = useRef(false);

  const handleCopyJson = async () => {
    try {
      const jsonStr = JSON.stringify(episodes, null, 2);
      if (Clipboard && Clipboard.setStringAsync) {
        await Clipboard.setStringAsync(jsonStr);
      }
      setIsJsonCopied(true);
      addLog('📋 Bölümler JSON panoya kopyalandı!', 'success');
      setTimeout(() => setIsJsonCopied(false), 2500);
    } catch (err) {
      console.warn('Copy failed:', err);
    }
  };

  const handleShareJson = async () => {
    try {
      const jsonStr = JSON.stringify(episodes, null, 2);
      await Share.share({
        title: `${anime?.title || 'Anime'} Bölümler JSON (${episodes.length})`,
        message: jsonStr,
      });
    } catch (err) {
      console.warn('Share failed:', err);
    }
  };

  // Merkezi bölüm formatlama ve filtreleme fonksiyonu
  const formatAndFilterEpisodes = useCallback((rawEps, mongoId, targetTotal = 0, defaultTitle = '', defaultThumb = '', targetFormat = 'TV') => {
    if (!rawEps || !Array.isArray(rawEps)) return [];
    
    const episodesByNumber = new Map();
    const isMovieTarget = targetFormat === 'MOVIE' || parseInt(targetTotal, 10) === 1;

    // Aktif sezon veya anime objesi
    const currentId = mongoId || activeMongoId;
    const activeSeasonObj = (seasons && seasons.find(s => s && String(s._id) === String(currentId))) || (seasons && seasons[0]) || null;
    const activeAnimeObj = anime || passedAnime;

    // Devam eden sezon kontrolü (RELEASING veya henüz yayınlanmamış bölümü olan sezonlar)
    const rawStatus = (activeSeasonObj?.status || activeAnimeObj?.status || '').toUpperCase();
    const isSeasonReleasing = rawStatus === 'RELEASING' || rawStatus === 'DEVAM EDIYOR' || rawStatus === 'DEVAM EDİYOR';
    const nextAiring = activeSeasonObj?.nextAiringEpisode || activeAnimeObj?.nextAiringEpisode;
    const nextAiringNum = (nextAiring && typeof nextAiring.episode === 'number') ? nextAiring.episode : null;

    for (const ep of rawEps) {
      if (!ep) continue;

      let num = parseInt(ep.number || ep.episode_number, 10);

      const epUrl = (ep.url || '').trim();
      const rawTitle = (ep.title || ep.episode_title || '').trim();

      // KESİNLİKLE SPECIAL / OVA / RECAP / ÖZEL BÖLÜM İSTEMİYORUZ!
      const normEp = normalizeTurkish(`${epUrl} ${rawTitle}`).toLowerCase();
      const isExplicitSpecialEp = /\bozel\s*bolum\b/i.test(normEp) ||
                                  /\bspecial\s*episode\b/i.test(normEp) ||
                                  /\b(?:ova|oad|ona)\b/i.test(normEp) ||
                                  /[-_](?:ova|oad|ona|recap|offline|chibi|omake)[-_]/i.test(normEp) ||
                                  normEp.includes('offline') ||
                                  normEp.includes('omake') ||
                                  normEp.includes('recap') ||
                                  normEp.includes('ozet');
      const isSpecialContextOnly = /\bozel\s*(?:sinav|ders|guc|kuvvet|harekat|tim|operasyon)\b/i.test(normEp) ||
                                   /\bspecial\s*(?:exam|ops|operations|forces|force|power|powers|lesson|class|assignment)\b/i.test(normEp);

      if (isExplicitSpecialEp || (!isSpecialContextOnly && (normEp.includes('ozel') || normEp.includes('special') || /\bsp\b/i.test(normEp)) && isNaN(num))) {
        continue;
      }

      const isMovieUrl = epUrl.includes('film') || epUrl.includes('movie') || isMovieTarget;

      if (isNaN(num) || num <= 0) {
        if (isMovieUrl) {
          num = 1;
        } else {
          continue;
        }
      }

      const lower = rawTitle.toLowerCase();

      // SADECE NOKTA (.), BOŞLUK, VEYA GEÇERSİZ / BUTON METİNLERİNİ KESİNLİKLE FİLTRELE
      if (
        !rawTitle ||
        rawTitle === '.' ||
        /^[.\s,;:!?•·…\-_]+$/.test(rawTitle) ||
        lower === 'hemen izle' ||
        lower === 'ilk bölüm' ||
        lower === 'ilk bolum' ||
        lower === 'fragman' ||
        lower === 'tanıtım' ||
        lower === 'tanitim'
      ) {
        // Eğer başlık geçersizse ve zaten bu bölüm numarasına sahip zengin bir bölüm varsa bunu çöpe at
        if (episodesByNumber.has(num)) {
          continue;
        }
      }

      // Geçersiz linkleri filtrele (boş, #, / veya javascript:)
      if (!epUrl || epUrl === '#' || epUrl === '/' || epUrl.endsWith('/anime/') || epUrl.indexOf('javascript:') === 0) {
        continue;
      }

        const isCleanThumb = ep.thumbnail && !ep.thumbnail.includes('data:image') && !ep.thumbnail.includes('base64') && !ep.thumbnail.includes('loader.gif');
        const siteThumb = isCleanThumb ? (ep.thumbnail.startsWith('http') ? ep.thumbnail : `${BASE_URL}${ep.thumbnail.startsWith('/') ? '' : '/'}${ep.thumbnail}`) : null;

        // AniList / Kitsu Bölüm İsmi ve Kapak Fotoğrafı Zenginleştirme (Sezona özel, sezonlar arası karışma engellendi)
        const metaMap = episodeMetadataRef.current[currentId] || {};
        const epMeta = metaMap[num];

        let epTitle;
        if (epMeta && epMeta.title) {
          epTitle = isMovieTarget ? epMeta.title : `${num}. Bölüm - ${epMeta.title}`;
        } else if (isMovieTarget) {
          epTitle = defaultTitle || 'Film';
        } else {
          epTitle = `${num}. Bölüm`;
        }

        const finalThumb = epMeta?.thumbnail || siteThumb || defaultThumb || null;

        let releaseDate = ep.release_date || null;
        if (!releaseDate && rawTitle && rawTitle.includes('\n')) {
          const parts = rawTitle.split('\n').map(p => p.trim()).filter(Boolean);
          if (parts.length > 1 && /\d{1,2}\s+[a-zçğıöşü]+\s+\d{4}/i.test(parts[1])) {
            releaseDate = parts[1];
          }
        }

        const formatted = {
          _id: `${mongoId || 'ep'}_${num}`,
          episode_number: num,
          episode_title: epTitle,
          url: epUrl.startsWith('http') ? epUrl : `${BASE_URL}${epUrl.startsWith('/') ? '' : '/'}${epUrl}`,
          stream_url: ep.stream_url || ep.m3u8_url || null,
          m3u8_url: ep.m3u8_url || ep.stream_url || null,
          fansub: ep.fansub || null,
          provider: ep.provider || null,
          thumbnail: finalThumb,
          release_date: releaseDate
        };

      // Tekilleştirme: Aynı bölüm numarasından birden fazla geldiyse (örn: hero buton vs liste öğesi)
      if (episodesByNumber.has(num)) {
        const existing = episodesByNumber.get(num);
        const newHasThumb = Boolean(formatted.thumbnail);
        const oldHasThumb = Boolean(existing.thumbnail);
        const newTitleLen = (formatted.episode_title || '').length;
        const oldTitleLen = (existing.episode_title || '').length;

        if ((!oldHasThumb && newHasThumb) || (newTitleLen > oldTitleLen)) {
          episodesByNumber.set(num, formatted);
        }
      } else {
        episodesByNumber.set(num, formatted);
      }
    }

    let result = Array.from(episodesByNumber.values()).sort((a, b) => a.episode_number - b.episode_number);

    // Tek bölümlük film kurtarıcı: Liste boşsa fakat 1 adet rawEp veya URL geldiyse
    if (result.length === 0 && isMovieTarget && rawEps.length > 0 && rawEps[0].url) {
      result = [{
        _id: `${mongoId || 'ep'}_1`,
        episode_number: 1,
        episode_title: defaultTitle || 'Film',
        url: rawEps[0].url.startsWith('http') ? rawEps[0].url : `${BASE_URL}${rawEps[0].url.startsWith('/') ? '' : '/'}${rawEps[0].url}`,
        thumbnail: rawEps[0].thumbnail || defaultThumb || null,
        release_date: null
      }];
    }

    // KULLANICI KESİN KURALI: Olmayan / henüz çıkmamış bölümleri asla sahte olarak listeleme!
    // Sadece sitede gerçekten mevcut ve taranmış olan bölümleri listele.
    return result;
  }, [seasons, anime, passedAnime, activeMongoId]);

  const addLog = useCallback((message, type = 'info') => {
    console.log(`[DetailLog:${type}] ${message}`);
    const now = new Date();
    const time = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}:${String(now.getSeconds()).padStart(2, '0')}`;
    const newEntry = { id: `${Date.now()}_${Math.random()}`, time, message, type };
    setLogs(prev => [newEntry, ...prev.slice(0, 79)]);
  }, []);

  // ── Aktif Hedef ve Kalp Atışı JS Scripti (Tüm WebView yaşam döngüsünde kullanılır) ──
  const currentSeasonForJs = (seasons && seasons.find(s => s && (String(s._id) === String(activeMongoId) || String(s.anilist_id) === String(activeMongoId)))) ||
                             (relatedMoviesOvas && relatedMoviesOvas.find(m => m && (String(m._id) === String(activeMongoId) || String(m.anilist_id) === String(activeMongoId)))) ||
                             (seasons && seasons[0]) || null;
  const currentAnimeDataForJs = anime || passedAnime;
  const targetFormatForJs = currentAnimeDataForJs?.format || 'TV';
  const rawTitleForSeasonDetection = currentSeasonForJs?.title || currentSeasonForJs?.label || currentAnimeDataForJs?.title_romaji || currentAnimeDataForJs?.title || initialTitle || '';
  const seasonNumForJs = currentSeasonForJs?.season_number || detectSeasonNumber(rawTitleForSeasonDetection, 1);
  const partNumForJs = currentSeasonForJs?.part_number || detectPartNumber(rawTitleForSeasonDetection, 1);
  const isFinalForJs = Boolean(currentSeasonForJs?.is_final || /(?:final\s*(?:season|sezon)|the\s*final|son\s*sezon|\(final\))/i.test(rawTitleForSeasonDetection));
  const isNamedSeasonForJs = !hasExplicitSeasonNumber(currentSeasonForJs?.title || currentSeasonForJs?.label) && seasonNumForJs > 1;
  const targetTitleForJs = getCleanSearchQuery(currentSeasonForJs?.title || currentSeasonForJs?.label || currentAnimeDataForJs?.title_romaji || currentAnimeDataForJs?.title || initialTitle || '');
  const franchiseTitleForJs = getCleanSearchQuery(getFranchiseBaseTitle(currentAnimeDataForJs?.title_romaji || currentAnimeDataForJs?.title || initialTitle || ''));
  const franBaseTokensForJs = franchiseTitleForJs.toLowerCase().split(/[^a-z0-9]+/).filter(t => t.length >= 2);
  const targetDistinctTokensForJs = getDistinctSeasonTokens(currentSeasonForJs || currentAnimeDataForJs, franBaseTokensForJs);
  const totalEpsForJs = getReleasedEpisodeCount(currentSeasonForJs) || 
                        getReleasedEpisodeCount(currentAnimeDataForJs) || 0;
  const seasonTitleForJs = currentSeasonForJs?.title || currentSeasonForJs?.label || '';
  const titleRomajiForJs = currentSeasonForJs?.title_romaji || currentSeasonForJs?.node?.title_romaji || currentAnimeDataForJs?.title_romaji || currentAnimeDataForJs?.titleRomaji || '';
  const titleEnglishForJs = currentSeasonForJs?.title_english || currentSeasonForJs?.node?.title_english || currentAnimeDataForJs?.title_english || currentAnimeDataForJs?.titleEnglish || '';
  const synonymsForJs = [
    ...(currentSeasonForJs?.synonyms || []),
    ...(currentSeasonForJs?.node?.synonyms || []),
    ...(currentAnimeDataForJs?.synonyms || [])
  ];
  const isCurrentSeasonUpcoming = isAnimeUpcoming(currentSeasonForJs) || ((!seasons || seasons.length <= 1) && isAnimeUpcoming(currentAnimeDataForJs));
  const rawStatusForJs = (currentSeasonForJs?.status || currentAnimeDataForJs?.status || '').toUpperCase();
  const isReleasingForJs = Boolean(
    rawStatusForJs === 'RELEASING' || rawStatusForJs === 'DEVAM EDIYOR' || rawStatusForJs === 'DEVAM EDİYOR' ||
    (currentSeasonForJs?.nextAiringEpisode || currentAnimeDataForJs?.nextAiringEpisode)
  );
  const nextAiringEpForJs = currentSeasonForJs?.nextAiringEpisode?.episode || currentAnimeDataForJs?.nextAiringEpisode?.episode || null;
  const releaseDateStr = formatReleaseDateTr(currentSeasonForJs || currentAnimeDataForJs);
  const anilistIdForJs = currentSeasonForJs?.anilist_id || currentSeasonForJs?.node?.id || currentAnimeDataForJs?.anilist_id || currentAnimeDataForJs?.id || 0;
  const malIdForJs = currentSeasonForJs?.idMal || currentSeasonForJs?.mal_id || currentSeasonForJs?.node?.idMal || currentAnimeDataForJs?.idMal || currentAnimeDataForJs?.mal_id || 0;
  const yearForJs = currentSeasonForJs?.startDate?.year || currentSeasonForJs?.seasonYear || currentAnimeDataForJs?.startDate?.year || currentAnimeDataForJs?.startYear || currentAnimeDataForJs?.seasonYear || 0;
  const activeHeartbeatJs = `window.__TARGET_ANILIST_ID = ${parseInt(anilistIdForJs, 10) || 0}; window.__TARGET_MAL_ID = ${parseInt(malIdForJs, 10) || 0}; window.__TARGET_YEAR = ${parseInt(yearForJs, 10) || 0}; window.__TARGET_TITLE = ${JSON.stringify(targetTitleForJs)}; window.__TARGET_FRANCHISE = ${JSON.stringify(franchiseTitleForJs)}; window.__IS_NAMED_SEASON = ${isNamedSeasonForJs}; window.__TARGET_DISTINCT_TOKENS = ${JSON.stringify(targetDistinctTokensForJs)}; window.__TARGET_SEASON = ${seasonNumForJs}; window.__TARGET_PART = ${partNumForJs}; window.__TARGET_IS_FINAL = ${isFinalForJs}; window.__TARGET_SEASON_TITLE = ${JSON.stringify(seasonTitleForJs)}; window.__TARGET_TITLE_ROMAJI = ${JSON.stringify(titleRomajiForJs)}; window.__TARGET_TITLE_EN = ${JSON.stringify(titleEnglishForJs)}; window.__TARGET_SYNONYMS = ${JSON.stringify(synonymsForJs)}; window.__TARGET_TOTAL_EPISODES = ${totalEpsForJs}; window.__TARGET_FORMAT = ${JSON.stringify(targetFormatForJs)}; window.__IS_RELEASING = ${isReleasingForJs}; window.__NEXT_AIRING_EP = ${JSON.stringify(nextAiringEpForJs)}; ` + challengeHeartbeatJs;

  // ── Heartbeat Bot Solver & Touch Unblocker (Her 1 sn'de bir WebView'a enjekte edilir) ──
  useEffect(() => {
    if (!isChallengeModalVisible) return;

    addLog('⚡ [BOT ÇÖZÜCÜ] Canlı kalp atışı ve dokunmatik kalkan devrede...', 'info');

    // İlk anlık enjeksiyon
    if (webViewRef.current) {
      webViewRef.current.injectJavaScript(activeHeartbeatJs);
    }

    // Her 1 saniyede bir sayfayı tara ve çöz
    const timer = setInterval(() => {
      if (webViewRef.current) {
        webViewRef.current.injectJavaScript(activeHeartbeatJs);
      }
    }, 1000);

    return () => clearInterval(timer);
  }, [isChallengeModalVisible, addLog, activeHeartbeatJs]);

  // ── Canlı Bölüm JSON Loglayıcı ──────────────────────────────
  useEffect(() => {
    if (episodes && episodes.length > 0) {
      console.log('=== CURRENT_EPISODES_JSON START ===');
      console.log(JSON.stringify(episodes, null, 2));
      console.log('=== CURRENT_EPISODES_JSON END ===');
    }
  }, [episodes]);

  const loadEpisodesForUrl = useCallback(async (overviewUrl, candidateTitle = '') => {
    if (!overviewUrl) return [];
    setLoadingEpisodes(true);
    setSelectedCandidateUrl(overviewUrl);
    setChallengeUrl(overviewUrl);
    addLog(`📥 [BÖLÜMLER] Sayfa yükleniyor: ${overviewUrl}`, 'info');

    try {
      const startTime = Date.now();
      const { status, html, size, error, ok } = await fetchHtml(overviewUrl, 12000);
      const duration = Date.now() - startTime;

      if (error) {
        addLog(`❌ [HATA] Bölüm sayfası isteği başarısız (${duration}ms): ${error}`, 'error');
        setLoadingEpisodes(false);
        return [];
      }

      if (status >= 500 && status < 600) {
        addLog(`🛠️ [BAKIMDA] Kaynak sunucu yanıt vermiyor (HTTP ${status})`, 'warn');
        setSearchStatus('maintenance');
        setLoadingEpisodes(false);
        showAlert('Sunucu Bakımda', 'Video kaynağı şu an bakımda. Lütfen daha sonra tekrar deneyin.');
        return [];
      }

      if (status === 404) {
        addLog(`ℹ️ [404] Bu adres bulunamadı: ${overviewUrl}`, 'info');
        return [];
      }

      const titleMatch = html ? html.match(/<title>([^<]*)<\/title>/i) : null;
      const pageTitle = titleMatch ? titleMatch[1].trim() : 'Başlık yok';
      addLog(`📡 [HTTP] Durum: ${status} | Boyut: ${size} B | Süre: ${duration}ms | Başlık: "${pageTitle}"`, ok ? 'success' : 'warn');

      if (isBotBlocked(html, size) || status === 403) {
        addLog(`🛡️ [ENGEL] Bölüm sayfası Cloudflare/Bot doğrulamasına takıldı (HTTP ${status})`, 'warn');
      }

      const currentSeason = (seasons && seasons.find(s => s && String(s._id) === String(activeMongoId))) || (seasons && seasons[0]) || null;
      const currentAnimeData = anime || passedAnime;
      const targetFormat = currentAnimeData?.format || 'TV';
      const targetTotal = getReleasedEpisodeCount(currentSeason) || 
                          getReleasedEpisodeCount(currentAnimeData) || 0;
      const targetTitle = candidateTitle || currentSeason?.title || currentAnimeData?.title || initialTitle || '';
      const rawEps = await fetchEpisodesForAnime(overviewUrl, targetTotal, targetTitle, targetFormat, 50);
      const effectiveTotal = targetTotal || rawEps.totalCount || rawEps.length;
      let epsToFormat = rawEps;
      if (effectiveTotal > epsToFormat.length && epsToFormat.length > 0) {
        epsToFormat = completeMissingEpisodes(epsToFormat, effectiveTotal, targetTitle, currentAnimeData?.banner_image || currentAnimeData?.cover_image, 50);
      } else if (epsToFormat.length > 50) {
        epsToFormat = epsToFormat.slice(0, 50);
      }
      if (epsToFormat && epsToFormat.length > 0) {
        const formattedEps = formatAndFilterEpisodes(epsToFormat, activeMongoId, effectiveTotal, targetTitle, currentAnimeData?.banner_image || currentAnimeData?.cover_image, targetFormat);
        setEpisodes(formattedEps);
        setTotalEpisodesCount(effectiveTotal);
        setHasMoreEpisodes(effectiveTotal > formattedEps.length);
        episodePaginationRef.current = {
          overviewUrl,
          paginationLinks: rawEps.paginationLinks || [],
          targetTotal: effectiveTotal,
          animeTitle: targetTitle,
          targetFormat,
          defaultThumb: currentAnimeData?.banner_image || currentAnimeData?.cover_image,
          currentLimit: formattedEps.length,
          rawPool: rawEps
        };
        addLog(`🎉 [TAMAMLANDI] İlk ${formattedEps.length} adet bölüm listelendi!${effectiveTotal > formattedEps.length ? ` (Toplam: ${effectiveTotal})` : ''}`, 'success');

        seasonCacheRef.current[activeMongoId] = {
          ...(seasonCacheRef.current[activeMongoId] || {}),
          anime: currentAnimeData,
          episodes: formattedEps,
          selectedCandidateUrl: overviewUrl,
          totalCount: effectiveTotal,
          paginationLinks: rawEps.paginationLinks || []
        };
        return formattedEps;
      } else {
        if (isBotBlocked(html, size) || status === 403) {
          addLog(`🛡️ Doğrudan HTTP erişimi kısıtlandı (${status}).`, 'warn');
          setSearchStatus('maintenance');
          return [];
        } else {
          addLog(`⚠️ [UYARI] Bu sayfadan oynatılabilir bölüm ayrıştırılamadı.`, 'warn');
          return [];
        }
      }
    } catch (err) {
      addLog(`❌ [HATA] Bölüm yüklenirken hata: ${err.message}`, 'error');
      setEpisodes([]);
      return [];
    } finally {
      setLoadingEpisodes(false);
    }
  }, [activeMongoId, addLog, seasons, anime, passedAnime, initialTitle]);



  // ── Load user status ─────────────────────────────────────────
  useEffect(() => {
    if (user && activeMongoId) {
      getProfileData().then(data => {
        const activeStr = String(activeMongoId);
        const aniIdStr = anime?.anilist_id ? String(anime.anilist_id) : (passedAnime?.anilist_id ? String(passedAnime.anilist_id) : null);
        if (data?.favorites) {
          setIsFavorite(
            data.favorites.some(f => {
              const fid = String(f?._id || f || '');
              const fAni = f?.anilist_id ? String(f.anilist_id) : null;
              return fid === activeStr || (fAni && (fAni === activeStr || (aniIdStr && fAni === aniIdStr)));
            })
          );
        }
        if (data?.customLists) {
          setCustomLists(data.customLists);
        }
      });
    }
  }, [user, activeMongoId, anime?.anilist_id]);

  // ── Fetch Details & Episodes ─────────────────────────────────
  // ── Fetch Details from AniList & Immediately trigger Tranimeizle search ──
  useEffect(() => {
    let cancelled = false;

    // Aktif seçilen sezonun gerçek AniList ID'sini tespit et
    const matchedSeasonObj = 
      seasons?.find(s => s && (String(s._id) === String(activeMongoId) || String(s.anilist_id) === String(activeMongoId))) ||
      relatedMoviesOvas?.find(m => m && (String(m._id) === String(activeMongoId) || String(m.anilist_id) === String(activeMongoId))) ||
      null;

    const anilistId = toPureAniListId(matchedSeasonObj?.anilist_id)
      || toPureAniListId(matchedSeasonObj?.node?.id)
      || toPureAniListId(activeMongoId)
      || toPureAniListId(anime?.anilist_id)
      || toPureAniListId(passedAnime?.anilist_id)
      || toPureAniListId(initialId);

    const cached = seasonCacheRef.current[activeMongoId];
    if (cached) {
      if (cached.anime) setAnime(cached.anime);
      if (cached.episodes && cached.episodes.length > 0) {
        const effTotal = cached.totalCount || cached.anime?.episodes || cached.episodes.length;
        const cleaned = formatAndFilterEpisodes(cached.episodes, activeMongoId, effTotal, cached.anime?.title);
        setEpisodes(cleaned);
        setTotalEpisodesCount(effTotal);
        setHasMoreEpisodes(effTotal > cleaned.length);
        episodePaginationRef.current = {
          overviewUrl: cached.selectedCandidateUrl || '',
          paginationLinks: cached.paginationLinks || [],
          targetTotal: effTotal,
          currentLimit: cleaned.length,
          rawPool: cached.episodes
        };
        setLoadingEpisodes(false);
      }
      setLoading(false);
      fadeAnim.setValue(1);
    } else {
      setLoading(true);
      setLoadingEpisodes(true);
      fadeAnim.setValue(0);
    }

    async function loadAll() {
      try {
        let currentAnimeData = anime || passedAnime;
        let loadedSeasons = seasons;

        // 1. Aktif sezonun AniList detaylarını çek ve anime durumunu güncelle
        if (anilistId) {
          const needsAniListFetch = !currentAnimeData || 
                                    String(currentAnimeData._loadedAniListId) !== String(anilistId) || 
                                    !currentAnimeData.synopsis || 
                                    !currentAnimeData.genres || 
                                    currentAnimeData.genres.length === 0;

          if (needsAniListFetch) {
            const aniData = await fetchAniListDetails(anilistId);
            if (aniData && !cancelled) {
              currentAnimeData = {
                ...currentAnimeData,
                ...aniData,
                _id: activeMongoId,
                id: anilistId,
                anilist_id: anilistId,
                _loadedAniListId: anilistId,
                season_number: matchedSeasonObj?.season_number || currentAnimeData?.season_number || 1,
                part_number: matchedSeasonObj?.part_number || currentAnimeData?.part_number || 1,
                is_final: Boolean(matchedSeasonObj?.is_final || currentAnimeData?.is_final),
                title: matchedSeasonObj?.title || aniData.title || currentAnimeData?.title,
                title_romaji: matchedSeasonObj?.title_romaji || aniData.title_romaji || currentAnimeData?.title_romaji,
                title_english: matchedSeasonObj?.title_english || aniData.title_english || currentAnimeData?.title_english,
                cover_image: aniData.coverImage || matchedSeasonObj?.cover_image || currentAnimeData?.cover_image,
                banner_image: aniData.bannerImage || matchedSeasonObj?.banner_image || currentAnimeData?.banner_image,
                coverImage: aniData.coverImage || matchedSeasonObj?.cover_image || currentAnimeData?.coverImage,
                bannerImage: aniData.bannerImage || matchedSeasonObj?.banner_image || currentAnimeData?.bannerImage,
                format: aniData.format || matchedSeasonObj?.format || currentAnimeData?.format || 'TV',
                status: aniData.status || matchedSeasonObj?.status || currentAnimeData?.status,
                averageScore: aniData.averageScore || matchedSeasonObj?.averageScore || currentAnimeData?.averageScore,
                description: aniData.description || aniData.synopsis || matchedSeasonObj?.description || currentAnimeData?.description,
                synopsis: aniData.synopsis || aniData.description || matchedSeasonObj?.synopsis || currentAnimeData?.synopsis,
                genres: (aniData.genres && aniData.genres.length > 0) ? aniData.genres : (matchedSeasonObj?.genres || currentAnimeData?.genres || []),
                relations: (aniData.relations && aniData.relations.length > 0) ? aniData.relations : (currentAnimeData?.relations || [])
              };
              setAnime(currentAnimeData);
              if (seasonCacheRef.current[activeMongoId]) {
                seasonCacheRef.current[activeMongoId].anime = currentAnimeData;
              }
            }
          }

          // Build full chronological season chain (Sezon 1, 2, 3...)
          const isMovie = (currentAnimeData?.format || '').toUpperCase() === 'MOVIE' || (passedAnime?.format || '').toUpperCase() === 'MOVIE';
          if (!isMovie && currentAnimeData && (!loadedSeasons || loadedSeasons.length <= 1)) {
            const chain = await fetchFullSeasonChain(currentAnimeData);
            if (chain && chain.length > 0 && !cancelled) {
              loadedSeasons = chain;
              setSeasons(chain);
            }
          } else if (isMovie && !cancelled && (!loadedSeasons || loadedSeasons.length === 0)) {
            loadedSeasons = [];
            setSeasons([]);
          }

          // İlgili filmler boşsa ve ilişkilerde film varsa otomatik listele
          if ((!relatedMoviesOvas || relatedMoviesOvas.length === 0) && currentAnimeData?.relations) {
            const movieRels = currentAnimeData.relations
              .filter(r => r?.node && (r.node.format || '').toUpperCase() === 'MOVIE')
              .map(r => ({
                _id: String(r.node.id),
                anilist_id: r.node.id,
                title: r.node.title || r.node.title_romaji || r.node.title_english || 'Film',
                title_romaji: r.node.title_romaji,
                title_english: r.node.title_english,
                format: 'MOVIE',
                category: 'movies',
                cover_image: r.node.coverImage || r.node.poster,
                banner_image: r.node.bannerImage || r.node.banner,
                description: r.node.description || r.node.synopsis,
                node: r.node
              }));
            if (movieRels.length > 0 && !cancelled) {
              setRelatedMoviesOvas(movieRels);
            }
          }
        }

        if (!cancelled) setLoading(false);

        // 2. Arama yap -> ilk çıkan sonucun içindeki linke git -> ordan bölümleri çekip listele!
        const isMovie = (currentAnimeData?.format || '').toUpperCase() === 'MOVIE' || (passedAnime?.format || '').toUpperCase() === 'MOVIE';
        const activeSeasonList = (!isMovie && loadedSeasons && loadedSeasons.length > 0) ? loadedSeasons : (!isMovie ? seasons : []);
        let currentSeason = null;

        // 1. Tıklanan kartın spesifik bir sezon numarası, Final Sezon veya kısım (Part) varsa
        // İlk açılışta KESİNLİKLE o sezon ve kısma git!
        if (!isMovie && (clickedSeasonNum > 0 || clickedIsFinal) && !hasAppliedInitialSeasonRef.current && activeSeasonList && activeSeasonList.length > 0) {
          let matchBySeason = null;
          if (clickedSeasonNum > 0) {
            if (clickedPartNum > 1) {
              matchBySeason = activeSeasonList.find(s => s.season_number === clickedSeasonNum && (s.part_number || 1) === clickedPartNum);
            }
            if (!matchBySeason) {
              matchBySeason = activeSeasonList.find(s => s.season_number === clickedSeasonNum);
            }
          } else if (clickedIsFinal) {
            if (clickedPartNum > 1) {
              matchBySeason = activeSeasonList.find(s => (s.is_final || (s.label && /final/i.test(s.label))) && (s.part_number || 1) === clickedPartNum);
            }
            if (!matchBySeason) {
              matchBySeason = activeSeasonList.find(s => s.is_final || (s.label && /final/i.test(s.label)));
            }
          }
          if (matchBySeason) {
            currentSeason = matchBySeason;
            hasAppliedInitialSeasonRef.current = true;
            const matchAniId = currentSeason.anilist_id || currentSeason.node?.id || (typeof currentSeason._id === 'number' ? currentSeason._id : parseInt(currentSeason._id, 10)) || currentAnimeData?.anilist_id;
            const seasonMedia = currentSeason.node ? formatAniListMedia(currentSeason.node) : null;
            currentAnimeData = {
              ...currentAnimeData,
              ...(seasonMedia || {}),
              _id: currentSeason._id || activeMongoId,
              id: matchAniId || activeMongoId,
              anilist_id: matchAniId,
              title: currentSeason.title || currentSeason.label || currentAnimeData.title,
              title_romaji: currentSeason.title_romaji || currentSeason.title || currentAnimeData.title_romaji,
              title_english: currentSeason.title_english || currentSeason.title || currentAnimeData.title_english,
              cover_image: currentSeason.cover_image || seasonMedia?.coverImage || currentAnimeData.cover_image,
              banner_image: currentSeason.banner_image || seasonMedia?.bannerImage || currentAnimeData.banner_image,
              coverImage: currentSeason.cover_image || seasonMedia?.coverImage || currentAnimeData.coverImage,
              bannerImage: currentSeason.banner_image || seasonMedia?.bannerImage || currentAnimeData.bannerImage,
              format: currentSeason.format || seasonMedia?.format || currentAnimeData.format,
              status: currentSeason.status || seasonMedia?.status || currentAnimeData.status,
              episodes: currentSeason.episodes || seasonMedia?.episodes || currentAnimeData.episodes,
              season_number: currentSeason.season_number || clickedSeasonNum || 1,
              averageScore: currentSeason.averageScore || currentSeason.node?.averageScore || seasonMedia?.averageScore || currentAnimeData.averageScore,
              description: currentSeason.description || currentSeason.node?.description || seasonMedia?.description || currentAnimeData.description,
              synopsis: currentSeason.synopsis || currentSeason.node?.description || seasonMedia?.synopsis || currentAnimeData.synopsis,
              genres: (currentSeason.genres && currentSeason.genres.length > 0) ? currentSeason.genres : (seasonMedia?.genres || currentAnimeData.genres || []),
              startDate: currentSeason.startDate || seasonMedia?.startDate || currentAnimeData.startDate,
              nextAiringEpisode: currentSeason.nextAiringEpisode || seasonMedia?.nextAiringEpisode || currentAnimeData.nextAiringEpisode,
            };
            setAnime(currentAnimeData);
            if (currentSeason._id && String(currentSeason._id) !== String(activeMongoId)) {
              setActiveMongoId(currentSeason._id);
            }
          }
        }

        // 2. ID eşleşmesi (kullanıcı sekme değiştirdiğinde veya ID ile direkt eşleştiğinde)
        if (!isMovie && !currentSeason && activeMongoId && activeSeasonList && activeSeasonList.length > 0) {
          currentSeason = activeSeasonList.find(s => s && (String(s._id) === String(activeMongoId) || String(s.anilist_id) === String(activeMongoId)));
        }

        // 3. Bulunamadıysa başlık sezonuna, kısmına veya final durumuna göre ara
        if (!isMovie && !currentSeason && activeSeasonList && activeSeasonList.length > 0) {
          const rawSearchT = currentAnimeData?.title || currentAnimeData?.title_romaji || currentAnimeData?.title_english || initialTitle;
          const targetInitNum = detectSeasonNumber(rawSearchT, 0);
          const targetInitPart = detectPartNumber(rawSearchT, 1);
          const targetInitFinal = /(?:final\s*(?:season|sezon)|the\s*final|son\s*sezon|\(final\)|\bfinal\b)/i.test(rawSearchT);
          if (targetInitNum > 0) {
            if (targetInitPart > 1) {
              currentSeason = activeSeasonList.find(s => s.season_number === targetInitNum && (s.part_number || 1) === targetInitPart);
            }
            if (!currentSeason) {
              currentSeason = activeSeasonList.find(s => s.season_number === targetInitNum);
            }
          } else if (targetInitFinal) {
            currentSeason = activeSeasonList.find(s => s.is_final || (s.label && /final/i.test(s.label)));
          }
          if (!currentSeason) {
            const currentAnimeId = String(currentAnimeData?.id || currentAnimeData?.anilist_id || currentAnimeData?._id || '');
            const matchInList = activeSeasonList.find(s => s && (String(s._id) === currentAnimeId || String(s.anilist_id) === currentAnimeId));
            if (matchInList) {
              currentSeason = matchInList;
            } else {
              currentSeason = activeSeasonList[0];
            }
          }
          if (currentSeason && currentSeason._id && String(currentSeason._id) !== String(activeMongoId)) {
            setActiveMongoId(currentSeason._id);
          }
        }

        if (currentSeason) {
          const sAniId = currentSeason.anilist_id || currentSeason.node?.id || (typeof currentSeason._id === 'number' ? currentSeason._id : parseInt(currentSeason._id, 10)) || currentAnimeData?.anilist_id;
          if (sAniId && String(currentAnimeData?.anilist_id) !== String(sAniId)) {
            const seasonMedia = currentSeason.node ? formatAniListMedia(currentSeason.node) : null;
            currentAnimeData = {
              ...currentAnimeData,
              ...(seasonMedia || {}),
              _id: currentSeason._id || activeMongoId,
              id: sAniId,
              anilist_id: sAniId,
              title: currentSeason.title || currentSeason.label || currentAnimeData.title,
              title_romaji: currentSeason.title_romaji || currentSeason.title || currentAnimeData.title_romaji,
              title_english: currentSeason.title_english || currentSeason.title || currentAnimeData.title_english,
              cover_image: currentSeason.cover_image || seasonMedia?.coverImage || currentAnimeData.cover_image,
              banner_image: currentSeason.banner_image || seasonMedia?.bannerImage || currentAnimeData.banner_image,
              coverImage: currentSeason.cover_image || seasonMedia?.coverImage || currentAnimeData.coverImage,
              bannerImage: currentSeason.banner_image || seasonMedia?.bannerImage || currentAnimeData.bannerImage,
              format: currentSeason.format || seasonMedia?.format || currentAnimeData.format,
              status: currentSeason.status || seasonMedia?.status || currentAnimeData.status,
              episodes: currentSeason.episodes || seasonMedia?.episodes || currentAnimeData.episodes,
              season_number: currentSeason.season_number || 1,
              averageScore: currentSeason.averageScore || currentSeason.node?.averageScore || seasonMedia?.averageScore || currentAnimeData.averageScore,
              description: currentSeason.description || currentSeason.node?.description || seasonMedia?.description || currentAnimeData.description,
              synopsis: currentSeason.synopsis || currentSeason.node?.description || seasonMedia?.synopsis || currentAnimeData.synopsis,
              genres: (currentSeason.genres && currentSeason.genres.length > 0) ? currentSeason.genres : (seasonMedia?.genres || currentAnimeData.genres || []),
              startDate: currentSeason.startDate || seasonMedia?.startDate || currentAnimeData.startDate,
              nextAiringEpisode: currentSeason.nextAiringEpisode || seasonMedia?.nextAiringEpisode || currentAnimeData.nextAiringEpisode,
            };
            setAnime(currentAnimeData);
          }
        }
        const targetTitle = currentSeason?.title || currentSeason?.label || currentAnimeData?.title_romaji || currentAnimeData?.title || currentAnimeData?.orijinal_ad || initialTitle || '';
        const seasonNum = currentSeason?.season_number || detectSeasonNumber(currentSeason?.title || currentSeason?.label || targetTitle, 1);
        const partNum = currentSeason?.part_number || detectPartNumber(currentSeason?.title || currentSeason?.label || targetTitle, 1);
        const isFinal = Boolean(currentSeason?.is_final || /(?:final\s*(?:season|sezon)|the\s*final|son\s*sezon|\(final\))/i.test(currentSeason?.title || currentSeason?.label || targetTitle));
        const targetTotal = getReleasedEpisodeCount(currentSeason) || 
                            getReleasedEpisodeCount(currentAnimeData) || 0;
        const targetFormat = currentAnimeData?.format || 'TV';

        const searchPayload = {
          anilist_id: currentSeason?.anilist_id || currentSeason?.node?.id || currentAnimeData?.anilist_id || currentAnimeData?.id || null,
          idMal: currentSeason?.idMal || currentSeason?.mal_id || currentSeason?.node?.idMal || currentAnimeData?.idMal || currentAnimeData?.mal_id || null,
          startYear: currentSeason?.startDate?.year || currentSeason?.seasonYear || currentAnimeData?.startDate?.year || currentAnimeData?.startYear || currentAnimeData?.seasonYear || null,
          seasonYear: currentSeason?.seasonYear || currentAnimeData?.seasonYear || null,
          title_romaji: currentSeason?.title_romaji || currentSeason?.node?.title_romaji || currentAnimeData?.title_romaji || currentAnimeData?.titleRomaji || '',
          title_english: currentSeason?.title_english || currentSeason?.node?.title_english || currentAnimeData?.title_english || currentAnimeData?.titleEnglish || '',
          title: currentSeason?.title || currentSeason?.label || currentAnimeData?.title || initialTitle || '',
          season_title: currentSeason?.title || currentSeason?.label || '',
          franchise_title: currentAnimeData?.title_romaji || currentAnimeData?.title || '',
          parent_title: currentAnimeData?.title_romaji || currentAnimeData?.title || '',
          orijinal_ad: currentSeason?.node?.orijinal_ad || currentAnimeData?.orijinal_ad || '',
          synonyms: [
            ...(currentSeason?.synonyms || []),
            ...(currentSeason?.node?.synonyms || []),
            ...(currentAnimeData?.synonyms || [])
          ],
          episodes: targetTotal,
          format: targetFormat,
          part_number: partNum,
          is_final: isFinal
        };

        const activeSeasonAniListId = toPureAniListId(currentSeason?.anilist_id) || toPureAniListId(currentSeason?.node?.id) || toPureAniListId(currentSeason?.id) || toPureAniListId(currentAnimeData?.anilist_id) || toPureAniListId(initialId) || null;
        const metaSearchTitle = currentSeason?.title_english || currentSeason?.title_romaji || currentSeason?.title || currentAnimeData?.title_english || currentAnimeData?.title_romaji || targetTitle || '';

        // AniList / Kitsu bölüm başlıklarını ve yüksek kaliteli kapak fotoğraflarını sezona özel olarak çek
        let metaFetchPromise = null;
        if (activeSeasonAniListId || metaSearchTitle) {
          metaFetchPromise = fetchAniListEpisodeMetadata(activeSeasonAniListId, metaSearchTitle, seasonNum).then(meta => {
            if (meta && Object.keys(meta).length > 0 && !cancelled) {
              episodeMetadataRef.current[activeMongoId] = meta;
              // Zaten yüklenmiş veya render edilmiş bölümler varsa gerçek AniList isimleriyle güncelle
              setEpisodes(prev => {
                if (!prev || prev.length === 0) return prev;
                return prev.map(ep => {
                  const m = meta[ep.episode_number];
                  if (!m) return ep;
                  const newTitle = targetFormat === 'MOVIE' ? (m.title || ep.episode_title) : `${ep.episode_number}. Bölüm - ${m.title}`;
                  const newThumb = m.thumbnail || ep.thumbnail;
                  return {
                    ...ep,
                    episode_title: newTitle,
                    thumbnail: newThumb
                  };
                });
              });
            }
            return meta;
          }).catch(() => ({}));
        }

        // Önbellek kontrolü (Eğer bu sezon zaten çekildiyse anında yükle)
        const cachedSeasonData = seasonCacheRef.current[activeMongoId];
        if (cachedSeasonData && cachedSeasonData.episodes && cachedSeasonData.episodes.length > 0) {
          const effTotal = cachedSeasonData.totalCount || targetTotal || cachedSeasonData.episodes.length;
          const cleaned = formatAndFilterEpisodes(cachedSeasonData.episodes, activeMongoId, effTotal, targetTitle, currentAnimeData?.banner_image || currentAnimeData?.cover_image, targetFormat);
          if (!cancelled) {
            setEpisodes(cleaned);
            setTotalEpisodesCount(effTotal);
            setHasMoreEpisodes(effTotal > cleaned.length);
            episodePaginationRef.current = {
              overviewUrl: cachedSeasonData.selectedCandidateUrl || '',
              paginationLinks: cachedSeasonData.paginationLinks || [],
              targetTotal: effTotal,
              animeTitle: targetTitle,
              targetFormat,
              defaultThumb: currentAnimeData?.banner_image || currentAnimeData?.cover_image,
              currentLimit: cleaned.length,
              rawPool: cachedSeasonData.episodes
            };
            setLoadingEpisodes(false);
          }
          return;
        }

        // Çıkmamış / Henüz Yayınlanmamış Anime ve Sezon Kontrolü
        const isCurrentSeasonUpcoming = isAnimeUpcoming(currentSeason);
        const isWholeAnimeUpcoming = (!currentSeason || (seasons && seasons.length <= 1)) && isAnimeUpcoming(currentAnimeData);
        if (isCurrentSeasonUpcoming || isWholeAnimeUpcoming) {
          const relDate = formatReleaseDateTr(currentSeason || currentAnimeData);
          const formattedLogDate = relDate && relDate !== 'Yakında' ? `${relDate} tarihinde çıkacak` : 'yakında çıkacak';
          addLog(`📅 Bu anime / sezon henüz yayınlanmadı (${formattedLogDate}). Sitede arama yapılmıyor.`, 'info');
          if (!cancelled) {
            setEpisodes([]);
            setLoadingEpisodes(false);
            setIsChallengeModalVisible(false);
          }
          return;
        }

        if (targetTitle) {
          setSearchQueryInput(targetTitle);
          addLog(`🚀 Sezon ${seasonNum}${partNum > 1 ? ` (${partNum}. Kısım)` : ''} ("${targetTitle}") için önce veritabanı kontrol ediliyor...`, 'info');
          if (!cancelled) {
            // AniList bölüm meta verilerinin hızlıca gelmesi için maksimum 500ms bekle (kullanıcıyı asla bekletmez)
            if (metaFetchPromise) {
              await Promise.race([metaFetchPromise, new Promise(r => setTimeout(r, 500))]);
            }

            // ── ADIM 1: ÖNCE BACKEND VERİTABANINA (MongoDB) SOR ──
            if (activeSeasonAniListId) {
              const dbCache = await fetchAnimeCacheFromDb(activeSeasonAniListId);
              const rawStatus = (currentSeason?.status || currentAnimeData?.status || '').toUpperCase();
              const isOngoing = rawStatus === 'RELEASING' || rawStatus === 'DEVAM EDIYOR' || rawStatus === 'DEVAM EDİYOR';
              const isOngoingBehind = isOngoing && targetTotal > 0 && (dbCache?.episodes?.length || 0) < targetTotal;

              if (dbCache && dbCache.episodes.length > 0 && !isOngoingBehind) {
                const effectiveTotal = dbCache.episodes.length;
                const firstBatch = dbCache.episodes.slice(0, 50);
                const formattedDbEps = formatAndFilterEpisodes(firstBatch, activeMongoId, effectiveTotal, targetTitle, currentAnimeData?.banner_image || currentAnimeData?.cover_image, targetFormat);
                if (!cancelled && formattedDbEps.length > 0) {
                  setEpisodes(formattedDbEps);
                  setTotalEpisodesCount(effectiveTotal);
                  setHasMoreEpisodes(effectiveTotal > formattedDbEps.length);
                  episodePaginationRef.current = {
                    overviewUrl: dbCache.overviewUrl,
                    slug: dbCache.slug,
                    paginationLinks: [],
                    targetTotal: effectiveTotal,
                    animeTitle: targetTitle,
                    targetFormat,
                    defaultThumb: currentAnimeData?.banner_image || currentAnimeData?.cover_image,
                    currentLimit: formattedDbEps.length,
                    rawPool: dbCache.episodes
                  };
                  setLoadingEpisodes(false);
                  addLog(`💾 [DB ÖNBELLEK HIT] ${effectiveTotal} bölüm veritabanından anında yüklendi!`, 'success');
                  seasonCacheRef.current[activeMongoId] = {
                    anime: currentAnimeData,
                    episodes: formattedDbEps,
                    selectedCandidateUrl: dbCache.overviewUrl,
                    totalCount: effectiveTotal,
                    paginationLinks: []
                  };
                  return;
                }
              } else if (!cancelled) {
                addLog(isOngoingBehind ? `🔄 [DB GÜNCELLEME] Yeni bölümler çıkmış olabilir, siteden taranıyor...` : `🔍 [DB MISS] Veritabanında yok, siteden taranıyor...`, 'info');
              }
            }

            // ── ADIM 2: DB'DE YOKSA SİTEDEN SCRAPE ET VE DB'YE KAYDET ──
            const pipelineRes = await searchAndExtractEpisodes(searchPayload, seasonNum);
            if (pipelineRes.success && pipelineRes.episodes.length > 0) {
              const allRealPool = (Array.isArray(pipelineRes.allEpisodes) && pipelineRes.allEpisodes.length > 0)
                ? pipelineRes.allEpisodes
                : pipelineRes.episodes;
              const effectiveTotal = pipelineRes.fromApi
                ? (allRealPool.length || pipelineRes.total || pipelineRes.episodes.length)
                : (targetTotal || pipelineRes.episodes.totalCount || pipelineRes.total || pipelineRes.episodes.length);
              let epsToFormat = pipelineRes.episodes;
              if (!pipelineRes.fromApi && effectiveTotal > epsToFormat.length && epsToFormat.length > 0) {
                epsToFormat = completeMissingEpisodes(epsToFormat, effectiveTotal, targetTitle, currentAnimeData?.banner_image || currentAnimeData?.cover_image, 50);
              } else if (epsToFormat.length > 50) {
                epsToFormat = epsToFormat.slice(0, 50);
              }
              const formattedEps = formatAndFilterEpisodes(epsToFormat, activeMongoId, effectiveTotal, targetTitle, currentAnimeData?.banner_image || currentAnimeData?.cover_image, targetFormat);
              if (!cancelled) {
                setEpisodes(formattedEps);
                setTotalEpisodesCount(effectiveTotal);
                setHasMoreEpisodes(effectiveTotal > formattedEps.length);
                episodePaginationRef.current = {
                  overviewUrl: pipelineRes.targetUrl,
                  slug: pipelineRes.slug || '',
                  paginationLinks: pipelineRes.episodes.paginationLinks || [],
                  targetTotal: effectiveTotal,
                  animeTitle: targetTitle,
                  targetFormat,
                  defaultThumb: currentAnimeData?.banner_image || currentAnimeData?.cover_image,
                  currentLimit: formattedEps.length,
                  rawPool: allRealPool
                };
                setLoadingEpisodes(false);
                addLog(`🎉 [${pipelineRes.verifiedById ? 'NOKTA ATIŞI ANILIST ID' : 'BÖLÜMLER LİSTELENDİ'}] İlk ${formattedEps.length} adet bölüm başarıyla yüklendi!${effectiveTotal > formattedEps.length ? ` (Toplam: ${effectiveTotal})` : ''}`, 'success');
              }
              seasonCacheRef.current[activeMongoId] = {
                anime: currentAnimeData,
                episodes: formattedEps,
                selectedCandidateUrl: pipelineRes.targetUrl,
                totalCount: effectiveTotal,
                paginationLinks: pipelineRes.episodes.paginationLinks || []
              };

              // Arka planda tüm bölüm JSON'unu backend MongoDB'ye kaydet
              if (activeSeasonAniListId && allRealPool.length > 0) {
                syncAnimeCacheApi({
                  anilist_id: activeSeasonAniListId,
                  anime_title: targetTitle,
                  title_romaji: searchPayload.title_romaji || undefined,
                  title_english: searchPayload.title_english || undefined,
                  tranimeizle_slug: pipelineRes.slug || undefined,
                  tranimeizle_url: pipelineRes.targetUrl || undefined,
                  format: targetFormat,
                  status: currentSeason?.status || currentAnimeData?.status || undefined,
                  season_year: searchPayload.startYear || searchPayload.seasonYear || undefined,
                  cover_image: currentAnimeData?.cover_image || currentAnimeData?.coverImage || undefined,
                  banner_image: currentAnimeData?.banner_image || currentAnimeData?.bannerImage || undefined,
                  genres: currentAnimeData?.genres || [],
                  description: currentAnimeData?.description || currentAnimeData?.synopsis || undefined,
                  episodes: allRealPool.map(e => ({
                    number: e.number || e.episode_number,
                    title: e.title || e.episode_title || `${e.number || e.episode_number}. Bölüm`,
                    url: e.url || '',
                    thumbnail: e.thumbnail || null,
                    release_date: e.release_date || null,
                  })),
                }).catch(() => {});
              }
            } else if (pipelineRes.maintenance) {
              addLog(`🛠️ [BAKIMDA] Kaynak sunucu yanıt vermiyor (HTTP ${pipelineRes.httpStatus || 503}).`, 'warn');
              if (!cancelled) {
                setSearchStatus('maintenance');
                setEpisodes([]);
                setLoadingEpisodes(false);
                showAlert('Sunucu Bakımda', 'Video kaynağı şu an bakımda. Lütfen daha sonra tekrar deneyin.');
              }
            } else if (pipelineRes.blocked) {
              addLog(`🛡️ [ERİŞİM ENGELİ] Kaynak sunucuya erişilemedi.`, 'warn');
              if (!cancelled) {
                setSearchStatus('maintenance');
                setEpisodes([]);
                setLoadingEpisodes(false);
                showAlert('Sunucu Bakımda', 'Video kaynağına şu an ulaşılamıyor. Lütfen daha sonra tekrar deneyin.');
              }
            } else {
              // HTTP API 200 döndü ancak bu anime/sezon sitede henüz yok — WebView modalı açma!
              addLog(`⚠️ [SİTEDE YOK] "${targetTitle}" için sitede yayınlanmış bölüm bulunamadı.`, 'warn');
              if (!cancelled) {
                setEpisodes([]);
                setLoadingEpisodes(false);
              }
            }
          }
        }
      } catch (err) {
        console.warn('[Detail] Error loading detail/episodes:', err.message);
        if (!cancelled && !cached) setEpisodes([]);
      } finally {
        if (!cancelled) {
          setLoading(false);
          setLoadingEpisodes(false);
          Animated.timing(fadeAnim, {
            toValue: 1,
            duration: 300,
            useNativeDriver: true,
          }).start();
        }
      }
    }

    loadAll();

    return () => {
      cancelled = true;
    };
  }, [activeMongoId]);

  // ── Handlers ─────────────────────────────────────────────────
  const handleSeasonSelect = useCallback((seasonId) => {
    if (seasonId === activeMongoId) return;
    setEpisodes([]);
    setHasMoreEpisodes(false);
    setLoadingMoreEpisodes(false);
    isFetchingMoreRef.current = false;
    episodePaginationRef.current = {
      overviewUrl: '',
      paginationLinks: [],
      targetTotal: 0,
      currentLimit: 50,
      rawPool: []
    };

    // Anında UI'da sezon AniList kimliğini güncelle (bekletmeden)
    const selectedSeasonObj = 
      seasons?.find(s => s && (String(s._id) === String(seasonId) || String(s.anilist_id) === String(seasonId))) ||
      relatedMoviesOvas?.find(m => m && (String(m._id) === String(seasonId) || String(m.anilist_id) === String(seasonId)));

    if (selectedSeasonObj) {
      const seasonMedia = selectedSeasonObj.node ? formatAniListMedia(selectedSeasonObj.node) : null;
      const targetAniId = toPureAniListId(selectedSeasonObj.anilist_id) || toPureAniListId(selectedSeasonObj.node?.id) || toPureAniListId(selectedSeasonObj._id) || null;

      const optimisticSeasonData = {
        _id: selectedSeasonObj._id || seasonId,
        id: targetAniId || selectedSeasonObj._id || seasonId,
        anilist_id: targetAniId || selectedSeasonObj._id || seasonId,
        title: selectedSeasonObj.title || selectedSeasonObj.label || selectedSeasonObj.title_english,
        title_romaji: selectedSeasonObj.title_romaji || selectedSeasonObj.title,
        title_english: selectedSeasonObj.title_english || selectedSeasonObj.title,
        cover_image: selectedSeasonObj.cover_image || seasonMedia?.coverImage,
        banner_image: selectedSeasonObj.banner_image || seasonMedia?.bannerImage,
        coverImage: selectedSeasonObj.cover_image || seasonMedia?.coverImage,
        bannerImage: selectedSeasonObj.banner_image || seasonMedia?.bannerImage,
        format: selectedSeasonObj.format || seasonMedia?.format || 'TV',
        status: selectedSeasonObj.status || seasonMedia?.status,
        episodes: selectedSeasonObj.episodes || seasonMedia?.episodes,
        season_number: selectedSeasonObj.season_number || 1,
        part_number: selectedSeasonObj.part_number || 1,
        is_final: Boolean(selectedSeasonObj.is_final),
        averageScore: selectedSeasonObj.averageScore || selectedSeasonObj.node?.averageScore || seasonMedia?.averageScore,
        description: selectedSeasonObj.description || selectedSeasonObj.synopsis || selectedSeasonObj.node?.description || seasonMedia?.description,
        synopsis: selectedSeasonObj.synopsis || selectedSeasonObj.description || selectedSeasonObj.node?.description || seasonMedia?.synopsis,
        genres: (selectedSeasonObj.genres && selectedSeasonObj.genres.length > 0) ? selectedSeasonObj.genres : (seasonMedia?.genres || []),
        startDate: selectedSeasonObj.startDate || seasonMedia?.startDate,
        nextAiringEpisode: selectedSeasonObj.nextAiringEpisode || seasonMedia?.nextAiringEpisode,
      };

      setAnime(prev => ({
        ...(prev || {}),
        ...optimisticSeasonData,
        relations: prev?.relations || []
      }));

      // AniList'ten zengin sezon detaylarını anında çek
      if (targetAniId) {
        fetchAniListDetails(targetAniId).then(richDetails => {
          if (richDetails) {
            setAnime(prev => {
              if (String(prev?._id) !== String(seasonId) && String(prev?.anilist_id) !== String(targetAniId)) {
                return prev;
              }
              const enriched = {
                ...prev,
                ...richDetails,
                _id: selectedSeasonObj._id || seasonId,
                id: targetAniId,
                anilist_id: targetAniId,
                _loadedAniListId: targetAniId,
                season_number: selectedSeasonObj.season_number || prev?.season_number || 1,
                part_number: selectedSeasonObj.part_number || prev?.part_number || 1,
                is_final: Boolean(selectedSeasonObj.is_final),
                title: selectedSeasonObj.title || richDetails.title || prev?.title,
                title_romaji: selectedSeasonObj.title_romaji || richDetails.title_romaji || prev?.title_romaji,
                title_english: selectedSeasonObj.title_english || richDetails.title_english || prev?.title_english,
                cover_image: richDetails.coverImage || selectedSeasonObj.cover_image || prev?.cover_image,
                banner_image: richDetails.bannerImage || selectedSeasonObj.banner_image || prev?.banner_image,
                coverImage: richDetails.coverImage || selectedSeasonObj.cover_image || prev?.coverImage,
                bannerImage: richDetails.bannerImage || selectedSeasonObj.banner_image || prev?.bannerImage,
                format: richDetails.format || selectedSeasonObj.format || prev?.format,
                status: richDetails.status || selectedSeasonObj.status || prev?.status,
                averageScore: richDetails.averageScore || selectedSeasonObj.averageScore || prev?.averageScore,
                description: richDetails.description || richDetails.synopsis || selectedSeasonObj.description || prev?.description,
                synopsis: richDetails.synopsis || richDetails.description || selectedSeasonObj.synopsis || prev?.synopsis,
                genres: (richDetails.genres && richDetails.genres.length > 0) ? richDetails.genres : (prev?.genres || []),
                relations: (richDetails.relations && richDetails.relations.length > 0) ? richDetails.relations : (prev?.relations || [])
              };

              if (seasonCacheRef.current[seasonId]) {
                seasonCacheRef.current[seasonId].anime = enriched;
              }
              return enriched;
            });
          }
        }).catch(err => console.warn('[AnimeDetail] Rich season details fetch error:', err));
      }
    }

    setActiveMongoId(seasonId);
  }, [activeMongoId, seasons, relatedMoviesOvas]);

  const buildSyncMeta = () => {
    const activeSeasonObj =
      (seasons && seasons.find(s => s && (String(s._id) === String(activeMongoId) || String(s.anilist_id) === String(activeMongoId)))) ||
      (relatedMoviesOvas && relatedMoviesOvas.find(m => m && (String(m._id) === String(activeMongoId) || String(m.anilist_id) === String(activeMongoId)))) ||
      null;
    const aniId =
      activeSeasonObj?.anilist_id ||
      activeSeasonObj?.node?.id ||
      anime?.anilist_id ||
      passedAnime?.anilist_id ||
      (!/^[a-fA-F0-9]{24}$/.test(String(activeMongoId || '')) ? Number(activeMongoId) || null : null);
    return {
      anilistId: aniId,
      animeTitle: activeSeasonObj?.title || anime?.title_english || anime?.title || passedAnime?.title || initialTitle || 'Anime',
      title_english: anime?.title_english || activeSeasonObj?.title_english || null,
      title_romaji: anime?.title_romaji || activeSeasonObj?.title_romaji || null,
      orijinal_ad: anime?.orijinal_ad || anime?.title_romaji || anime?.title || null,
      coverImage: activeSeasonObj?.cover_image || anime?.cover_image || anime?.coverImage || passedAnime?.cover_image || passedAnime?.coverImage || null,
      bannerImage: activeSeasonObj?.banner_image || anime?.banner_image || anime?.bannerImage || passedAnime?.banner_image || passedAnime?.bannerImage || null,
      format: activeSeasonObj?.format || anime?.format || passedAnime?.format || 'TV',
      genres: Array.isArray(anime?.genres) ? anime.genres : [],
      averageScore: anime?.averageScore || anime?.average_score || null,
      seasonYear: anime?.seasonYear || anime?.season_year || null,
    };
  };

  const handleToggleFavorite = async () => {
    if (!user) {
      showAlert('Giriş Gerekli', 'Favorilere eklemek için lütfen giriş yapın.');
      return;
    }
    if (!activeMongoId) return;
    const res = await toggleFavorite(activeMongoId, buildSyncMeta());
    if (res?.success) {
      setIsFavorite(res.isFavorite);
    }
  };

  const handleToggleAnimeInList = async (listId) => {
    if (!activeMongoId) return;
    const res = await toggleAnimeInList(listId, activeMongoId, buildSyncMeta());
    if (res?.success) {
      setCustomLists(res.customLists);
    }
  };

  // ── Kademeli Bölüm Yükleme (Sonraki 50 Bölümü Scrape Et / Getir) ─
  const handleLoadMoreEpisodes = useCallback(async () => {
    if (isFetchingMoreRef.current || !hasMoreEpisodes || loadingEpisodes) return;

    const currentSeason = (seasons && seasons.find(s => s && String(s._id) === String(activeMongoId))) || (seasons && seasons[0]) || null;
    const currentAnimeData = anime || passedAnime;
    const targetFormat = currentAnimeData?.format || 'TV';
    const targetTitle = currentSeason?.title || currentAnimeData?.title_romaji || currentAnimeData?.title || initialTitle || '';
    const thumb = currentAnimeData?.banner_image || currentAnimeData?.cover_image || '';
    const currentCount = episodes.length;
    const targetTotal = totalEpisodesCount || getReleasedEpisodeCount(currentSeason) || getReleasedEpisodeCount(currentAnimeData) || 0;

    if (targetTotal > 0 && currentCount >= targetTotal) {
      setHasMoreEpisodes(false);
      return;
    }

    isFetchingMoreRef.current = true;
    setLoadingMoreEpisodes(true);
    addLog(`⏳ Sonraki 50 bölüm taranıyor (${currentCount + 1} - ${Math.min(currentCount + 50, targetTotal || (currentCount + 50))})...`, 'info');

    try {
      const paginationState = episodePaginationRef.current || {};
      const res = await fetchNextEpisodesBatch({
        overviewUrl: paginationState.overviewUrl || selectedCandidateUrl || '',
        currentCount,
        batchSize: 50,
        targetTotal,
        animeTitle: targetTitle,
        targetFormat,
        defaultThumb: thumb,
        paginationLinks: paginationState.paginationLinks || [],
        existingEpisodes: paginationState.rawPool || episodes
      });

      if (res.newEpisodes && res.newEpisodes.length > 0) {
        const newlyFormatted = formatAndFilterEpisodes(
          res.newEpisodes,
          activeMongoId,
          targetTotal,
          targetTitle,
          thumb,
          targetFormat
        );

        setEpisodes(prev => {
          const existingNums = new Set(prev.map(e => e.episode_number));
          const filteredNew = newlyFormatted.filter(e => !existingNums.has(e.episode_number));
          const updated = [...prev, ...filteredNew];
          if (seasonCacheRef.current[activeMongoId]) {
            seasonCacheRef.current[activeMongoId].episodes = updated;
          }
          return updated;
        });

        episodePaginationRef.current = {
          ...paginationState,
          currentLimit: currentCount + res.newEpisodes.length,
          rawPool: res.episodes
        };

        setHasMoreEpisodes(res.hasMore);
        addLog(`🎉 +${newlyFormatted.length} adet yeni bölüm başarıyla eklendi! (Toplam gösterilen: ${currentCount + newlyFormatted.length})`, 'success');
      } else {
        setHasMoreEpisodes(false);
        addLog(`ℹ️ Gösterilecek başka bölüm bulunamadı.`, 'info');
      }
    } catch (err) {
      addLog(`❌ Sonraki bölümler çekilirken hata: ${err.message}`, 'error');
    } finally {
      isFetchingMoreRef.current = false;
      setLoadingMoreEpisodes(false);
    }
  }, [hasMoreEpisodes, loadingEpisodes, episodes, seasons, anime, passedAnime, activeMongoId, initialTitle, totalEpisodesCount, addLog, selectedCandidateUrl, formatAndFilterEpisodes]);

  const handleScroll = useCallback((event) => {
    const { layoutMeasurement, contentOffset, contentSize } = event.nativeEvent;
    const paddingToBottom = 350;
    if (layoutMeasurement.height + contentOffset.y >= contentSize.height - paddingToBottom) {
      handleLoadMoreEpisodes();
    }
  }, [handleLoadMoreEpisodes]);


  // ── Derived dynamic values ───────────────────────────────────
  const activeSeason = (seasons && seasons.find(s => s && (String(s._id) === String(activeMongoId) || String(s.anilist_id) === String(activeMongoId)))) ||
                       (relatedMoviesOvas && relatedMoviesOvas.find(m => m && (String(m._id) === String(activeMongoId) || String(m.anilist_id) === String(activeMongoId)))) || null;

  const isCurrentSeasonAnime = Boolean(activeSeason && (String(anime?._id) === String(activeSeason._id) || String(anime?.anilist_id) === String(activeSeason.anilist_id)));

  const mainTitleEn = (isCurrentSeasonAnime && (anime?.title_english || anime?.title)) || activeSeason?.title || activeSeason?.title_english || anime?.title || anime?.anime_title || initialTitle || 'Loading...';
  const mainTitleJp = (isCurrentSeasonAnime && (anime?.title_romaji || anime?.romajiTitle)) || activeSeason?.title_romaji || anime?.romajiTitle || anime?.orijinal_ad || passedAnime?.orijinal_ad || '';
  const animeType = (isCurrentSeasonAnime && anime?.format) || activeSeason?.format || anime?.format || passedAnime?.format || 'TV';
  const activeHeroAniListId = activeSeason?.anilist_id || activeSeason?.node?.id || anime?.anilist_id || anime?.id || passedAnime?.anilist_id || passedAnime?.id || null;
  
  // Use passed images as fallback to prevent slow loading flashes
  const bannerImage = (isCurrentSeasonAnime && (anime?.banner_image || anime?.bannerImage)) || activeSeason?.banner_image || anime?.banner_image || anime?.bannerImage || passedAnime?.banner_image || passedAnime?.bannerImage || passedEntry?.banner_image || null;
  const coverImage = (isCurrentSeasonAnime && (anime?.cover_image || anime?.coverImage)) || activeSeason?.cover_image || anime?.cover_image || anime?.coverImage || passedAnime?.cover_image || passedAnime?.coverImage || passedEntry?.cover_image || null;
  
  const rawDesc = (isCurrentSeasonAnime && (anime?.description || anime?.synopsis)) || activeSeason?.description || activeSeason?.synopsis || activeSeason?.node?.description || anime?.description || anime?.synopsis;
  const description = rawDesc && typeof rawDesc === 'string'
    ? rawDesc.replace(/<[^>]+>/g, '').replace(/\n+/g, ' ').trim()
    : null;
    
  const genresRaw = (isCurrentSeasonAnime && anime?.genres && anime.genres.length > 0)
    ? anime.genres
    : ((activeSeason?.genres && activeSeason.genres.length > 0)
      ? activeSeason.genres
      : (activeSeason?.node?.genres || anime?.genres || anime?.enrichedGenres || passedAnime?.genres || []));
  const genres = Array.isArray(genresRaw)
    ? genresRaw
    : (typeof genresRaw === 'string' ? genresRaw.split(',').map(g => g.trim()).filter(Boolean) : []);
    
  const averageScore = (isCurrentSeasonAnime && anime?.averageScore) || activeSeason?.averageScore || activeSeason?.node?.averageScore || anime?.averageScore || anime?.average_score || passedAnime?.average_score || null;

  // Active Label resolution
  const activeLabel = (activeMongoId && seasons && seasons.find(s => s && (String(s._id) === String(activeMongoId) || String(s.anilist_id) === String(activeMongoId)))?.label) ||
                      (activeMongoId && relatedMoviesOvas && relatedMoviesOvas.find(m => m && (String(m._id) === String(activeMongoId) || String(m.anilist_id) === String(activeMongoId)))?.title) ||
                      mainTitleEn;

  const navigateToEpisode = useCallback((item) => {
    if (!item) return;
    const activeSeasonObj = (seasons && seasons.find(s => s && (String(s._id) === String(activeMongoId) || String(s.anilist_id) === String(activeMongoId)))) ||
                            (relatedMoviesOvas && relatedMoviesOvas.find(m => m && (String(m._id) === String(activeMongoId) || String(m.anilist_id) === String(activeMongoId)))) || null;
    const activeAniListId = toPureAniListId(activeSeasonObj?.anilist_id) || toPureAniListId(activeSeasonObj?.node?.id) || toPureAniListId(anime?.anilist_id) || toPureAniListId(passedAnime?.anilist_id) || toPureAniListId(activeMongoId) || null;
    const activeTitle = activeSeasonObj?.title || activeSeasonObj?.label || mainTitleEn;

    if (user) {
      addToHistory({
        animeId: activeMongoId,
        anilistId: activeAniListId,
        animeTitle: activeTitle,
        coverImage: coverImage || null,
        bannerImage: bannerImage || null,
        episode: item.episode_number,
        episodeTitle: item.episode_title || `${item.episode_number}. Bölüm`,
        episodeUrl: item.url || null,
        streamUrl: item.stream_url || item.m3u8_url || null,
        fansub: item.fansub || null,
        currentTime: 0,
      });
    }
    navigation.navigate('Resolve', {
      animeId: activeMongoId,
      episodeNumber: item.episode_number,
      episodeTitle: item.episode_title || `${item.episode_number}. Bölüm`,
      animeTitle: activeTitle,
      anilistId: activeAniListId,
      fansubs: anime?.fansubs || [],
      episodeUrl: item.url,
      cachedStreamUrl: item.stream_url || item.m3u8_url || null,
      cachedFansub: item.fansub || null,
      tranimeizleSlug: episodePaginationRef.current?.slug || null,
      tranimeizleUrl: episodePaginationRef.current?.overviewUrl || selectedCandidateUrl || null,
      episodes: episodes,
      seasons: seasons,
      anime: { ...(anime || {}), anilist_id: activeAniListId, title: activeTitle }
    });
  }, [activeMongoId, mainTitleEn, navigation, user, episodes, anime, seasons, relatedMoviesOvas, selectedCandidateUrl]);

  // ── Render Episode Row (Clean & Flat) ────────────────────────
  const renderEpisodeCard = useCallback(({ item }) => {
    const hasThumb = Boolean(item.thumbnail);
    return (
      <TouchableOpacity
        style={styles.episodeCard}
        activeOpacity={0.75}
        onPress={() => navigateToEpisode(item)}
      >
        {hasThumb ? (
          <View style={styles.episodeThumbnailContainer}>
            <Image
              source={{ uri: item.thumbnail }}
              style={styles.episodeThumbnail}
              contentFit="cover"
              transition={200}
            />
            <View style={styles.episodeThumbNumberBadge}>
              <Text style={styles.episodeThumbNumberText}>{item.episode_number}</Text>
            </View>
          </View>
        ) : (
          <View style={styles.episodeNumberBadge}>
            <Text style={styles.episodeNumberText}>{item.episode_number}</Text>
          </View>
        )}

        <View style={styles.episodeInfo}>
          <Text style={styles.episodeTitle} numberOfLines={2}>
            {item.episode_title || `${item.episode_number}. Bölüm`}
          </Text>
          <Text style={styles.episodeDateText} numberOfLines={1}>
            {item.release_date || `${item.episode_number}. Bölüm · HD`}
          </Text>
        </View>

        <Ionicons name="play-circle-outline" size={22} color={COLORS.textSecondary} />
      </TouchableOpacity>
    );
  }, [navigateToEpisode]);

  const heroImage = coverImage || bannerImage;
  const seasonYear = (isCurrentSeasonAnime && (anime?.seasonYear || anime?.startDate?.year)) || activeSeason?.seasonYear || activeSeason?.startDate?.year || anime?.seasonYear || passedAnime?.seasonYear || null;
  const metaParts = [];
  if (seasonYear) metaParts.push(String(seasonYear));
  if (animeType) metaParts.push(animeType === 'MOVIE' ? 'Film' : animeType);
  if (genres.length > 0) metaParts.push(genres.slice(0, 3).join(', '));

  // Sticky floating logo/title animation: stays centered & docks cleanly at top on scroll
  const initialCenterY = INITIAL_LOGO_TOP + LOGO_BOX_HEIGHT / 2;
  const dockedCenterY = insets.top + STICKY_HEADER_HEIGHT / 2;
  const stickyScrollRange = Math.max(120, initialCenterY - dockedCenterY);

  const logoTranslateY = scrollY.interpolate({
    inputRange: [0, stickyScrollRange],
    outputRange: [0, -(initialCenterY - dockedCenterY)],
    extrapolate: 'clamp',
  });

  const logoScale = scrollY.interpolate({
    inputRange: [0, stickyScrollRange],
    outputRange: [1, 0.44],
    extrapolate: 'clamp',
  });

  const stickyHeaderBgOpacity = scrollY.interpolate({
    inputRange: [stickyScrollRange * 0.55, stickyScrollRange],
    outputRange: [0, 1],
    extrapolate: 'clamp',
  });

  const onAnimatedScroll = Animated.event(
    [{ nativeEvent: { contentOffset: { y: scrollY } } }],
    { useNativeDriver: true, listener: handleScroll }
  );

  return (
    <SafeAreaView style={styles.screen} edges={['left', 'right']}>
      <StatusBar barStyle="light-content" backgroundColor="transparent" translucent={true} />

      {/* ── Sticky Frosted Top Header Backdrop (Fades in as logo docks) ── */}
      <Animated.View
        pointerEvents="none"
        style={[
          styles.stickyHeaderBar,
          {
            height: insets.top + STICKY_HEADER_HEIGHT,
            opacity: stickyHeaderBgOpacity,
          },
        ]}
      />

      {/* ── Always-Accessible Back Button ──────────── */}
      <TouchableOpacity
        style={[styles.backButton, { top: insets.top + 9 }]}
        onPress={() => navigation.goBack()}
        activeOpacity={0.75}
      >
        <Ionicons name="chevron-back" size={22} color={COLORS.textPrimary} />
      </TouchableOpacity>

      {/* ── Sticky Centered Anime Title / Official ClearLogo (Mobile only) ── */}
      {!isDesktopWeb && (
      <Animated.View
        pointerEvents="none"
        style={[
          styles.floatingLogoLayer,
          {
            top: INITIAL_LOGO_TOP,
            height: LOGO_BOX_HEIGHT,
            transform: [{ translateY: logoTranslateY }, { scale: logoScale }],
          },
        ]}
      >
        <AnimeTitleLogo
          anilistId={activeHeroAniListId}
          title={mainTitleEn}
          maxWidth={Math.min(SCREEN_WIDTH - 36, 350)}
          maxHeight={LOGO_BOX_HEIGHT}
          minVisualHeight={82}
          align="center"
          verticalAlign="center"
          textStyle={styles.mainTitle}
          numberOfLines={2}
        />
      </Animated.View>
      )}

      <Animated.ScrollView
        style={styles.scrollView}
        showsVerticalScrollIndicator={false}
        bounces={false}
        onScroll={onAnimatedScroll}
        scrollEventThrottle={16}
      >
        {isDesktopWeb ? (
          <View style={styles.desktopHeroOuter}>
            <View style={styles.desktopHeroCard}>
              {(bannerImage || heroImage) ? (
                <Image
                  source={{ uri: bannerImage || heroImage }}
                  style={styles.desktopHeroBackdrop}
                  contentFit="cover"
                  transition={250}
                />
              ) : null}
              <LinearGradient
                colors={['rgba(10, 10, 14, 0.94)', 'rgba(10, 10, 14, 0.84)', 'rgba(10, 10, 14, 0.96)']}
                start={{ x: 0, y: 0.5 }}
                end={{ x: 1, y: 0.5 }}
                style={StyleSheet.absoluteFill}
              />

              {/* Left: Razor-sharp Cover Poster */}
              {(coverImage || heroImage) ? (
                <Image
                  source={{ uri: coverImage || heroImage }}
                  style={styles.desktopDetailPoster}
                  contentFit="cover"
                  transition={250}
                />
              ) : null}

              {/* Right: Title, Meta, Synopsis, Actions */}
              <View style={styles.desktopDetailInfo}>
                <AnimeTitleLogo
                  anilistId={activeHeroAniListId}
                  title={mainTitleEn}
                  maxWidth={560}
                  maxHeight={88}
                  align="left"
                  textStyle={styles.desktopDetailTitle}
                  numberOfLines={2}
                />

                <View style={[styles.metaLine, { justifyContent: 'flex-start', marginTop: 10 }]}>
                  {averageScore > 0 && (
                    <>
                      <Ionicons name="star" size={13} color={COLORS.accent} />
                      <Text style={styles.metaScore}>{(averageScore / 10).toFixed(1)}</Text>
                    </>
                  )}
                  {averageScore > 0 && metaParts.length > 0 && <Text style={styles.metaDot}>·</Text>}
                  {metaParts.length > 0 && (
                    <Text style={styles.metaText} numberOfLines={1}>
                      {metaParts.join(' · ')}
                    </Text>
                  )}
                </View>

                {description ? (
                  <Text
                    style={[styles.descriptionText, { marginTop: 12, maxWidth: 740 }]}
                    numberOfLines={showFullDescription ? undefined : 4}
                  >
                    {description}
                  </Text>
                ) : null}

                <View style={[styles.actionRow, { paddingHorizontal: 0, marginTop: 18, justifyContent: 'flex-start' }]}>
                  {!isCurrentSeasonUpcoming && (
                    <TouchableOpacity
                      style={[styles.primaryPlayBtn, { maxWidth: 220 }, episodes.length === 0 && styles.primaryPlayBtnDisabled]}
                      activeOpacity={0.85}
                      disabled={episodes.length === 0}
                      onPress={() => episodes.length > 0 && navigateToEpisode(episodes[0])}
                    >
                      <Ionicons name="play" size={17} color={COLORS.bgPrimary} />
                      <Text style={styles.primaryPlayText}>
                        {loadingEpisodes ? 'Yükleniyor...' : 'İzle'}
                      </Text>
                    </TouchableOpacity>
                  )}
                  <TouchableOpacity
                    style={[styles.iconActionBtn, isFavorite && styles.iconActionBtnActive]}
                    onPress={handleToggleFavorite}
                    activeOpacity={0.75}
                  >
                    <Ionicons
                      name={isFavorite ? 'heart' : 'heart-outline'}
                      size={20}
                      color={isFavorite ? COLORS.accent : COLORS.textPrimary}
                    />
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.iconActionBtn}
                    onPress={() => setIsListModalVisible(true)}
                    activeOpacity={0.75}
                  >
                    <Ionicons name="add" size={22} color={COLORS.textPrimary} />
                  </TouchableOpacity>
                </View>
              </View>
            </View>
          </View>
        ) : (
        <>
        {/* ── Crisp Full-Bleed Cinematic Hero (Mobile) ── */}
        <View style={styles.bannerContainer}>
          {heroImage ? (
            <Image
              source={{ uri: heroImage }}
              style={styles.bannerImage}
              contentFit="cover"
              transition={250}
            />
          ) : (
            <View style={[styles.bannerImage, styles.bannerPlaceholder]} />
          )}

          <LinearGradient
            colors={[
              'rgba(10, 10, 12, 0.45)',
              'rgba(10, 10, 12, 0.05)',
              'rgba(10, 10, 12, 0.62)',
              'rgba(10, 10, 12, 0.94)',
              COLORS.bgPrimary,
            ]}
            locations={[0, 0.28, 0.60, 0.85, 1]}
            style={styles.bannerGradient}
          />

          {/* Centered Metadata Line right below the floating hero title */}
          <View style={styles.headerOverlay}>
            <View style={styles.metaLine}>
              {averageScore > 0 && (
                <>
                  <Ionicons name="star" size={12} color={COLORS.accent} />
                  <Text style={styles.metaScore}>{(averageScore / 10).toFixed(1)}</Text>
                </>
              )}
              {averageScore > 0 && metaParts.length > 0 && (
                <Text style={styles.metaDot}>·</Text>
              )}
              {metaParts.length > 0 && (
                <Text style={styles.metaText} numberOfLines={1}>
                  {metaParts.join(' · ')}
                </Text>
              )}
            </View>
          </View>
        </View>

        {/* ── Primary Action Bar (Watch + Compact Icon Actions) ── */}
        <View style={[styles.actionRow, Platform.OS === 'web' && { maxWidth: 1080, width: '100%', alignSelf: 'center' }]}>
          {!isCurrentSeasonUpcoming && (
            <TouchableOpacity
              style={[styles.primaryPlayBtn, episodes.length === 0 && styles.primaryPlayBtnDisabled]}
              activeOpacity={0.85}
              disabled={episodes.length === 0}
              onPress={() => episodes.length > 0 && navigateToEpisode(episodes[0])}
            >
              <Ionicons name="play" size={17} color={COLORS.bgPrimary} />
              <Text style={styles.primaryPlayText}>
                {loadingEpisodes ? 'Yükleniyor...' : 'İzle'}
              </Text>
            </TouchableOpacity>
          )}

          <TouchableOpacity
            style={[styles.iconActionBtn, isFavorite && styles.iconActionBtnActive]}
            onPress={handleToggleFavorite}
            activeOpacity={0.75}
          >
            <Ionicons
              name={isFavorite ? 'heart' : 'heart-outline'}
              size={20}
              color={isFavorite ? COLORS.accent : COLORS.textPrimary}
            />
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.iconActionBtn}
            onPress={() => setIsListModalVisible(true)}
            activeOpacity={0.75}
          >
            <Ionicons name="add" size={22} color={COLORS.textPrimary} />
          </TouchableOpacity>
        </View>

        {/* ── Synopsis ────────────────────────────────── */}
        {description && (
          <View style={styles.section}>
            <Text
              style={styles.descriptionText}
              numberOfLines={showFullDescription ? undefined : 3}
            >
              {description}
            </Text>
            {description.length > 170 && (
              <TouchableOpacity
                onPress={() => setShowFullDescription(!showFullDescription)}
                hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
              >
                <Text style={styles.showMoreText}>
                  {showFullDescription ? 'Daha az' : 'Devamı'}
                </Text>
              </TouchableOpacity>
            )}
          </View>
        )}
        </>
        )}

        {/* ── Episodes & Clean Season Selector ────────── */}
        <View style={[styles.section, isDesktopWeb && { maxWidth: 1200, width: '100%', alignSelf: 'center', paddingHorizontal: 24 }]}>
          {((seasons && seasons.length > 1) || (relatedMoviesOvas && relatedMoviesOvas.length > 0)) && (() => {
            const activeSeasonIdx = (seasons || []).findIndex(
              s => s && (String(s._id) === String(activeMongoId) || String(s.anilist_id) === String(activeMongoId))
            );
            const activeMovieObj = (relatedMoviesOvas || []).find(
              m => m && (String(m._id) === String(activeMongoId) || String(m.anilist_id) === String(activeMongoId))
            );
            const isMovieSelected = Boolean(activeMovieObj);
            const tagLabel = isMovieSelected
              ? 'Film'
              : `Sezon ${activeSeasonIdx >= 0 ? activeSeasonIdx + 1 : (activeSeason?.season_number || 1)}`;
            const selectorTitle = isMovieSelected
              ? (activeMovieObj.title || activeLabel)
              : (activeSeason?.label || activeSeason?.title_english || activeSeason?.title_romaji || activeSeason?.title || activeLabel);
            const totalChoices = (seasons?.length || 0) + (relatedMoviesOvas?.length || 0);

            return (
              <TouchableOpacity
                style={styles.seasonDropdownBtn}
                activeOpacity={0.78}
                onPress={() => setIsSeasonModalVisible(true)}
              >
                <View style={styles.seasonDropdownTag}>
                  <Text style={styles.seasonDropdownTagText}>{tagLabel}</Text>
                </View>
                <Text style={styles.seasonDropdownTitle} numberOfLines={1}>
                  {selectorTitle}
                </Text>
                <View style={styles.seasonDropdownRight}>
                  <Text style={styles.seasonDropdownCount}>{totalChoices}</Text>
                  <Ionicons name="chevron-down" size={16} color={COLORS.textSecondary} />
                </View>
              </TouchableOpacity>
            );
          })()}

          <View style={styles.episodesHeaderRow}>
            <Text style={styles.sectionTitle}>
              {isCurrentSeasonUpcoming ? 'Yayın Bilgisi' : 'Bölümler'}
            </Text>
            {!isCurrentSeasonUpcoming && episodes.length > 0 && (
              <Text style={styles.episodesCountText}>
                {episodes.length}{totalEpisodesCount > episodes.length ? ` / ${totalEpisodesCount}` : ''}
              </Text>
            )}
          </View>

          {loadingEpisodes ? (
            <View style={styles.loadingContainer}>
              <ActivityIndicator size="large" color={COLORS.accent} />
              <Text style={styles.loadingText}>Bölümler yükleniyor...</Text>
            </View>
          ) : isCurrentSeasonUpcoming ? (
            <View style={styles.upcomingCard}>
              <View style={styles.upcomingHeader}>
                <View style={styles.upcomingBadge}>
                  <Ionicons name="calendar-outline" size={13} color="#00E5FF" />
                  <Text style={styles.upcomingBadgeText}>HENÜZ YAYINLANMADI</Text>
                </View>
                <View style={styles.upcomingBellCircle}>
                  <Ionicons name="notifications" size={18} color={COLORS.accent} />
                </View>
              </View>

              <Text style={styles.upcomingDateTitle}>
                {releaseDateStr && releaseDateStr !== 'Yakında' ? `${releaseDateStr} Tarihinde Çıkacak` : 'Yakında Çıkacak'}
              </Text>
              
              <Text style={styles.upcomingDescription}>
                Bu anime henüz vizyona girmedi veya yayınlanmadı. Favorilerine ekle, ilk bölüm çıktığında ve yeni bölümleri geldiğinde sana anında bildirim gönderelim!
              </Text>

              <TouchableOpacity
                style={[
                  styles.upcomingFavBtn,
                  isFavorite && styles.upcomingFavBtnActive
                ]}
                onPress={handleToggleFavorite}
                activeOpacity={0.8}
              >
                <Ionicons
                  name={isFavorite ? "heart" : "heart-outline"}
                  size={18}
                  color={isFavorite ? "#FFF" : "#000"}
                />
                <Text style={[
                  styles.upcomingFavBtnText,
                  isFavorite && styles.upcomingFavBtnTextActive
                ]}>
                  {isFavorite ? 'Favorilerinde (Bildirimler Açık)' : 'Favorile — Geldiğinde Bildirim Gönder'}
                </Text>
              </TouchableOpacity>
            </View>
          ) : episodes.length === 0 ? (
            <View style={styles.emptyContainer}>
              <Ionicons
                name={searchStatus === 'maintenance' ? 'construct-outline' : 'videocam-off-outline'}
                size={40}
                color={COLORS.textMuted}
              />
              <Text style={styles.emptyText}>
                {searchStatus === 'maintenance'
                  ? 'Kaynak sunucu şu an bakımda.'
                  : 'Bu sezon için henüz oynatılabilir bölüm bulunamadı.'}
              </Text>
            </View>
          ) : (
            <Animated.View style={{ opacity: fadeAnim }}>
              {episodes.map((ep, epIdx) => (
                <View key={ep._id || `ep-${ep.episode_number}-${epIdx}`}>
                  {renderEpisodeCard({ item: ep })}
                </View>
              ))}

              {/* ── Kademeli Bölüm Yükleme Göstergesi & Butonu ── */}
              {loadingMoreEpisodes ? (
                <View style={styles.loadingMoreBox}>
                  <ActivityIndicator size="small" color={COLORS.accent} />
                  <Text style={styles.loadingMoreText}>Sonraki 50 bölüm taranıyor ve yükleniyor...</Text>
                </View>
              ) : hasMoreEpisodes ? (
                <TouchableOpacity
                  style={styles.loadMoreBtn}
                  onPress={handleLoadMoreEpisodes}
                  activeOpacity={0.8}
                >
                  <Ionicons name="arrow-down-circle-outline" size={18} color={COLORS.accent} />
                  <Text style={styles.loadMoreBtnText}>Daha Fazla Bölüm Yükle (+50)</Text>
                </TouchableOpacity>
              ) : episodes.length > 50 ? (
                <View style={styles.allEpisodesLoadedBox}>
                  <Ionicons name="checkmark-done-circle-outline" size={16} color={COLORS.textMuted} />
                  <Text style={styles.allEpisodesLoadedText}>
                    Tüm bölümler listelendi ({episodes.length} / {totalEpisodesCount || episodes.length})
                  </Text>
                </View>
              ) : null}
            </Animated.View>
          )}
        </View>

        {/* Bottom spacing */}
        <View style={{ height: 40 }} />
      </Animated.ScrollView>

      {/* ── Season & Movie Picker Bottom Sheet ───────── */}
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
            <View style={styles.seasonSheetHandle} />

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

            <ScrollView
              showsVerticalScrollIndicator={false}
              contentContainerStyle={styles.seasonSheetList}
            >
              {(seasons || []).map((season, index) => {
                if (!season) return null;
                const isActive = Boolean(
                  season._id &&
                  (String(season._id) === String(activeMongoId) ||
                    String(season.anilist_id) === String(activeMongoId))
                );
                const sTitle =
                  season.label ||
                  season.title_english ||
                  season.title_romaji ||
                  season.title ||
                  `Sezon ${season.season_number || index + 1}`;
                const sThumb = season.cover_image || season.coverImage || coverImage;
                const sYear = season.startDate?.year || season.seasonYear || null;
                const sEps = season.episodes || season.node?.episodes || null;
                const metaItems = [`Sezon ${index + 1}`];
                if (sYear) metaItems.push(String(sYear));
                if (sEps > 0) metaItems.push(`${sEps} Bölüm`);

                return (
                  <TouchableOpacity
                    key={season._id || `season-${index}`}
                    style={[styles.seasonSheetRow, isActive && styles.seasonSheetRowActive]}
                    activeOpacity={0.78}
                    onPress={() => {
                      setIsSeasonModalVisible(false);
                      if (season._id && !isActive) {
                        handleSeasonSelect(season._id);
                      }
                    }}
                  >
                    {sThumb ? (
                      <Image source={{ uri: sThumb }} style={styles.seasonSheetThumb} contentFit="cover" />
                    ) : (
                      <View style={[styles.seasonSheetThumb, styles.seasonSheetThumbPlaceholder]}>
                        <Text style={styles.seasonSheetThumbNum}>{index + 1}</Text>
                      </View>
                    )}

                    <View style={styles.seasonSheetInfo}>
                      <Text
                        style={[styles.seasonSheetName, isActive && styles.seasonSheetNameActive]}
                        numberOfLines={2}
                      >
                        {sTitle}
                      </Text>
                      <Text style={styles.seasonSheetMeta} numberOfLines={1}>
                        {metaItems.join(' · ')}
                      </Text>
                    </View>

                    {isActive && (
                      <Ionicons name="checkmark-circle" size={20} color={COLORS.textPrimary} />
                    )}
                  </TouchableOpacity>
                );
              })}

              {relatedMoviesOvas && relatedMoviesOvas.length > 0 && (
                <>
                  <Text style={styles.seasonSheetGroupLabel}>Filmler</Text>
                  {relatedMoviesOvas.map((movie, idx) => {
                    if (!movie) return null;
                    const isActive = Boolean(
                      movie._id &&
                      (String(movie._id) === String(activeMongoId) ||
                        String(movie.anilist_id) === String(activeMongoId))
                    );
                    const mThumb = movie.cover_image || movie.coverImage || coverImage;
                    const mYear = movie.node?.startDate?.year || movie.node?.seasonYear || null;

                    return (
                      <TouchableOpacity
                        key={movie._id || `movie-${idx}`}
                        style={[styles.seasonSheetRow, isActive && styles.seasonSheetRowActive]}
                        activeOpacity={0.78}
                        onPress={() => {
                          setIsSeasonModalVisible(false);
                          if (movie._id && !isActive) {
                            handleSeasonSelect(movie._id);
                          }
                        }}
                      >
                        {mThumb ? (
                          <Image source={{ uri: mThumb }} style={styles.seasonSheetThumb} contentFit="cover" />
                        ) : (
                          <View style={[styles.seasonSheetThumb, styles.seasonSheetThumbPlaceholder]}>
                            <Ionicons name="film-outline" size={18} color={COLORS.textMuted} />
                          </View>
                        )}

                        <View style={styles.seasonSheetInfo}>
                          <Text
                            style={[styles.seasonSheetName, isActive && styles.seasonSheetNameActive]}
                            numberOfLines={2}
                          >
                            {movie.title}
                          </Text>
                          <Text style={styles.seasonSheetMeta} numberOfLines={1}>
                            {mYear ? `Film · ${mYear}` : 'Film'}
                          </Text>
                        </View>

                        {isActive && (
                          <Ionicons name="checkmark-circle" size={20} color={COLORS.textPrimary} />
                        )}
                      </TouchableOpacity>
                    );
                  })}
                </>
              )}
            </ScrollView>
          </TouchableOpacity>
        </TouchableOpacity>
      </Modal>

      {/* ── Custom List Modal ─────────────────────────── */}
      <Modal
        visible={isListModalVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setIsListModalVisible(false)}
      >
        <TouchableOpacity
          style={styles.modalOverlay}
          activeOpacity={1}
          onPress={() => setIsListModalVisible(false)}
        >
          <View style={styles.modalContent}>
            <Text style={styles.modalTitle}>Listeye Ekle</Text>
            {customLists.length === 0 ? (
              <Text style={styles.modalEmptyText}>Henüz bir liste oluşturmadınız.</Text>
            ) : (
              customLists.map((list) => {
                const activeStr = String(activeMongoId || '');
                const aniStr = activeHeroAniListId ? String(activeHeroAniListId) : null;
                const isInList = list.animes?.some(a => {
                  const aid = String(a?._id || a || '');
                  const aAni = a?.anilist_id ? String(a.anilist_id) : null;
                  return aid === activeStr || (aAni && (aAni === activeStr || (aniStr && aAni === aniStr)));
                });
                return (
                  <TouchableOpacity
                    key={list._id}
                    style={styles.modalListItem}
                    onPress={() => handleToggleAnimeInList(list._id)}
                  >
                    <Ionicons
                      name={isInList ? 'checkbox' : 'square-outline'}
                      size={22}
                      color={isInList ? COLORS.accent : COLORS.textSecondary}
                    />
                    <Text style={styles.modalListText}>{list.name}</Text>
                  </TouchableOpacity>
                );
              })
            )}
          </View>
        </TouchableOpacity>
      </Modal>

      {/* ── Foreground Bot Protection Modal disabled permanently ── */}
      {false && WebView && (
        <Modal
          visible={false}
          transparent={false}
          animationType="slide"
          onRequestClose={() => setIsChallengeModalVisible(false)}
        >
          <SafeAreaView style={{ flex: 1, backgroundColor: '#0D1117' }}>
            <View style={styles.challengeModalHeader}>
              <TouchableOpacity
                onPress={() => setIsChallengeModalVisible(false)}
                style={styles.challengeCloseBtn}
              >
                <Ionicons name="close" size={24} color="#FFF" />
              </TouchableOpacity>
              <Text style={styles.challengeModalTitle}>Bot Koruması</Text>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <TouchableOpacity
                  onPress={() => {
                    addLog('⚡ [MANUEL ÇÖZÜCÜ] Bot çözücü zorla tetiklendi!', 'info');
                    webViewRef.current?.injectJavaScript(activeHeartbeatJs);
                  }}
                  style={[styles.challengeDoneBtn, { backgroundColor: '#00E5FF' }]}
                >
                  <Text style={[styles.challengeDoneBtnText, { color: '#000' }]}>⚡ Çöz</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => {
                    addLog('🔄 [WEBVIEW] Sayfa yeniden yükleniyor...', 'info');
                    webViewRef.current?.reload();
                  }}
                  style={styles.challengeDoneBtn}
                >
                  <Text style={styles.challengeDoneBtnText}>Yenile</Text>
                </TouchableOpacity>
              </View>
            </View>

            {/* ── Canlı Bot & Çözücü Günlüğü (Log Konsolu) ── */}
            <View style={styles.modalLogContainer}>
              <TouchableOpacity 
                style={styles.modalLogHeader} 
                onPress={() => setIsLogExpanded(prev => !prev)}
                activeOpacity={0.7}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <View style={[styles.logStatusDot, { backgroundColor: logs.some(l => l.type === 'error') ? '#FF5555' : (logs.some(l => l.type === 'success') ? '#50FA7B' : '#00E5FF') }]} />
                  <Text style={styles.modalLogTitle}>⚡ Canlı Bot Log Konsolu ({logs.length})</Text>
                </View>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                  <TouchableOpacity 
                    onPress={() => setLogs([])} 
                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                  >
                    <Text style={{ color: '#FF79C6', fontSize: 11 }}>Temizle</Text>
                  </TouchableOpacity>
                  <Ionicons name={isLogExpanded ? 'chevron-up' : 'chevron-down'} size={16} color="#00E5FF" />
                </View>
              </TouchableOpacity>
              {isLogExpanded && (
                <ScrollView 
                  style={styles.modalLogList} 
                  contentContainerStyle={{ padding: 6 }}
                  nestedScrollEnabled={true}
                >
                  {logs.length === 0 ? (
                    <Text style={styles.emptyLogText}>Henüz log kaydı yok. Sayfa bekleniyor...</Text>
                  ) : (
                    logs.slice(0, 40).map((logItem) => (
                      <View key={logItem.id} style={styles.logRow}>
                        <Text style={styles.logTime}>[{logItem.time}]</Text>
                        <Text style={[
                          styles.logText,
                          logItem.type === 'success' && { color: '#50FA7B' },
                          logItem.type === 'warn' && { color: '#FFB86C' },
                          logItem.type === 'error' && { color: '#FF5555' },
                          logItem.type === 'info' && { color: '#8BE9FD' },
                        ]}>
                          {logItem.message}
                        </Text>
                      </View>
                    ))
                  )}
                </ScrollView>
              )}
            </View>

            <WebView
              ref={webViewRef}
              source={{ uri: challengeUrl || (() => {
                const ct = anime?.title_romaji || anime?.title_english || getCleanSearchQuery(anime?.title || initialTitle || 'anime');
                return `${BASE_URL}/katalog?q=${encodeURIComponent(ct)}`;
              })() }}
              style={{ flex: 1 }}
              userAgent="Mozilla/5.0 (Linux; Android 14; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/132.0.0.0 Mobile Safari/537.36"
              sharedCookiesEnabled={true}
              thirdPartyCookiesEnabled={true}
              javaScriptEnabled={true}
              domStorageEnabled={true}
              javaScriptCanOpenWindowsAutomatically={true}
              setSupportMultipleWindows={false}
              androidLayerType="hardware"
              mixedContentMode="always"
              injectedJavaScriptBeforeContentLoaded={activeHeartbeatJs}
              injectedJavaScript={activeHeartbeatJs}
              onLoadStart={() => {
                webViewRef.current?.injectJavaScript(activeHeartbeatJs);
              }}
              onLoadProgress={({ nativeEvent }) => {
                if (nativeEvent.progress > 0.3) {
                  webViewRef.current?.injectJavaScript(activeHeartbeatJs);
                }
              }}
              onLoadEnd={() => {
                webViewRef.current?.injectJavaScript(activeHeartbeatJs);
              }}
              onMessage={(event) => {
                try {
                  const data = JSON.parse(event.nativeEvent.data);
                  if (data.type === 'log') {
                    addLog(data.message, 'info');
                  } else if (data.type === 'network_challenge_detected') {
                    addLog(`🛡️ Bot koruma kontrolü: ${data.questionText}`, 'warn');
                  } else if (data.type === 'captcha_detected') {
                    addLog('🛡️ Bot koruması algılandı, doğrudan HTTP API ile çözülüyor...', 'warn');
                  } else if (data.type === 'captcha_solved') {
                    addLog(`🎉 Doğru görsel HTTP isteğiyle onaylandı! (Hash: ${data.hash ? data.hash.substring(0, 8) : ''}...)`, 'success');
                  } else if (data.type === 'candidates_extracted' && Array.isArray(data.candidates) && data.candidates.length > 0) {
                    // ARAMA SONUÇLARINI LİSTELEME — DOĞRUDAN İLK SONUCUN LİNKİNE GİT!
                    // KESİNLİKLE SPECIAL / OVA ADAYLARINI ELİYORUZ!
                    const currentSeason = (seasons && seasons.find(s => s && String(s._id) === String(activeMongoId))) || (seasons && seasons[0]) || null;
                    const currentAnimeData = anime || passedAnime;
                    const isTvOrMovie = (!currentAnimeData?.format || ['TV', 'ONA', 'MOVIE'].includes(String(currentAnimeData.format).toUpperCase()));
                    // Sadece gerçek tranimeizle /anime/ linklerini kabul et (reklamları ve /takvim linklerini kesinlikle reddet)
                    const safeOnly = data.candidates.filter(c => c && c.url && /^https?:\/\/[^/]*tranimeizle[^/]*\/anime\/[^/?#]+/i.test(c.url));
                    const validCandidates = safeOnly.filter(c => !isSpecial(c));
                    const pool = isTvOrMovie ? validCandidates : (validCandidates.length > 0 ? validCandidates : safeOnly);
                    if (pool.length === 0) return;
                    data.candidates = pool;
                    addLog(`🔍 WebView arama sonucu: ${data.candidates.length} aday bulundu, ilk sonuca gidiliyor...`, 'info');
                    allCandidatesRef.current = data.candidates;
                    const rawCandidateTargetT = currentSeason?.title || currentSeason?.label || currentAnimeData?.title_romaji || currentAnimeData?.title || initialTitle;
                    const seasonNum = currentSeason?.season_number || detectSeasonNumber(rawCandidateTargetT, 1);
                    const partNum = currentSeason?.part_number || detectPartNumber(rawCandidateTargetT, 1);
                    const isFinal = Boolean(currentSeason?.is_final || /(?:final\s*(?:season|sezon)|the\s*final|son\s*sezon|\(final\))/i.test(rawCandidateTargetT));

                    const animeMatchingPayload = {
                      anilist_id: currentSeason?.anilist_id || currentSeason?.node?.id || currentAnimeData?.anilist_id || currentAnimeData?.id || null,
                      idMal: currentSeason?.idMal || currentSeason?.mal_id || currentSeason?.node?.idMal || currentAnimeData?.idMal || currentAnimeData?.mal_id || null,
                      startYear: currentSeason?.startDate?.year || currentSeason?.seasonYear || currentAnimeData?.startDate?.year || currentAnimeData?.startYear || currentAnimeData?.seasonYear || null,
                      title_romaji: currentSeason?.title_romaji || currentSeason?.node?.title_romaji || currentAnimeData?.title_romaji || currentAnimeData?.titleRomaji || '',
                      title_english: currentSeason?.title_english || currentSeason?.node?.title_english || currentAnimeData?.title_english || currentAnimeData?.titleEnglish || '',
                      title: currentSeason?.title || currentSeason?.label || currentAnimeData?.title || initialTitle || '',
                      season_title: currentSeason?.title || currentSeason?.label || '',
                      franchise_title: currentAnimeData?.title_romaji || currentAnimeData?.title || '',
                      parent_title: currentAnimeData?.title_romaji || currentAnimeData?.title || '',
                      orijinal_ad: currentSeason?.node?.orijinal_ad || currentAnimeData?.orijinal_ad || '',
                      synonyms: [
                        ...(currentSeason?.node?.synonyms || []),
                        ...(currentAnimeData?.synonyms || [])
                      ],
                      format: currentAnimeData?.format || 'TV',
                      part_number: partNum,
                      is_final: isFinal
                    };

                    // Otomatik sezon butonları (eğer mevcut sezon listesi 1 veya boşsa)
                    if (!seasons || seasons.length <= 1) {
                      const derived = extractSeasonsFromCandidates(data.candidates, activeMongoId);
                      if (derived.length > 1) {
                        setSeasons(derived);
                        const matchActive = derived.find(s => s.season_number === seasonNum) || derived[0];
                        if (matchActive && matchActive._id) {
                          setActiveMongoId(matchActive._id);
                        }
                      }
                    }

                    let targetUrl = (data.verifiedById && data.chosen?.url) ? data.chosen.url : matchCandidateForSeason(data.candidates, seasonNum, animeMatchingPayload);
                    if (!targetUrl && data.chosen && data.targetSeason === seasonNum && (!data.targetPart || data.targetPart === partNum)) {
                      targetUrl = data.chosen.url;
                    }
                    if (!targetUrl && seasonNum === 1 && partNum === 1 && Array.isArray(data.candidates)) {
                      const validS1Cand = data.candidates.find(c =>
                        !isSpecial(c) &&
                        !isMovie(c) &&
                        detectCandidateSeason(c.title, c.url) === 1 &&
                        detectPartNumber(c.title || c.url, 1) === 1
                      );
                      if (validS1Cand) {
                        targetUrl = validS1Cand.url;
                      }
                    }

                    if (targetUrl) {
                      const target = targetUrl.startsWith('http') ? targetUrl : `${BASE_URL}${targetUrl.startsWith('/') ? '' : '/'}${targetUrl}`;
                      if (!/^https?:\/\/[^/]*tranimeizle[^/]*\/anime\/[^/?#]+/i.test(target)) {
                        addLog(`🚫 Geçersiz/dış yönlendirme engellendi: ${target}`, 'warn');
                        return;
                      }
                      addLog(`🎯 [DOĞRU SEZONA GİDİLİYOR] Sezon ${seasonNum}${partNum > 1 ? ` (${partNum}. Kısım)` : ''} ➔ ${target}`, 'info');
                      setSelectedCandidateUrl(target);
                      setChallengeUrl(target);

                      // WebView'ı anime detay sayfasına yönlendir — bölümleri oradan çıkarsın!
                      if (webViewRef.current) {
                        webViewRef.current.injectJavaScript(`if (window.location.pathname.indexOf('/katalog') !== -1 || window.location.pathname.indexOf('/arama') !== -1 || window.location.href.indexOf('/katalog') !== -1 || window.location.href.indexOf('/arama') !== -1) { window.location.replace("${target}"); } true;`);
                      }
                    } else {
                      const retryAttempts = hasRetriedSeasonSearchRef.current[activeMongoId] || 0;
                      if ((seasonNum > 1 || partNum > 1 || isFinal || synonymsForJs.length > 0) && webViewRef.current && retryAttempts < 2) {
                        hasRetriedSeasonSearchRef.current[activeMongoId] = retryAttempts + 1;
                        addLog(`⚠️ [SEZON BULUNAMADI] Sezon ${seasonNum}${partNum > 1 ? ` (${partNum}. Kısım)` : ''} için ilk aramada aday bulunamadı. Alternatif arama yapılıyor...`, 'warn');
                        
                        let retryQuery = '';
                        const isNamedRetry = !hasExplicitSeasonNumber(currentSeason?.title || currentSeason?.label) && seasonNum > 1;
                        if (retryAttempts === 0) {
                          retryQuery = titleEnglishForJs || franchiseTitleForJs || targetTitleForJs;
                        } else if (retryAttempts === 1) {
                          if (isNamedRetry) {
                            retryQuery = franchiseTitleForJs || getFranchiseBaseTitle(currentAnimeData?.title_romaji || currentAnimeData?.title || '');
                          } else if (synonymsForJs.length > 0) {
                            retryQuery = getCleanSearchQuery(synonymsForJs[0]) || franchiseTitleForJs;
                          } else {
                            retryQuery = franchiseTitleForJs || targetTitleForJs;
                          }
                        }

                        if (retryQuery) {
                          const retryUrl = `${BASE_URL}/katalog?q=${encodeURIComponent(retryQuery)}`;
                          addLog(`🔄 [KATALOG ARAMA YENİLENİYOR] Alternatif arama yapılıyor: ${retryUrl}`, 'info');
                          setSelectedCandidateUrl(retryUrl);
                          setChallengeUrl(retryUrl);
                          webViewRef.current.injectJavaScript(`window.location.replace("${retryUrl}"); true;`);
                        }
                      } else {
                        if (!hasRetriedSeasonSearchRef.current[activeMongoId + '_stopped']) {
                          hasRetriedSeasonSearchRef.current[activeMongoId + '_stopped'] = true;
                          addLog(`⚠️ Sezon ${seasonNum}${partNum > 1 ? ` (${partNum}. Kısım)` : ''} için sitede uygun bölüm/sayfa bulunamadı.`, 'warn');
                          setLoadingEpisodes(false);
                        }
                      }
                    }
                  } else if (data.type === 'episodes_extracted' && Array.isArray(data.episodes) && data.episodes.length > 0) {
                    addLog(`🎉 WebView köprüsü üzerinden ${data.episodes.length} adet bölüm başarıyla çıkarıldı!`, 'success');
                    const currentSeason = (seasons && seasons.find(s => s && String(s._id) === String(activeMongoId))) || (seasons && seasons[0]) || null;
                    const currentAnimeData = anime || passedAnime;
                    const targetTotal = getReleasedEpisodeCount(currentSeason) || 
                                        getReleasedEpisodeCount(currentAnimeData) || data.total || 0;
                    const targetTitle = currentSeason?.title || currentAnimeData?.title_romaji || currentAnimeData?.title || initialTitle || '';
                    const thumb = currentAnimeData?.banner_image || currentAnimeData?.cover_image || '';
                    const targetFormat = currentAnimeData?.format || 'TV';
                    const allRealPool = (Array.isArray(data.allEpisodes) && data.allEpisodes.length > 0) ? data.allEpisodes : data.episodes;
                    const effectiveTotal = data.fromApi ? (allRealPool.length || data.total || data.episodes.length) : (targetTotal || data.total || data.episodes.length);
                    let rawExtracted = data.episodes;
                    if (!data.fromApi && effectiveTotal > rawExtracted.length && rawExtracted.length > 0) {
                      rawExtracted = completeMissingEpisodes(rawExtracted, effectiveTotal, targetTitle, thumb, 50);
                    } else if (rawExtracted.length > 50) {
                      rawExtracted = rawExtracted.slice(0, 50);
                    }
                    let formatted = formatAndFilterEpisodes(rawExtracted, activeMongoId, effectiveTotal, targetTitle, thumb, targetFormat);

                    if (!formatted || formatted.length === 0) {
                      // Güvenli Kurtarma Fallback'i: Eğer tümü filtrelendiyse bile rawExtracted'i temel formatla kullan
                      formatted = (rawExtracted || [])
                        .map(e => {
                          const epMeta = (episodeMetadataRef.current[activeMongoId] || {})[e.number];
                          const epTitle = epMeta?.title 
                            ? (targetFormat === 'MOVIE' ? epMeta.title : `${e.number}. Bölüm - ${epMeta.title}`) 
                            : (targetFormat === 'MOVIE' ? (targetTitle || 'Film') : `${e.number}. Bölüm`);
                          return {
                            _id: `${activeMongoId || 'ep'}_${e.number}`,
                            episode_number: e.number,
                            episode_title: epTitle,
                            url: e.url,
                            thumbnail: epMeta?.thumbnail || e.thumbnail || thumb || null,
                            release_date: e.release_date || null
                          };
                        });
                    }

                    setEpisodes(formatted);
                    setTotalEpisodesCount(effectiveTotal);
                    setHasMoreEpisodes(effectiveTotal > formatted.length);
                    episodePaginationRef.current = {
                      overviewUrl: data.url || challengeUrl || selectedCandidateUrl,
                      paginationLinks: [],
                      targetTotal: effectiveTotal,
                      animeTitle: targetTitle,
                      targetFormat,
                      defaultThumb: thumb,
                      currentLimit: formatted.length,
                      rawPool: allRealPool
                    };
                    setLoadingEpisodes(false);
                    setIsChallengeModalVisible(false);
                    seasonCacheRef.current[activeMongoId] = {
                      anime: currentAnimeData,
                      episodes: formatted,
                      selectedCandidateUrl: challengeUrl || selectedCandidateUrl,
                      totalCount: effectiveTotal
                    };
                    addLog(`✅ [BAŞARILI] İlk ${formatted.length} bölüm listelendi!${effectiveTotal > formatted.length ? ` (Toplam: ${effectiveTotal})` : ''}`, 'success');

                    // WebView üzerinden çıkarılan bölümleri de arka planda MongoDB'ye kaydet
                    const webAniId = currentSeason?.anilist_id || currentSeason?.node?.id || currentAnimeData?.anilist_id || currentAnimeData?.id || null;
                    const webOverviewUrl = data.url || challengeUrl || selectedCandidateUrl || '';
                    if (webAniId && allRealPool.length > 0) {
                      syncAnimeCacheApi({
                        anilist_id: webAniId,
                        anime_title: targetTitle,
                        title_romaji: currentSeason?.title_romaji || currentAnimeData?.title_romaji || undefined,
                        title_english: currentSeason?.title_english || currentAnimeData?.title_english || undefined,
                        tranimeizle_url: webOverviewUrl || undefined,
                        format: targetFormat,
                        status: currentSeason?.status || currentAnimeData?.status || undefined,
                        cover_image: currentAnimeData?.cover_image || currentAnimeData?.coverImage || undefined,
                        banner_image: currentAnimeData?.banner_image || currentAnimeData?.bannerImage || undefined,
                        genres: currentAnimeData?.genres || [],
                        episodes: allRealPool.map(e => ({
                          number: e.number || e.episode_number,
                          title: e.title || e.episode_title || `${e.number || e.episode_number}. Bölüm`,
                          url: e.url || '',
                          thumbnail: e.thumbnail || null,
                          release_date: e.release_date || null,
                        })),
                      }).catch(() => {});
                    }
                  } else if (data.type === 'resolved') {
                    addLog('🎉 Doğrulama başarılı!', 'success');
                  }
                } catch(e) {}
              }}
              onShouldStartLoadWithRequest={(request) => {
                if (shouldBlockNetworkRequest(request.url)) {
                  return false;
                }
                return true;
              }}
              onNavigationStateChange={(navState) => {
                addLog(`🌐 [WEBVIEW] URL: ${navState.url}`, 'info');
                if (navState.title && !navState.title.includes('Doğrulama') && !navState.title.includes('Just a moment')) {
                  addLog(`✅ [WEBVIEW] Sayfa: "${navState.title}"`, 'success');
                }
                webViewRef.current?.injectJavaScript(activeHeartbeatJs);
              }}
            />
          </SafeAreaView>
        </Modal>
      )}

      {/* ── Bölümler JSON İnceleme Modalı ── */}
      <Modal
        visible={isJsonModalVisible}
        transparent={false}
        animationType="slide"
        onRequestClose={() => setIsJsonModalVisible(false)}
      >
        <SafeAreaView style={{ flex: 1, backgroundColor: '#0D1117' }}>
          <View style={styles.challengeModalHeader}>
            <TouchableOpacity
              onPress={() => setIsJsonModalVisible(false)}
              style={styles.challengeCloseBtn}
            >
              <Ionicons name="close" size={24} color="#FFF" />
            </TouchableOpacity>
            <Text style={[styles.challengeModalTitle, { flex: 1 }]}>Bölümler JSON ({episodes.length})</Text>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <TouchableOpacity
                onPress={handleCopyJson}
                style={[
                  styles.challengeDoneBtn,
                  { 
                    backgroundColor: isJsonCopied ? '#50FA7B' : 'rgba(0, 229, 255, 0.2)',
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 4,
                    paddingHorizontal: 10
                  }
                ]}
              >
                <Ionicons name={isJsonCopied ? "checkmark" : "copy-outline"} size={13} color={isJsonCopied ? "#000" : "#00E5FF"} />
                <Text style={[styles.challengeDoneBtnText, { color: isJsonCopied ? "#000" : "#00E5FF" }]}>
                  {isJsonCopied ? 'Kopyalandı' : 'Kopyala'}
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={handleShareJson}
                style={[styles.challengeDoneBtn, { backgroundColor: 'rgba(255, 255, 255, 0.12)', paddingHorizontal: 8 }]}
              >
                <Ionicons name="share-social-outline" size={14} color="#FFF" />
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => {
                  console.log('=== EXTRACTED_EPISODES_JSON ===\n' + JSON.stringify(episodes, null, 2));
                  addLog('📋 JSON konsola ve terminale yazdırıldı!', 'info');
                }}
                style={styles.challengeDoneBtn}
              >
                <Text style={styles.challengeDoneBtnText}>Log'a Bas</Text>
              </TouchableOpacity>
            </View>
          </View>
          <ScrollView style={{ flex: 1, padding: 12, backgroundColor: '#090D13' }}>
            <TextInput
              multiline
              editable={false}
              value={JSON.stringify(episodes, null, 2)}
              style={{
                color: '#50FA7B',
                fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
                fontSize: 11,
                lineHeight: 16
              }}
            />
          </ScrollView>
        </SafeAreaView>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  jsonBadgeBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(0, 229, 255, 0.1)',
    borderWidth: 1,
    borderColor: '#00E5FF',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: BORDER_RADIUS.sm,
  },
  jsonBadgeBtnText: {
    color: '#00E5FF',
    fontSize: 11,
    fontWeight: FONT_WEIGHTS.bold,
  },
  screen: {
    flex: 1,
    backgroundColor: COLORS.bgPrimary,
  },
  scrollView: {
    flex: 1,
  },
  desktopHeroOuter: {
    width: '100%',
    maxWidth: 1200,
    alignSelf: 'center',
    paddingHorizontal: 24,
    paddingTop: 72,
    paddingBottom: 12,
  },
  desktopHeroCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 28,
    padding: 28,
    borderRadius: 18,
    overflow: 'hidden',
    backgroundColor: '#121216',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
    position: 'relative',
  },
  desktopHeroBackdrop: {
    ...StyleSheet.absoluteFillObject,
    opacity: 0.28,
  },
  desktopDetailPoster: {
    width: 210,
    height: 300,
    borderRadius: 14,
    backgroundColor: COLORS.bgCard,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.14)',
    zIndex: 2,
  },
  desktopDetailInfo: {
    flex: 1,
    minWidth: 0,
    zIndex: 2,
  },
  desktopDetailTitle: {
    color: COLORS.textPrimary,
    fontSize: 28,
    fontWeight: '800',
    letterSpacing: -0.5,
    lineHeight: 34,
  },
  centerContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  errorText: {
    color: COLORS.textMuted,
    fontSize: FONT_SIZES.body,
  },

  // ── Full-Bleed Crisp Hero ───────────────────────
  bannerContainer: {
    height: HERO_HEIGHT,
    position: 'relative',
  },
  bannerImage: {
    width: SCREEN_WIDTH,
    height: HERO_HEIGHT,
    position: 'absolute',
    top: 0,
  },
  bannerPlaceholder: {
    backgroundColor: COLORS.bgSecondary,
  },
  bannerGradient: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    height: HERO_HEIGHT,
  },
  stickyHeaderBar: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    backgroundColor: 'rgba(10, 10, 12, 0.94)',
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: COLORS.border,
    zIndex: 20,
  },
  floatingLogoLayer: {
    position: 'absolute',
    left: 18,
    right: 18,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 25,
  },
  backButton: {
    position: 'absolute',
    top: SPACING.md,
    left: SPACING.lg,
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: 'rgba(14, 14, 18, 0.72)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.14)',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 30,
  },
  headerOverlay: {
    position: 'absolute',
    bottom: 14,
    left: SPACING.xl,
    right: SPACING.xl,
    alignItems: 'center',
  },

  // ── Big Modern Centered Title & Single-Line Meta ─
  mainTitle: {
    color: COLORS.textPrimary,
    fontSize: 36,
    fontWeight: FONT_WEIGHTS.heavy,
    lineHeight: 40,
    letterSpacing: -0.9,
    textAlign: 'center',
  },
  metaLine: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  metaScore: {
    color: COLORS.textPrimary,
    fontSize: 13,
    fontWeight: FONT_WEIGHTS.bold,
  },
  metaDot: {
    color: COLORS.textMuted,
    fontSize: 13,
  },
  metaText: {
    color: COLORS.textSecondary,
    fontSize: 13,
    fontWeight: FONT_WEIGHTS.medium,
    flexShrink: 1,
  },

  // ── Action Bar ──────────────────────────────────
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: SPACING.xl,
    paddingTop: SPACING.sm,
    paddingBottom: SPACING.lg,
    gap: 10,
  },
  primaryPlayBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: COLORS.textPrimary,
    height: 44,
    borderRadius: BORDER_RADIUS.pill,
  },
  primaryPlayBtnDisabled: {
    opacity: 0.45,
  },
  primaryPlayText: {
    color: COLORS.bgPrimary,
    fontSize: 15,
    fontWeight: FONT_WEIGHTS.bold,
    letterSpacing: 0.1,
  },
  iconActionBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: COLORS.bgSecondary,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconActionBtnActive: {
    backgroundColor: COLORS.accentGlowSubtle,
    borderColor: COLORS.borderAccent,
  },

  // ── Sections & Synopsis ─────────────────────────
  section: {
    paddingHorizontal: SPACING.xl,
    marginBottom: SPACING.xl,
  },
  sectionTitle: {
    color: COLORS.textPrimary,
    fontSize: 17,
    fontWeight: FONT_WEIGHTS.bold,
    letterSpacing: -0.3,
    marginBottom: SPACING.md,
  },
  episodesHeaderRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    marginBottom: SPACING.sm,
  },
  episodesCountText: {
    color: COLORS.textMuted,
    fontSize: 13,
    fontWeight: FONT_WEIGHTS.semibold,
  },
  descriptionText: {
    color: COLORS.textSecondary,
    fontSize: 13.5,
    lineHeight: 20,
  },
  showMoreText: {
    color: COLORS.textPrimary,
    fontSize: 13,
    fontWeight: FONT_WEIGHTS.semibold,
    marginTop: 6,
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
    marginBottom: SPACING.lg,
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
    fontSize: 14,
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
  seasonSheetHandle: {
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
  seasonSheetGroupLabel: {
    color: COLORS.textMuted,
    fontSize: 12,
    fontWeight: FONT_WEIGHTS.semibold,
    marginTop: 10,
    marginBottom: 2,
    paddingHorizontal: 4,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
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

  // ── Episodes (Flat Minimalist Rows) ─────────────
  loadingContainer: {
    alignItems: 'center',
    paddingVertical: SPACING.xxxl,
    gap: SPACING.md,
  },
  loadingText: {
    color: COLORS.textSecondary,
    fontSize: FONT_SIZES.body,
  },
  emptyContainer: {
    alignItems: 'center',
    paddingVertical: SPACING.xxxl,
    gap: SPACING.md,
  },
  emptyText: {
    color: COLORS.textMuted,
    fontSize: FONT_SIZES.body,
  },
  episodeCard: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: COLORS.divider,
    gap: 12,
  },
  episodeThumbnailContainer: {
    width: 112,
    height: 64,
    borderRadius: 9,
    overflow: 'hidden',
    backgroundColor: COLORS.bgCard,
    position: 'relative',
  },
  episodeThumbnail: {
    width: '100%',
    height: '100%',
  },
  episodeThumbNumberBadge: {
    position: 'absolute',
    bottom: 4,
    left: 5,
    backgroundColor: 'rgba(10, 10, 12, 0.78)',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  episodeThumbNumberText: {
    color: COLORS.textPrimary,
    fontSize: 10,
    fontWeight: FONT_WEIGHTS.bold,
  },
  episodeDateText: {
    color: COLORS.textMuted,
    fontSize: 12,
    marginTop: 3,
  },
  episodeNumberBadge: {
    width: 44,
    height: 44,
    borderRadius: 10,
    backgroundColor: COLORS.bgSecondary,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  episodeNumberText: {
    color: COLORS.textPrimary,
    fontSize: 15,
    fontWeight: FONT_WEIGHTS.bold,
  },
  episodeInfo: {
    flex: 1,
  },
  episodeTitle: {
    color: COLORS.textPrimary,
    fontSize: 14,
    fontWeight: FONT_WEIGHTS.semibold,
    lineHeight: 19,
  },
  loadingMoreBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: SPACING.md,
    backgroundColor: 'rgba(244, 63, 94, 0.08)',
    borderRadius: BORDER_RADIUS.md,
    marginVertical: SPACING.md,
    gap: SPACING.sm,
    borderWidth: 1,
    borderColor: 'rgba(244, 63, 94, 0.25)',
  },
  loadingMoreText: {
    color: COLORS.textPrimary,
    fontSize: FONT_SIZES.small,
    fontWeight: FONT_WEIGHTS.medium,
  },
  loadMoreBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 14,
    backgroundColor: 'rgba(244, 63, 94, 0.12)',
    borderRadius: BORDER_RADIUS.md,
    marginVertical: SPACING.md,
    gap: SPACING.sm,
    borderWidth: 1,
    borderColor: 'rgba(244, 63, 94, 0.35)',
  },
  loadMoreBtnText: {
    color: COLORS.accent,
    fontSize: FONT_SIZES.body,
    fontWeight: FONT_WEIGHTS.bold,
  },
  allEpisodesLoadedBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: SPACING.md,
    marginTop: SPACING.sm,
    gap: 6,
  },
  allEpisodesLoadedText: {
    color: COLORS.textMuted,
    fontSize: FONT_SIZES.small,
    fontWeight: FONT_WEIGHTS.medium,
  },

  // ── Modal ───────────────────────────────────────
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.7)',
    justifyContent: 'flex-end',
  },
  modalContent: {
    backgroundColor: COLORS.bgSecondary,
    borderTopLeftRadius: BORDER_RADIUS.xl,
    borderTopRightRadius: BORDER_RADIUS.xl,
    padding: SPACING.xxl,
    maxHeight: '50%',
  },
  modalTitle: {
    color: COLORS.textPrimary,
    fontSize: FONT_SIZES.title,
    fontWeight: FONT_WEIGHTS.bold,
    marginBottom: SPACING.lg,
  },
  modalEmptyText: {
    color: COLORS.textMuted,
    fontSize: FONT_SIZES.body,
    textAlign: 'center',
    paddingVertical: SPACING.xl,
  },
  modalListItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.md,
    paddingVertical: SPACING.md,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.divider,
  },
  modalListText: {
    color: COLORS.textPrimary,
    fontSize: FONT_SIZES.body,
    fontWeight: FONT_WEIGHTS.medium,
  },

  // ── Fix & Season Management Modal ─────────────────
  fixActionButton: {
    borderWidth: 1,
    borderColor: 'rgba(244, 63, 94, 0.3)',
    backgroundColor: 'rgba(244, 63, 94, 0.08)',
  },
  emptyHealButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.accent,
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.md,
    borderRadius: BORDER_RADIUS.md,
    marginTop: SPACING.lg,
  },
  emptyHealButtonText: {
    color: '#000',
    fontSize: FONT_SIZES.body,
    fontWeight: FONT_WEIGHTS.bold,
  },
  fixModalCard: {
    backgroundColor: COLORS.bgSecondary,
    borderTopLeftRadius: BORDER_RADIUS.xl,
    borderTopRightRadius: BORDER_RADIUS.xl,
    padding: SPACING.xl,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  fixModalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: SPACING.md,
  },
  fixTabRow: {
    flexDirection: 'row',
    backgroundColor: COLORS.bgPrimary,
    borderRadius: BORDER_RADIUS.md,
    padding: 4,
    marginBottom: SPACING.md,
    gap: 4,
  },
  fixTabBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 10,
    borderRadius: BORDER_RADIUS.sm,
  },
  fixTabBtnActive: {
    backgroundColor: COLORS.accent,
  },
  fixTabText: {
    color: COLORS.textMuted,
    fontSize: FONT_SIZES.small,
    fontWeight: FONT_WEIGHTS.semibold,
  },
  fixTabTextActive: {
    color: '#000',
    fontWeight: FONT_WEIGHTS.bold,
  },
  fixHelpText: {
    color: COLORS.textSecondary,
    fontSize: FONT_SIZES.small,
    lineHeight: 18,
    marginBottom: SPACING.lg,
  },
  fixInputGroup: {
    marginBottom: SPACING.md,
  },
  fixInputLabel: {
    color: COLORS.textSecondary,
    fontSize: FONT_SIZES.small,
    fontWeight: FONT_WEIGHTS.medium,
    marginBottom: 6,
  },
  fixTextInput: {
    backgroundColor: COLORS.bgPrimary,
    color: COLORS.textPrimary,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: BORDER_RADIUS.md,
    paddingHorizontal: SPACING.md,
    paddingVertical: 12,
    fontSize: FONT_SIZES.body,
  },
  fixProgressBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(244, 63, 94, 0.1)',
    borderWidth: 1,
    borderColor: 'rgba(244, 63, 94, 0.3)',
    borderRadius: BORDER_RADIUS.md,
    padding: SPACING.md,
    marginVertical: SPACING.sm,
  },
  fixProgressText: {
    color: COLORS.accent,
    fontSize: FONT_SIZES.small,
    fontWeight: FONT_WEIGHTS.medium,
    flex: 1,
  },
  fixModalActions: {
    flexDirection: 'row',
    gap: SPACING.md,
    marginTop: SPACING.lg,
  },
  fixCancelBtn: {
    flex: 1,
    backgroundColor: COLORS.bgPrimary,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingVertical: 14,
    borderRadius: BORDER_RADIUS.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fixCancelBtnText: {
    color: COLORS.textSecondary,
    fontSize: FONT_SIZES.body,
    fontWeight: FONT_WEIGHTS.semibold,
  },
  fixSubmitBtn: {
    flex: 2,
    backgroundColor: COLORS.accent,
    paddingVertical: 14,
    borderRadius: BORDER_RADIUS.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fixSubmitBtnDisabled: {
    opacity: 0.6,
  },
  fixSubmitBtnText: {
    color: '#000',
    fontSize: FONT_SIZES.body,
    fontWeight: FONT_WEIGHTS.bold,
  },

  // ── Live Browser Preview & Error Styles ─────────
  liveBrowserBox: {
    width: '100%',
    height: 180,
    backgroundColor: '#000',
    borderRadius: BORDER_RADIUS.md,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: 'rgba(244, 63, 94, 0.4)',
    marginVertical: SPACING.sm,
  },
  liveBrowserHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.bgElevated,
    paddingHorizontal: SPACING.sm,
    paddingVertical: 6,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  liveBrowserTitle: {
    color: COLORS.textSecondary,
    fontSize: 11,
    flex: 1,
  },
  liveBrowserWebViewContainer: {
    flex: 1,
    backgroundColor: '#0D0D12',
  },
  errorBox: {
    backgroundColor: 'rgba(255, 59, 48, 0.12)',
    borderWidth: 1,
    borderColor: 'rgba(255, 59, 48, 0.4)',
    borderRadius: BORDER_RADIUS.md,
    padding: SPACING.md,
    marginVertical: SPACING.sm,
  },
  errorHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 4,
  },
  errorTitle: {
    color: COLORS.error,
    fontSize: FONT_SIZES.small,
    fontWeight: FONT_WEIGHTS.bold,
  },
  errorContent: {
    color: '#FFF',
    fontSize: 12,
    lineHeight: 16,
    marginBottom: SPACING.sm,
  },
  copyErrorBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255, 59, 48, 0.3)',
    borderWidth: 1,
    borderColor: COLORS.error,
    paddingVertical: 8,
    borderRadius: BORDER_RADIUS.sm,
  },
  copyErrorBtnText: {
    color: '#FFF',
    fontSize: FONT_SIZES.small,
    fontWeight: FONT_WEIGHTS.semibold,
  },

  // Mini browser header buttons
  browserMiniActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.1)',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: BORDER_RADIUS.sm,
    marginLeft: 6,
  },
  browserMiniActionText: {
    color: COLORS.accent,
    fontSize: 11,
    fontWeight: FONT_WEIGHTS.bold,
    marginLeft: 3,
  },
  browserMiniExpandBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.accent,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: BORDER_RADIUS.sm,
    marginLeft: 6,
  },
  browserMiniExpandText: {
    color: '#000',
    fontSize: 11,
    fontWeight: FONT_WEIGHTS.bold,
    marginLeft: 3,
  },

  // Full Screen Browser Styles
  fullScreenBrowserContainer: {
    flex: 1,
    backgroundColor: '#0A0A0F',
  },
  fullScreenBrowserHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#16161F',
    paddingHorizontal: SPACING.md,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
    gap: 8,
  },
  browserHeaderBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: BORDER_RADIUS.sm,
  },
  browserHeaderBtnText: {
    color: '#FFF',
    fontSize: 12,
    fontWeight: FONT_WEIGHTS.semibold,
    marginLeft: 4,
  },
  fullScreenBrowserUrl: {
    flex: 1,
    color: COLORS.textSecondary,
    fontSize: 12,
    paddingHorizontal: 4,
  },
  browserExtractBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.accent,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: BORDER_RADIUS.sm,
  },
  browserExtractBtnText: {
    color: '#000',
    fontSize: 12,
    fontWeight: FONT_WEIGHTS.bold,
  },
  browserTopStatusBar: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(244, 63, 94, 0.15)',
    paddingHorizontal: SPACING.lg,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(244, 63, 94, 0.3)',
  },
  browserTopStatusText: {
    color: COLORS.accent,
    fontSize: 12,
    fontWeight: FONT_WEIGHTS.semibold,
  },

  // ── Tranimeizle Canlı İstek Konsolu Stilleri ──
  consoleWrapper: {
    marginHorizontal: SPACING.lg,
    marginVertical: SPACING.md,
    backgroundColor: '#0D1117',
    borderRadius: BORDER_RADIUS.md,
    borderWidth: 1,
    borderColor: '#30363D',
    overflow: 'hidden',
  },
  consoleHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#161B22',
    paddingHorizontal: SPACING.md,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#30363D',
  },
  consoleHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    gap: 8,
  },
  consoleTitle: {
    color: '#E6EDF3',
    fontSize: FONT_SIZES.small,
    fontWeight: FONT_WEIGHTS.bold,
  },
  statusBadge: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: BORDER_RADIUS.xs,
    backgroundColor: '#21262D',
  },
  statusBadgeSearching: {
    backgroundColor: 'rgba(88, 166, 255, 0.2)',
  },
  statusBadgeSuccess: {
    backgroundColor: 'rgba(80, 250, 123, 0.2)',
  },
  statusBadgeBlocked: {
    backgroundColor: 'rgba(255, 184, 108, 0.2)',
  },
  statusBadgeError: {
    backgroundColor: 'rgba(255, 85, 85, 0.2)',
  },
  statusBadgeText: {
    color: '#E6EDF3',
    fontSize: 10,
    fontWeight: FONT_WEIGHTS.semibold,
  },
  consoleHeaderRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  consoleMiniBtn: {
    padding: 4,
    borderRadius: BORDER_RADIUS.xs,
    backgroundColor: 'rgba(255, 255, 255, 0.05)',
  },
  consoleSearchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#161B22',
    paddingHorizontal: SPACING.md,
    paddingVertical: 6,
    borderBottomWidth: 1,
    borderBottomColor: '#21262D',
  },
  consoleSearchInput: {
    flex: 1,
    color: '#FFF',
    fontSize: 13,
    paddingVertical: 4,
    paddingHorizontal: 0,
  },
  consoleSearchBtn: {
    backgroundColor: COLORS.accent,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: BORDER_RADIUS.sm,
    marginLeft: 8,
  },
  consoleSearchBtnText: {
    color: '#000',
    fontSize: 12,
    fontWeight: FONT_WEIGHTS.bold,
  },
  terminalBody: {
    backgroundColor: '#090D13',
    maxHeight: 180,
    minHeight: 80,
    padding: SPACING.sm,
  },
  terminalScroll: {
    flex: 1,
  },
  terminalEmptyText: {
    color: '#6E7681',
    fontSize: 11,
    fontStyle: 'italic',
    padding: 8,
    textAlign: 'center',
  },
  logRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginBottom: 4,
  },
  logTimestamp: {
    color: '#6E7681',
    fontSize: 10,
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
    marginRight: 6,
    marginTop: 1,
  },
  logText: {
    flex: 1,
    fontSize: 11,
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
    lineHeight: 16,
  },
  blockedNoticeBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255, 184, 108, 0.12)',
    padding: SPACING.md,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255, 184, 108, 0.3)',
  },
  blockedNoticeTitle: {
    color: '#FFB86C',
    fontSize: 12,
    fontWeight: FONT_WEIGHTS.bold,
  },
  blockedNoticeDesc: {
    color: COLORS.textSecondary,
    fontSize: 11,
    marginTop: 2,
  },
  solveChallengeBtn: {
    backgroundColor: '#FFB86C',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: BORDER_RADIUS.sm,
    marginLeft: 8,
  },
  solveChallengeBtnText: {
    color: '#000',
    fontSize: 11,
    fontWeight: FONT_WEIGHTS.bold,
  },

  // ── Candidate Cards Stilleri ──
  candidateSubTitle: {
    color: COLORS.textSecondary,
    fontSize: FONT_SIZES.caption,
    marginBottom: SPACING.sm,
  },
  candidateCard: {
    backgroundColor: '#161B22',
    borderWidth: 1,
    borderColor: '#30363D',
    borderRadius: BORDER_RADIUS.md,
    padding: SPACING.md,
    marginBottom: SPACING.sm,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  candidateCardSelected: {
    borderColor: COLORS.accent,
    backgroundColor: 'rgba(244, 63, 94, 0.08)',
  },
  candidateCardInfo: {
    flex: 1,
    marginRight: SPACING.md,
  },
  candidateCardTitle: {
    color: COLORS.textPrimary,
    fontSize: FONT_SIZES.small,
    fontWeight: FONT_WEIGHTS.bold,
    marginBottom: 4,
  },
  candidateCardUrl: {
    color: '#8B949E',
    fontSize: 11,
  },
  candidateSelectBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.accent,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: BORDER_RADIUS.sm,
  },
  candidateSelectBtnActive: {
    backgroundColor: 'rgba(255, 255, 255, 0.15)',
    borderWidth: 1,
    borderColor: COLORS.accent,
  },
  candidateSelectBtnText: {
    color: '#000',
    fontSize: 11,
    fontWeight: FONT_WEIGHTS.bold,
  },
  candidateSelectBtnTextActive: {
    color: COLORS.accent,
  },

  // Challenge Modal
  challengeModalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#161B22',
    paddingHorizontal: SPACING.md,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#30363D',
  },
  challengeCloseBtn: {
    padding: 4,
  },
  challengeModalTitle: {
    color: '#FFF',
    fontSize: FONT_SIZES.body,
    fontWeight: FONT_WEIGHTS.bold,
  },
  challengeDoneBtn: {
    backgroundColor: COLORS.accent,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: BORDER_RADIUS.sm,
  },
  challengeDoneBtnText: {
    color: '#000',
    fontSize: 12,
    fontWeight: FONT_WEIGHTS.bold,
  },

  // Log Konsolu Stilleri
  modalLogContainer: {
    backgroundColor: '#0D1117',
    borderBottomWidth: 1,
    borderBottomColor: '#30363D',
    maxHeight: 180,
  },
  modalLogHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 8,
    backgroundColor: '#161B22',
  },
  modalLogTitle: {
    color: '#00E5FF',
    fontSize: 12,
    fontWeight: 'bold',
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
  },
  logStatusDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  modalLogList: {
    maxHeight: 135,
    backgroundColor: 'rgba(0, 0, 0, 0.65)',
  },
  emptyLogText: {
    color: '#8B949E',
    fontSize: 11,
    fontStyle: 'italic',
    padding: 6,
  },
  logRow: {
    flexDirection: 'row',
    marginBottom: 3,
    alignItems: 'flex-start',
  },
  logTime: {
    color: '#6272A4',
    fontSize: 10,
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
    marginRight: 6,
    marginTop: 1,
  },
  logText: {
    color: '#F8F8F2',
    fontSize: 11,
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
    flex: 1,
    lineHeight: 15,
  },

  // ── Çıkmamış Anime Özel Kart Stilleri ─────────────
  upcomingCard: {
    backgroundColor: '#161B22',
    borderRadius: BORDER_RADIUS.lg,
    padding: SPACING.lg,
    borderWidth: 1,
    borderColor: 'rgba(0, 229, 255, 0.25)',
    marginVertical: SPACING.sm,
    shadowColor: '#00E5FF',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.12,
    shadowRadius: 10,
    elevation: 4,
  },
  upcomingHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: SPACING.md,
  },
  upcomingBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(0, 229, 255, 0.12)',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: 'rgba(0, 229, 255, 0.3)',
  },
  upcomingBadgeText: {
    color: '#00E5FF',
    fontSize: 11,
    fontWeight: FONT_WEIGHTS.bold,
    letterSpacing: 0.5,
  },
  upcomingBellCircle: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(244, 63, 94, 0.15)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  upcomingDateTitle: {
    color: '#FFF',
    fontSize: 18,
    fontWeight: FONT_WEIGHTS.bold,
    marginBottom: 8,
    lineHeight: 24,
  },
  upcomingDescription: {
    color: COLORS.textSecondary || '#8B949E',
    fontSize: 13,
    lineHeight: 20,
    marginBottom: SPACING.lg,
  },
  upcomingFavBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: COLORS.accent,
    paddingVertical: 13,
    paddingHorizontal: SPACING.md,
    borderRadius: BORDER_RADIUS.md,
    shadowColor: COLORS.accent,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 6,
    elevation: 3,
  },
  upcomingFavBtnActive: {
    backgroundColor: 'rgba(255, 255, 255, 0.12)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.3)',
    shadowOpacity: 0,
  },
  upcomingFavBtnText: {
    color: '#000',
    fontSize: 14,
    fontWeight: FONT_WEIGHTS.bold,
  },
  upcomingFavBtnTextActive: {
    color: '#FFF',
  },
});
