/**
 * Clofthel — Data Layer
 * Backend API fetch + AniList GraphQL enrichment.
 */
import { API_BASE_URL, ANILIST_API_URL, DEFAULT_PAGE_SIZE, APP_VERSION, MOBILE_APP_SECRET } from '../constants/config';
import AsyncStorage from '@react-native-async-storage/async-storage';

import CryptoJS from 'crypto-js';

// Güvenli Rastgele Metin Üretici
const generateNonce = () => {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  let result = '';
  for (let i = 0; i < 16; i++) {
    result += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return result;
};

// Güvenli İstek Gönderici (HMAC-SHA256)
export const apiFetch = async (url, options = {}) => {
  if (url.startsWith(API_BASE_URL)) {
    const timestamp = Date.now().toString();
    const nonce = generateNonce();
    
    // İmza metni (Payload): URL + timestamp + nonce
    const pathWithQuery = url.replace(API_BASE_URL, '/api');
    const payload = `${pathWithQuery}|${timestamp}|${nonce}`;
    
    // HMAC-SHA256 ile imzala (Mobil App Secret ile)
    const signature = CryptoJS.HmacSHA256(payload, MOBILE_APP_SECRET).toString(CryptoJS.enc.Hex);

    const headers = {
      ...options.headers,
      'x-clofthel-timestamp': timestamp,
      'x-clofthel-nonce': nonce,
      'x-clofthel-signature': signature
    };
    return fetch(url, { ...options, headers });
  }
  return fetch(url, options);
};

// ── AniList GraphQL Query ──────────────────────────────────────
const ANIME_QUERY = `
  query ($ids: [Int]) {
    Page(page: 1, perPage: 50) {
      media(id_in: $ids, type: ANIME) {
        id
        title {
          romaji
          english
        }
        coverImage {
          large
          extraLarge
        }
        bannerImage
        genres
        averageScore
        episodes
        status
        season
        seasonYear
        description(asHtml: false)
        startDate {
          year
          month
          day
        }
        nextAiringEpisode {
          episode
          airingAt
        }
      }
    }
  }
`;

const SINGLE_ANIME_QUERY = `
  query ($id: Int, $search: String) {
    Media(id: $id, search: $search, type: ANIME, format_not: MUSIC) {
      id
      title {
        romaji
        english
      }
      coverImage {
        large
        extraLarge
      }
      bannerImage
      genres
      averageScore
      episodes
      status
      season
      seasonYear
      description(asHtml: false)
      startDate {
        year
        month
        day
      }
      nextAiringEpisode {
        episode
        airingAt
      }
      streamingEpisodes {
        title
        url
      }
    }
  }
`;


// ── API Caches & Rate Limits ─────────────────────────────────
const animeCache = new Map();
let anilistRateLimitExpiry = 0;

// ── Alternative API Fallbacks ──────────────────────────────────

async function fetchKitsuSingle(searchTitle) {
  if (!searchTitle) return null;
  try {
    const response = await fetch(`https://kitsu.io/api/edge/anime?filter[text]=${encodeURIComponent(searchTitle)}&page[limit]=1`);
    if (!response.ok) return null;
    const json = await response.json();
    if (json?.data && json.data.length > 0) {
      const attrs = json.data[0].attributes;
      return {
        id: json.data[0].id,
        title: {
          romaji: attrs.canonicalTitle,
          english: attrs.titles?.en || attrs.titles?.en_us
        },
        coverImage: {
          extraLarge: attrs.posterImage?.original || attrs.posterImage?.large,
          large: attrs.posterImage?.medium || attrs.posterImage?.small
        },
        bannerImage: attrs.coverImage?.original || attrs.coverImage?.large,
        genres: [], 
        averageScore: attrs.averageRating ? Math.round(parseFloat(attrs.averageRating)) : null,
        description: attrs.synopsis || attrs.description,
        seasonYear: attrs.startDate ? parseInt(attrs.startDate.substring(0, 4)) : null,
        format: attrs.subtype ? attrs.subtype.toUpperCase() : 'TV',
        source: 'kitsu'
      };
    }
    return null;
  } catch (error) {
    console.error('fetchKitsuSingle error:', error);
    return null;
  }
}

async function fetchJikanSingle(searchTitle) {
  if (!searchTitle) return null;
  try {
    const response = await fetch(`https://api.jikan.moe/v4/anime?q=${encodeURIComponent(searchTitle)}&limit=1`);
    if (!response.ok) return null;
    const json = await response.json();
    if (json?.data && json.data.length > 0) {
      const anime = json.data[0];
      return {
        id: anime.mal_id,
        title: {
          romaji: anime.title,
          english: anime.title_english
        },
        coverImage: {
          extraLarge: anime.images?.webp?.large_image_url || anime.images?.jpg?.large_image_url,
          large: anime.images?.webp?.image_url || anime.images?.jpg?.image_url
        },
        bannerImage: null,
        genres: anime.genres ? anime.genres.map(g => g.name) : [],
        averageScore: anime.score ? Math.round(anime.score * 10) : null,
        description: anime.synopsis,
        seasonYear: anime.year,
        season: anime.season ? anime.season.toUpperCase() : null,
        format: anime.type ? anime.type.toUpperCase() : 'TV',
        source: 'jikan'
      };
    }
    return null;
  } catch (error) {
    console.error('fetchJikanSingle error:', error);
    return null;
  }
}

// ── AniList Helper ─────────────────────────────────────────────

/**
 * Animeleri çoklu olarak çeker (AniList -> Kitsu -> Jikan fallback).
 * @param {Array} animes
 * @returns {Object} cacheKey → media object map
 */
async function fetchMediaBatch(animes) {
  if (!animes || animes.length === 0) return {};

  const result = {};
  const missingAnimes = [];

  animes.forEach((a) => {
    const cacheKey = a.anilist_id || `fallback_${a._id}`;
    if (animeCache.has(cacheKey)) {
      result[cacheKey] = animeCache.get(cacheKey);
    } else {
      missingAnimes.push(a);
    }
  });

  if (missingAnimes.length === 0) return result;

  const anilistIds = missingAnimes.map(a => a.anilist_id).filter(Boolean);

  // 1. Try AniList batch (Only if not rate limited)
  if (anilistIds.length > 0 && Date.now() > anilistRateLimitExpiry) {
    try {
      const response = await fetch(ANILIST_API_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ query: ANIME_QUERY, variables: { ids: anilistIds } }),
      });

      if (response.status === 429) {
        console.warn('[AniList Batch] 429 Rate Limit hit. Entering 1 minute cooldown.');
        anilistRateLimitExpiry = Date.now() + 60000; // 1 min cooldown
      } else if (response.ok) {
        const json = await response.json();
        const mediaList = json?.data?.Page?.media || [];
        mediaList.forEach((m) => { 
          const enriched = { ...m, source: 'anilist' };
          animeCache.set(m.id, enriched);
          result[m.id] = enriched; 
        });
      }
    } catch (error) {
      console.error('[AniList Batch] Error:', error);
    }
  }

  // 2. Fallback for missing items (failed batch or no anilist_id)
  const stillMissing = missingAnimes.filter(a => {
    const key = a.anilist_id || `fallback_${a._id}`;
    return !result[key];
  });

  // Eğer çok sayıda missing varsa (örn. 3'ten fazla - arama listesi veya anasayfa yükleme durumları),
  // Jikan ve Kitsu'yu rate-limit etmemek ve uygulamayı kilitlememek için fallback'leri atlıyoruz.
  // Bu durumda veritabanındaki veriler doğrudan kullanılacaktır.
  if (stillMissing.length > 0 && stillMissing.length <= 3) {
    await Promise.all(stillMissing.map(async (a) => {
      const title = a.anime_title;
      if (!title) return;
      
      let fallbackData = await fetchKitsuSingle(title);
      if (!fallbackData) {
        fallbackData = await fetchJikanSingle(title);
      }
      
      if (fallbackData) {
        const cacheKey = a.anilist_id || `fallback_${a._id}`;
        result[cacheKey] = fallbackData;
        animeCache.set(cacheKey, fallbackData);
      }
    }));
  }

  return result;
}

/**
 * AniList'ten tek anime bilgisi çeker (ID veya Arama Terimi ile).
 * @param {number|null} anilistId
 * @param {string|null} searchTitle
 * @returns {Object|null}
 */
export async function fetchAniListSingle(anilistId, searchTitle = null) {
  if (!anilistId && !searchTitle) return null;

  // Rate limit aktifse hemen iptal et
  if (Date.now() < anilistRateLimitExpiry) {
    return null;
  }

  try {
    const variables = {};
    if (anilistId) variables.id = anilistId;
    if (searchTitle) variables.search = searchTitle;

    const response = await fetch(ANILIST_API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ query: SINGLE_ANIME_QUERY, variables }),
    });

    if (response.status === 429) {
      console.warn('[AniList Single] 429 Rate Limit hit. Entering 1 minute cooldown.');
      anilistRateLimitExpiry = Date.now() + 60000; // 1 min cooldown
      return null;
    }

    if (!response.ok) return null;

    const json = await response.json();
    const media = json?.data?.Media;
    if (media) {
      return { ...media, source: 'anilist' };
    }
    return null;
  } catch (error) {
    console.error('getAnilistIdByTitle error:', error);
    return null;
  }
}

// ── AI API ───────────────────────────────────────────────────

export const getAiQuotaApi = async () => {
  try {
    const token = await AsyncStorage.getItem('userToken');
    if (!token) return null;

    const response = await apiFetch(`${API_BASE_URL}/ai/quota`, {
      headers: {
        'Authorization': `Bearer ${token}`
      }
    });
    const data = await response.json();
    return data?.success ? data.quota : null;
  } catch (error) {
    console.warn('getAiQuotaApi error:', error.message);
    return null;
  }
};

export const sendAiChatMessage = async (messages) => {
  try {
    const token = await AsyncStorage.getItem('userToken');
    if (!token) {
      return { success: false, error: 'AI sohbetini kullanmak için giriş yapmalısın.' };
    }

    const response = await apiFetch(`${API_BASE_URL}/ai/chat`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`
      },
      body: JSON.stringify({ messages })
    });
    return await response.json();
  } catch (error) {
    console.error('sendAiChatMessage error:', error);
    return { success: false, error: 'Sunucuya ulaşılamadı.' };
  }
};

export const getAiRecommendations = async (prompt) => {
  return sendAiChatMessage([{ role: 'user', content: prompt }]);
};

// ── Profile API ────────────────────────────────────────────────

export const getProfileData = async () => {
  try {
    const token = await AsyncStorage.getItem('userToken');
    if (!token) return null;
    
    const response = await apiFetch(`${API_BASE_URL}/profile`, {
      headers: { 'Authorization': `Bearer ${token}` }
    });
    const data = await response.json();
    if (!data.success) return null;

    // Collect all unique animes for enrichment
    const animeMap = new Map();
    const addAnime = (anime) => {
      if (!anime || !anime._id) return;
      if (!animeMap.has(anime._id)) {
        if (!anime.anime_title) {
          anime.anime_title = anime.orijinal_ad || anime.tranimeizle_slug?.replace(/-/g, ' ') || '';
        }
        animeMap.set(anime._id, anime);
      }
    };

    if (data.favorites) {
      data.favorites.forEach(addAnime);
    }
    if (data.watchHistory) {
      data.watchHistory.forEach(item => {
        if (item && item.anime) addAnime(item.anime);
      });
    }
    if (data.customLists) {
      data.customLists.forEach(list => {
        if (list && list.animes) {
          list.animes.forEach(addAnime);
        }
      });
    }

    const uniqueAnimes = Array.from(animeMap.values());
    if (uniqueAnimes.length > 0) {
      const mediaMap = await fetchMediaBatch(uniqueAnimes);
      const enrichedCache = new Map();
      uniqueAnimes.forEach(a => {
        const key = a.anilist_id || `fallback_${a._id}`;
        const enriched = enrichAnime(a, mediaMap[key]);
        enrichedCache.set(a._id, enriched);
      });

      // Map back enriched animes
      if (data.favorites) {
        data.favorites = data.favorites.map(a => a ? enrichedCache.get(a._id) || a : null).filter(Boolean);
      }
      if (data.watchHistory) {
        data.watchHistory = data.watchHistory.map(item => {
          if (item && item.anime && item.anime._id) {
            item.anime = enrichedCache.get(item.anime._id) || item.anime;
          }
          return item;
        }).filter(item => item && (item.anime || item.anilistId || item.animeTitle));
      }
      if (data.customLists) {
        data.customLists = data.customLists.map(list => {
          if (list && list.animes) {
            list.animes = list.animes.map(a => a ? enrichedCache.get(a._id) || a : null).filter(Boolean);
          }
          return list;
        });
      }
    }

    return data;
  } catch (err) {
    console.error('getProfileData error', err);
    return null;
  }
};

export const toggleFavorite = async (animeId, animeMeta = null) => {
  try {
    const token = await AsyncStorage.getItem('userToken');
    if (!token) return null;

    const payload = {
      animeId,
      anilistId: animeMeta?.anilistId || animeMeta?.anilist_id || null,
      animeMeta: animeMeta || undefined,
    };

    const response = await apiFetch(`${API_BASE_URL}/profile/favorite`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`
      },
      body: JSON.stringify(payload)
    });
    const data = await response.json();
    return data.success ? data : null;
  } catch (err) {
    console.error('toggleFavorite error', err);
    return null;
  }
};

export const addToHistory = async (animeIdOrPayload, episode, currentTime) => {
  try {
    const token = await AsyncStorage.getItem('userToken');
    if (!token) return null;

    const payload =
      animeIdOrPayload && typeof animeIdOrPayload === 'object'
        ? {
            animeId: animeIdOrPayload.animeId || null,
            anilistId: animeIdOrPayload.anilistId || animeIdOrPayload.anilist_id || null,
            animeTitle: animeIdOrPayload.animeTitle || null,
            coverImage: animeIdOrPayload.coverImage || null,
            bannerImage: animeIdOrPayload.bannerImage || null,
            episode: animeIdOrPayload.episode ?? animeIdOrPayload.episodeNumber ?? 1,
            episodeTitle: animeIdOrPayload.episodeTitle || null,
            episodeUrl: animeIdOrPayload.episodeUrl || null,
            streamUrl: animeIdOrPayload.streamUrl || null,
            fansub: animeIdOrPayload.fansub || null,
            currentTime: Math.floor(animeIdOrPayload.currentTime || 0),
            duration: Math.floor(animeIdOrPayload.duration || 0),
          }
        : {
            animeId: animeIdOrPayload,
            episode: episode ?? 1,
            currentTime: Math.floor(currentTime || 0),
          };

    if (!payload.animeId && !payload.anilistId) return null;

    const response = await apiFetch(`${API_BASE_URL}/profile/history`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`
      },
      body: JSON.stringify(payload)
    });
    const data = await response.json();
    return data.success ? data : null;
  } catch (err) {
    console.error('addToHistory error', err);
    return null;
  }
};

export const removeFromHistoryApi = async (key) => {
  try {
    const token = await AsyncStorage.getItem('userToken');
    if (!token || !key) return null;

    const response = await apiFetch(`${API_BASE_URL}/profile/history/${encodeURIComponent(String(key))}`, {
      method: 'DELETE',
      headers: {
        'Authorization': `Bearer ${token}`
      }
    });
    const data = await response.json();
    return data.success ? data : null;
  } catch (err) {
    console.error('removeFromHistoryApi error', err);
    return null;
  }
};

export const getPlayerPreferencesApi = async () => {
  try {
    const token = await AsyncStorage.getItem('userToken');
    if (!token) return null;

    const response = await apiFetch(`${API_BASE_URL}/profile/preferences`, {
      headers: {
        'Authorization': `Bearer ${token}`
      }
    });
    const data = await response.json();
    return data.success ? data.preferences : null;
  } catch (err) {
    console.warn('getPlayerPreferencesApi error', err.message);
    return null;
  }
};

export const savePlayerPreferencesApi = async (preferences) => {
  try {
    const token = await AsyncStorage.getItem('userToken');
    if (!token) return null;

    const response = await apiFetch(`${API_BASE_URL}/profile/preferences`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`
      },
      body: JSON.stringify({ preferences })
    });
    const data = await response.json();
    return data.success ? data.preferences : null;
  } catch (err) {
    console.warn('savePlayerPreferencesApi error', err.message);
    return null;
  }
};

export const createCustomList = async (name) => {
  try {
    const token = await AsyncStorage.getItem('userToken');
    if (!token) return null;

    const response = await apiFetch(`${API_BASE_URL}/profile/lists`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`
      },
      body: JSON.stringify({ name })
    });
    const data = await response.json();
    return data.success ? data : null;
  } catch (err) {
    console.error('createCustomList error', err);
    return null;
  }
};

export const updateAvatar = async (avatarUrl) => {
  try {
    const token = await AsyncStorage.getItem('userToken');
    if (!token) return null;

    const response = await apiFetch(`${API_BASE_URL}/profile/avatar`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`
      },
      body: JSON.stringify({ avatarUrl })
    });
    const data = await response.json();
    return data.success ? data : null;
  } catch (err) {
    console.error('updateAvatar error', err);
    return null;
  }
};

export const deleteCustomList = async (listId) => {
  try {
    const token = await AsyncStorage.getItem('userToken');
    if (!token) return null;

    const response = await apiFetch(`${API_BASE_URL}/profile/lists/${listId}`, {
      method: 'DELETE',
      headers: {
        'Authorization': `Bearer ${token}`
      }
    });
    const data = await response.json();
    return data.success ? data : null;
  } catch (err) {
    console.error('deleteCustomList error', err);
    return null;
  }
};

export const toggleAnimeInList = async (listId, animeId, animeMeta = null) => {
  try {
    const token = await AsyncStorage.getItem('userToken');
    if (!token) return null;

    const response = await apiFetch(`${API_BASE_URL}/profile/lists/anime`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`
      },
      body: JSON.stringify({
        listId,
        animeId,
        anilistId: animeMeta?.anilistId || animeMeta?.anilist_id || null,
        animeMeta: animeMeta || undefined,
      })
    });
    const data = await response.json();
    return data.success ? data : null;
  } catch (err) {
    console.error('toggleAnimeInList error', err);
    return null;
  }
};


function cleanTitleForCompare(title) {
  if (!title) return '';
  return title
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "") // strip diacritics/accents (e.g. Pokémon -> Pokemon)
    .replace(/[^a-z0-9\s]/g, '') // remove special characters
    .replace(/\s+/g, ' ')
    .trim();
}

function getBestTitle(dbTitle, anilistTitle) {
  if (!anilistTitle) return dbTitle;
  if (!dbTitle) return anilistTitle;

  const dbLower = dbTitle.toLowerCase();
  const aniLower = anilistTitle.toLowerCase();

  if (dbLower === aniLower) return anilistTitle;

  // Generic franchises checklist (normalized for comparisons)
  const genericFranchises = ['naruto', 'bleach', 'one piece', 'gintama', 'fairy tail', 'pokemon'];
  
  const cleanDb = cleanTitleForCompare(dbTitle);
  const cleanAni = cleanTitleForCompare(anilistTitle);

  const isGeneric = genericFranchises.some(f => cleanAni === f);

  // If the DB title is more detailed (e.g. contains "movie", "shippuden", "season", "sezon", etc.)
  // and the AniList title is just a prefix of it, keep the DB title.
  if (cleanDb.includes(cleanAni) && (dbTitle.length > anilistTitle.length + 3 || isGeneric)) {
    return dbTitle;
  }

  return anilistTitle;
}

/**
 * MongoDB anime objesini AniList verisiyle zenginleştirir.
 */
function enrichAnime(mongoItem, anilistData) {
  const finalCoverImage = anilistData 
    ? (anilistData.coverImage?.extraLarge || anilistData.coverImage?.large || mongoItem.cover_image || null)
    : (mongoItem.cover_image || null);
    
  const finalBannerImage = anilistData
    ? (anilistData.bannerImage || mongoItem.banner_image || null)
    : (mongoItem.banner_image || null);

  if (!anilistData) {
    return {
      ...mongoItem,
      id: mongoItem._id,
      title: mongoItem.anime_title,
      romajiTitle: mongoItem.anime_title,
      coverImage: finalCoverImage,
      cover_image: finalCoverImage,
      bannerImage: finalBannerImage,
      banner_image: finalBannerImage,
      enrichedGenres: mongoItem.genres || [],
      averageScore: mongoItem.average_score || null,
      totalEpisodes: mongoItem.total_episodes || null,
      description: mongoItem.description || null,
      seasonYear: mongoItem.season_year || null,
      orijinal_ad: mongoItem.orijinal_ad || mongoItem.anime_title,
      format: mongoItem.format || 'TV',
    };
  }

  const anilistTitle = anilistData.title?.english || anilistData.title?.romaji;
  const finalTitle = getBestTitle(mongoItem.anime_title, anilistTitle);

  return {
    ...mongoItem,
    id: mongoItem._id,
    anilist_id: anilistData.source === 'anilist' ? (anilistData.id || mongoItem.anilist_id || null) : (mongoItem.anilist_id || null),
    title: finalTitle,
    romajiTitle: anilistData.title?.romaji || mongoItem.anime_title,
    coverImage: finalCoverImage,
    cover_image: finalCoverImage,
    bannerImage: finalBannerImage,
    banner_image: finalBannerImage,
    enrichedGenres: anilistData.genres || mongoItem.genres || [],
    averageScore: anilistData.averageScore || mongoItem.average_score || null,
    totalEpisodes: mongoItem.total_episodes || null,
    description: anilistData.description || mongoItem.description || null,
    seasonYear: anilistData.seasonYear || mongoItem.season_year || null,
    season: anilistData.season || mongoItem.season || null,
    streamingEpisodes: anilistData.streamingEpisodes || [],
    orijinal_ad: anilistTitle || mongoItem.orijinal_ad || mongoItem.anime_title,
    format: anilistData.format || mongoItem.format || 'TV',
  };
}

// ── Backend API Functions ──────────────────────────────────────

/**
 * Son eklenen animeleri çeker ve AniList ile zenginleştirir.
 */
export async function fetchRecentAnimes(limit = DEFAULT_PAGE_SIZE) {
  try {
    const response = await apiFetch(`${API_BASE_URL}/animes/recent?limit=${limit}`);
    const json = await response.json();

    if (!json.success) throw new Error('API error');

    const animes = json.data;
    const mediaMap = await fetchMediaBatch(animes);

    return animes.map((a) => enrichAnime(a, mediaMap[a.anilist_id || `fallback_${a._id}`]));
  } catch (error) {
    console.error('[fetchRecentAnimes] Error:', error);
    return [];
  }
}

/**
 * Trend animeleri çeker ve AniList ile zenginleştirir.
 */
export async function fetchTrendingAnimes(limit = DEFAULT_PAGE_SIZE) {
  try {
    const response = await apiFetch(`${API_BASE_URL}/animes/trending?limit=${limit}`);
    const json = await response.json();

    if (!json.success) throw new Error('API error');

    const animes = json.data;
    const mediaMap = await fetchMediaBatch(animes);

    return animes.map((a) => enrichAnime(a, mediaMap[a.anilist_id || `fallback_${a._id}`]));
  } catch (error) {
    console.error('[fetchTrendingAnimes] Error:', error);
    return [];
  }
}

/**
 * Tek anime detayı — backend + AniList zenginleştirmesi.
 */
export async function fetchAnimeDetail(animeId) {
  try {
    const cleanId = String(animeId).split(/[,\s]+/)[0].trim();
    const response = await apiFetch(`${API_BASE_URL}/animes/${cleanId}`);
    const json = await response.json();

    if (!json.success || !json.data) throw new Error(json.error || 'API error');

    const anime = json.data;
    let anilistData = null;
    
    try {
      // Eğer anilist_id varsa onunla, yoksa başlık (anime_title) ile AniList'te ara
      anilistData = anime.anilist_id
        ? await fetchAniListSingle(anime.anilist_id)
        : await fetchAniListSingle(null, anime.anime_title || anime.orijinal_ad);

      // AniList'te bulunamadıysa veya rate limit yendiyse alternatif API'leri dene
      if (!anilistData) {
        anilistData = await fetchKitsuSingle(anime.anime_title || anime.orijinal_ad);
        if (!anilistData) {
          anilistData = await fetchJikanSingle(anime.anime_title || anime.orijinal_ad);
        }
      }
    } catch (enrichErr) {
      console.warn('[fetchAnimeDetail] Enrichment warning:', enrichErr.message);
    }

    return enrichAnime(anime, anilistData);
  } catch (error) {
    console.error('[fetchAnimeDetail] Error:', error);
    return null;
  }
}
export async function resetAnimeAnilistId(animeId) {
  try {
    const cleanId = String(animeId).split(/[,\s]+/)[0].trim();
    const response = await apiFetch(`${API_BASE_URL}/animes/${cleanId}/reset-anilist`, { method: 'POST' });
    const json = await response.json();
    return json.success;
  } catch (error) {
    console.error('[resetAnimeAnilistId] Error:', error);
    return false;
  }
}

export async function saveAnimeAnilistId(animeId, anilistId, coverImage, bannerImage, orijinalAd, format) {
  try {
    const cleanId = String(animeId).split(/[,\s]+/)[0].trim();
    const response = await apiFetch(`${API_BASE_URL}/animes/${cleanId}/anilist-id`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ 
        anilist_id: anilistId,
        cover_image: coverImage,
        banner_image: bannerImage,
        orijinal_ad: orijinalAd,
        format: format
      })
    });
    const json = await response.json();
    return json.success;
  } catch (error) {
    console.error('[saveAnimeAnilistId] Error:', error);
    return false;
  }
}


/**
 * Anime bölümlerini listeler.
 */
export async function fetchEpisodes(animeId) {
  try {
    const cleanId = String(animeId).split(/[,\s]+/)[0].trim();
    const response = await apiFetch(`${API_BASE_URL}/animes/${cleanId}/episodes`);
    const json = await response.json();

    if (!json.success) throw new Error(json.error || 'API error');

    return json.data || [];
  } catch (error) {
    console.error('[fetchEpisodes] Error:', error);
    return [];
  }
}

/**
 * Anime bölümünün video oynatma linkini çeker.
 */
export async function fetchEpisodeVideoUrl(animeId, episodeNumber) {
  try {
    const response = await apiFetch(`${API_BASE_URL}/animes/${animeId}/episodes/${episodeNumber}/video-url`);
    const json = await response.json();
    return json;
  } catch (error) {
    console.error('[fetchEpisodeVideoUrl] Error:', error);
    return { success: false, error: 'Video adresi kontrol edilemedi.' };
  }
}

export async function cacheEpisodeVideoUrl(animeId, episodeNumber, videoUrl, fansub = null) {
  try {
    const userToken = await AsyncStorage.getItem('userToken');
    const headers = {
      'Content-Type': 'application/json'
    };
    if (userToken) {
      headers['Authorization'] = `Bearer ${userToken}`;
    }
    const response = await apiFetch(`${API_BASE_URL}/animes/${animeId}/episodes/${episodeNumber}/video-url`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ videoUrl, fansub })
    });
    const json = await response.json();
    return json;
  } catch (error) {
    console.error('[cacheEpisodeVideoUrl] Error:', error);
    return { success: false, error: 'Video adresi önbelleğe kaydedilemedi.' };
  }
}

/**
 * Anime arama fonksiyonu.
 */
export async function searchAnimes(query) {
  if (!query || query.trim() === '') return [];
  try {
    const response = await apiFetch(`${API_BASE_URL}/animes/search?q=${encodeURIComponent(query)}`);
    const json = await response.json();

    if (!json.success) throw new Error('API error');

    const animes = json.data;
    const mediaMap = await fetchMediaBatch(animes);

    return animes.map((a) => enrichAnime(a, mediaMap[a.anilist_id || `fallback_${a._id}`]));
  } catch (error) {
    console.error('[searchAnimes] Error:', error);
    return [];
  }
}

/**
 * Türlere (Genre) göre anime listeleme fonksiyonu.
 */
export async function fetchAnimesByGenre(genre) {
  if (!genre) return [];
  try {
    const response = await apiFetch(`${API_BASE_URL}/animes/genre/${encodeURIComponent(genre)}`);
    const json = await response.json();

    if (!json.success) throw new Error('API error');

    const animes = json.data;
    const mediaMap = await fetchMediaBatch(animes);

    return animes.map((a) => enrichAnime(a, mediaMap[a.anilist_id || `fallback_${a._id}`]));
  } catch (error) {
    console.error('[fetchAnimesByGenre] Error:', error);
    return [];
  }
}

/**
 * Featured anime — son eklenenlerden ilkini seç.
 */
export function getFeatured(animes) {
  if (!animes || animes.length === 0) return null;
  // En yüksek AniList puanına sahip olanı seç
  return animes.reduce(
    (best, item) => ((item.averageScore || 0) > (best.averageScore || 0) ? item : best),
    animes[0]
  );
}

/**
 * Kullanıcı adını günceller.
 */
export async function updateName(name) {
  try {
    const token = await AsyncStorage.getItem('userToken');
    if (!token) return { success: false, error: 'Oturum bulunamadı.' };

    const response = await apiFetch(`${API_BASE_URL}/profile/update-name`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`
      },
      body: JSON.stringify({ name })
    });
    return await response.json();
  } catch (err) {
    console.error('updateName error:', err);
    return { success: false, error: 'Sunucu bağlantı hatası.' };
  }
}

/**
 * Kullanıcı e-posta adresini günceller ve yeni doğrulama maili gönderir.
 */
export async function updateEmail(email) {
  try {
    const token = await AsyncStorage.getItem('userToken');
    if (!token) return { success: false, error: 'Oturum bulunamadı.' };

    const response = await apiFetch(`${API_BASE_URL}/profile/update-email`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`
      },
      body: JSON.stringify({ email: (email || '').trim().toLowerCase() })
    });
    return await response.json();
  } catch (err) {
    console.error('updateEmail error:', err);
    return { success: false, error: 'Sunucu bağlantı hatası.' };
  }
}

/**
 * Şifre sıfırlama kodu talep eder
 */
export async function forgotPasswordApi(email) {
  try {
    const response = await apiFetch(`${API_BASE_URL}/auth/forgot-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: (email || '').trim().toLowerCase() })
    });
    return await response.json();
  } catch (err) {
    console.error('forgotPasswordApi error:', err);
    return { success: false, error: 'Sunucu bağlantı hatası.' };
  }
}

/**
 * Şifre sıfırlama kodunu doğrulayıp yeni şifreyi ayarlar
 */
export async function resetPasswordApi(email, code, newPassword) {
  try {
    const response = await apiFetch(`${API_BASE_URL}/auth/reset-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ 
        email: (email || '').trim().toLowerCase(), 
        code: (code || '').trim(), 
        newPassword 
      })
    });
    return await response.json();
  } catch (err) {
    console.error('resetPasswordApi error:', err);
    return { success: false, error: 'Sunucu bağlantı hatası.' };
  }
}

/**
 * Favoriler için bildirim ayarını değiştirir
 */
export async function toggleFavoritesNotificationsApi(enabled) {
  try {
    const token = await AsyncStorage.getItem('userToken');
    if (!token) return null;

    const response = await apiFetch(`${API_BASE_URL}/profile/settings/notifications/favorites`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`
      },
      body: JSON.stringify({ enabled })
    });
    return await response.json();
  } catch (err) {
    console.error('toggleFavoritesNotificationsApi error:', err);
    return null;
  }
}

/**
 * Özel liste için bildirim ayarını değiştirir
 */
export async function toggleListNotificationsApi(listId, enabled) {
  try {
    const token = await AsyncStorage.getItem('userToken');
    if (!token) return null;

    const response = await apiFetch(`${API_BASE_URL}/profile/lists/${listId}/notifications`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`
      },
      body: JSON.stringify({ enabled })
    });
    return await response.json();
  } catch (err) {
    console.error('toggleListNotificationsApi error:', err);
    return null;
  }
}

/**
 * Kullanıcının bildirimlerini getirir
 */
export async function getNotifications(page = 1, limit = 20) {
  try {
    const token = await AsyncStorage.getItem('userToken');
    if (!token) return null;

    const response = await apiFetch(`${API_BASE_URL}/notifications?page=${page}&limit=${limit}`, {
      headers: {
        'Authorization': `Bearer ${token}`
      }
    });
    return await response.json();
  } catch (err) {
    console.error('getNotifications error:', err);
    return null;
  }
}

/**
 * Tek bir bildirimi okundu olarak işaretler
 */
export async function markNotificationAsRead(id) {
  try {
    const token = await AsyncStorage.getItem('userToken');
    if (!token) return null;

    const response = await apiFetch(`${API_BASE_URL}/notifications/${id}/read`, {
      method: 'PUT',
      headers: {
        'Authorization': `Bearer ${token}`
      }
    });
    return await response.json();
  } catch (err) {
    console.error('markNotificationAsRead error:', err);
    return null;
  }
}

/**
 * Tüm bildirimleri okundu olarak işaretler
 */
export async function markAllNotificationsAsRead() {
  try {
    const token = await AsyncStorage.getItem('userToken');
    if (!token) return null;

    const response = await apiFetch(`${API_BASE_URL}/notifications/read-all`, {
      method: 'PUT',
      headers: {
        'Authorization': `Bearer ${token}`
      }
    });
    return await response.json();
  } catch (err) {
    console.error('markAllNotificationsAsRead error:', err);
    return null;
  }
}

/**
 * Sunucudan test bildirimi gönderir (DB kaydı + Expo Push)
 */
export async function sendTestNotificationApi(title, body) {
  try {
    const token = await AsyncStorage.getItem('userToken');
    if (!token) return null;

    const response = await apiFetch(`${API_BASE_URL}/notifications/test`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`
      },
      body: JSON.stringify({ title, body })
    });
    return await response.json();
  } catch (err) {
    console.warn('sendTestNotificationApi error:', err.message);
    return null;
  }
}

/**
 * Yasal metinlerin kabul edildiğini backend'e kaydeder.
 */
export async function acceptLegalWarningApi() {
  try {
    const token = await AsyncStorage.getItem('userToken');
    if (!token) return null;

    const response = await apiFetch(`${API_BASE_URL}/profile/accept-legal`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${token}`
      }
    });
    return await response.json();
  } catch (err) {
    console.error('acceptLegalWarningApi error:', err);
    return null;
  }
}

/**
 * Uygulamanın güncel sürüm durumunu kontrol eder.
 */
export async function checkAppUpdate() {
  try {
    const response = await apiFetch(`${API_BASE_URL}/version`);
    if (!response.ok) throw new Error('Network response was not ok');
    return await response.json();
  } catch (err) {
    console.error('[checkAppUpdate] Error:', err);
    return { success: false, error: err.message };
  }
}

/**
 * On-demand cache sync from mobile client to MongoDB Atlas (episodes JSON + m3u8/stream URLs + fansub)
 */
export async function syncAnimeCacheApi(payload) {
  try {
    const safePayload = { ...payload };
    // Ensure tranimeizle_slug is always a non-empty string for schema compatibility
    if (!safePayload.tranimeizle_slug) {
      const fromUrl = safePayload.tranimeizle_url
        ? String(safePayload.tranimeizle_url).split('/anime/')[1]?.split(/[?#]/)[0]
        : '';
      safePayload.tranimeizle_slug = fromUrl || (safePayload.anilist_id ? `anilist-${safePayload.anilist_id}` : `anime-${Date.now()}`);
    }
    const response = await apiFetch(`${API_BASE_URL}/animes/cache-sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(safePayload)
    });
    const json = await response.json();
    if (json?.success) {
      console.log(`💾 [DB Sync] Başarılı (${json.action || 'ok'}) | Anime: "${safePayload.anime_title || safePayload.tranimeizle_slug}" | AniList: ${safePayload.anilist_id || '-'} | Bölüm paketi: ${Array.isArray(safePayload.episodes) ? safePayload.episodes.length : 0}`);
    }
    return json;
  } catch (err) {
    console.warn('[syncAnimeCacheApi] Cache sync skipped:', err.message);
    return { success: false, error: err.message };
  }
}

/**
 * Queries Backend MongoDB first by AniList ID for cached anime + episodes JSON + m3u8/stream links + fansub.
 * Compatible with both upgraded and legacy /by-anilist + /:id/episodes responses.
 */
export async function fetchAnimeCacheFromDb(anilistId) {
  const numId = parseInt(anilistId, 10);
  if (!numId || isNaN(numId)) return null;

  try {
    const ts = Date.now();
    const res = await apiFetch(`${API_BASE_URL}/animes/by-anilist/${numId}?_t=${ts}`, {
      headers: { 'Cache-Control': 'no-cache' }
    });
    if (!res.ok) return null;
    const json = await res.json();
    if (!json?.success || !json?.data) return null;

    const doc = json.data;
    let rawEpisodes = Array.isArray(doc.episodes_list) ? doc.episodes_list : null;

    // Backward-compatible fallback: if /by-anilist didn't inline episodes_list yet, fetch /:mongoId/episodes
    if ((!rawEpisodes || rawEpisodes.length === 0) && doc._id) {
      const epRes = await apiFetch(`${API_BASE_URL}/animes/${doc._id}/episodes?_t=${ts}`, {
        headers: { 'Cache-Control': 'no-cache' }
      });
      if (epRes.ok) {
        const epJson = await epRes.json();
        if (epJson?.success && Array.isArray(epJson.data)) {
          rawEpisodes = epJson.data;
        }
      }
    }

    const cacheMap = doc.episodes_cache && typeof doc.episodes_cache === 'object' ? doc.episodes_cache : {};
    const episodes = [];

    if (Array.isArray(rawEpisodes)) {
      for (const item of rawEpisodes) {
        if (!item) continue;
        const num = parseInt(item.episode_number || item.number, 10);
        if (isNaN(num) || num <= 0) continue;

        const srcObj = (item.source_url && typeof item.source_url === 'object') ? item.source_url : null;
        const cachedObj = cacheMap[String(num)];

        const epUrl = (srcObj ? (srcObj.source_url || srcObj.url) : (typeof item.source_url === 'string' ? item.source_url : '')) || item.url || '';
        const epTitle = (srcObj ? srcObj.title : null) || item.episode_title || item.title || `${num}. Bölüm`;
        const streamFromCache = (cachedObj && typeof cachedObj === 'object')
          ? (cachedObj.videoUrl || cachedObj.m3u8Url || (cachedObj.sibnetId ? `sibnet:${cachedObj.sibnetId}` : ''))
          : (typeof cachedObj === 'string' ? cachedObj : '');
        const streamUrl = (srcObj ? (srcObj.stream_url || srcObj.m3u8_url) : '') || item.stream_url || item.m3u8_url || streamFromCache || null;
        const m3u8Url = (srcObj ? (srcObj.m3u8_url || srcObj.stream_url) : '') || item.m3u8_url || item.stream_url || streamFromCache || null;
        const fansub = (srcObj ? srcObj.fansub : null) || item.fansub || (cachedObj && typeof cachedObj === 'object' ? cachedObj.fansub : null) || null;
        const provider = (srcObj ? srcObj.provider : null) || item.provider || (cachedObj && typeof cachedObj === 'object' ? cachedObj.provider : null) || null;
        const thumbnail = (srcObj ? srcObj.thumbnail : null) || item.thumbnail || null;
        const releaseDate = (srcObj ? srcObj.release_date : null) || item.release_date || null;

        if (!epUrl && !streamUrl) continue;

        episodes.push({
          _id: `${doc._id || numId}_${num}`,
          number: num,
          episode_number: num,
          title: epTitle,
          episode_title: epTitle,
          url: epUrl,
          source_url: epUrl,
          stream_url: streamUrl,
          m3u8_url: m3u8Url,
          fansub,
          provider,
          thumbnail,
          release_date: releaseDate,
          fromDb: true,
          fromApi: true,
        });
      }
    }

    episodes.sort((a, b) => a.episode_number - b.episode_number);

    return {
      mongoId: doc._id || null,
      anilistId: doc.anilist_id || numId,
      slug: doc.tranimeizle_slug || '',
      overviewUrl: doc.tranimeizle_url || (doc.tranimeizle_slug ? `https://www.tranimeizle.live/anime/${doc.tranimeizle_slug}` : ''),
      totalEpisodes: episodes.length,
      fansubs: Array.isArray(doc.fansubs) ? doc.fansubs : [],
      episodes,
      rawDoc: doc,
    };
  } catch (err) {
    console.warn('[fetchAnimeCacheFromDb] Lookup error:', err.message);
    return null;
  }
}

/**
 * Checks Backend MongoDB first for a cached episode stream (m3u8 / watch URL) + fansub.
 */
export async function fetchEpisodeStreamFromDb({ anilistId, animeId, episodeNumber }) {
  const epNum = parseInt(episodeNumber, 10);
  if (isNaN(epNum) || epNum <= 0) return { found: false };

  try {
    const numAniId = parseInt(anilistId, 10) || (typeof animeId === 'number' ? animeId : (!/^[a-fA-F0-9]{24}$/.test(String(animeId || '')) ? parseInt(animeId, 10) : 0));
    if (numAniId > 0) {
      const dbAnime = await fetchAnimeCacheFromDb(numAniId);
      if (dbAnime && Array.isArray(dbAnime.episodes)) {
        const ep = dbAnime.episodes.find(e => e.episode_number === epNum);
        const cachedStream = ep?.stream_url || ep?.m3u8_url || null;
        if (cachedStream) {
          console.log(`💾 [DB Stream HIT] AniList: ${numAniId} | Bölüm: ${epNum} | Fansub: "${ep.fansub || 'Bilinmiyor'}" | Stream: ${cachedStream}`);
          return {
            found: true,
            streamUrl: cachedStream,
            m3u8Url: ep.m3u8_url || cachedStream,
            fansub: ep.fansub || null,
            provider: ep.provider || 'AitrVip',
            episodeUrl: ep.url || null,
            mongoId: dbAnime.mongoId,
            slug: dbAnime.slug,
            overviewUrl: dbAnime.overviewUrl,
          };
        }
        return {
          found: false,
          episodeUrl: ep?.url || null,
          mongoId: dbAnime.mongoId,
          slug: dbAnime.slug,
          overviewUrl: dbAnime.overviewUrl,
        };
      }
    }

    // Fallback if animeId is a Mongo ObjectId
    if (animeId && /^[a-fA-F0-9]{24}$/.test(String(animeId))) {
      const res = await fetchEpisodeVideoUrl(animeId, epNum);
      if (res?.success && res?.videoUrl) {
        console.log(`💾 [DB Stream HIT] MongoId: ${animeId} | Bölüm: ${epNum} | Fansub: "${res.fansub || 'Bilinmiyor'}" | Stream: ${res.videoUrl}`);
        return {
          found: true,
          streamUrl: res.videoUrl,
          m3u8Url: res.videoUrl,
          fansub: res.fansub || null,
          provider: 'AitrVip',
          episodeUrl: null,
          mongoId: animeId,
        };
      }
      if (res?.episodeUrl) {
        return { found: false, episodeUrl: res.episodeUrl, mongoId: animeId };
      }
    }
  } catch (err) {
    console.warn('[fetchEpisodeStreamFromDb] Error:', err.message);
  }

  return { found: false };
}

/**
 * Saves a resolved episode stream (m3u8 / watch URL) + fansub into Backend MongoDB via /animes/cache-sync.
 */
export async function saveEpisodeStreamToDb({
  anilistId,
  animeId,
  animeTitle,
  titleRomaji,
  titleEnglish,
  tranimeizleSlug,
  tranimeizleUrl,
  episodeNumber,
  episodeTitle,
  episodeUrl,
  streamUrl,
  m3u8Url,
  fansub,
  provider,
  thumbnail,
  releaseDate,
}) {
  const epNum = parseInt(episodeNumber, 10);
  if (isNaN(epNum) || epNum <= 0 || !streamUrl) return { success: false };

  const numAniId = parseInt(anilistId, 10) || (typeof animeId === 'number' ? animeId : (!/^[a-fA-F0-9]{24}$/.test(String(animeId || '')) ? parseInt(animeId, 10) : null));
  const resolvedSlug = tranimeizleSlug
    || (tranimeizleUrl ? String(tranimeizleUrl).split('/anime/')[1]?.split(/[?#]/)[0] : '')
    || (numAniId ? `anilist-${numAniId}` : `anime-${Date.now()}`);

  const res = await syncAnimeCacheApi({
    anilist_id: numAniId || undefined,
    anime_title: animeTitle || titleEnglish || titleRomaji || 'Bilinmeyen Anime',
    title_romaji: titleRomaji || undefined,
    title_english: titleEnglish || undefined,
    tranimeizle_slug: resolvedSlug,
    tranimeizle_url: tranimeizleUrl || undefined,
    fansub: fansub || null,
    episodes: [
      {
        number: epNum,
        title: episodeTitle || `${epNum}. Bölüm`,
        url: episodeUrl || '',
        stream_url: streamUrl,
        m3u8_url: m3u8Url || streamUrl,
        fansub: fansub || null,
        provider: provider || 'AitrVip',
        thumbnail: thumbnail || null,
        release_date: releaseDate || null,
      }
    ]
  });

  if (res?.success) {
    console.log(`💾 [DB Stream Kaydedildi] Anime: "${animeTitle || resolvedSlug}" (AniList: ${numAniId || '-'}) | Bölüm: ${epNum} | Fansub: "${fansub || 'Bilinmiyor'}" | Stream: ${streamUrl}`);
  }
  return res;
}




