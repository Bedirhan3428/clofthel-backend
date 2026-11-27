import AsyncStorage from '@react-native-async-storage/async-storage';

const STORAGE_KEY = '@clofthel_continue_watching_v1';
const MAX_ITEMS = 15;
const MAX_STORED_EPISODES = 200;

function compactEpisodes(episodes) {
  if (!Array.isArray(episodes) || episodes.length === 0) return null;
  return episodes.slice(0, MAX_STORED_EPISODES).map((ep) => ({
    _id: ep._id || `${ep.episode_number}`,
    episode_number: ep.episode_number,
    episode_title: ep.episode_title || `${ep.episode_number}. Bölüm`,
    url: ep.url || '',
    thumbnail: ep.thumbnail || null,
    stream_url: ep.stream_url || ep.m3u8_url || null,
    fansub: ep.fansub || null,
    release_date: ep.release_date || null,
  }));
}

function compactSeasons(seasons) {
  if (!Array.isArray(seasons) || seasons.length === 0) return null;
  return seasons.slice(0, 20).map((s) => ({
    _id: s._id,
    anilist_id: s.anilist_id || s.id || null,
    idMal: s.idMal || s.mal_id || null,
    season_number: s.season_number || 1,
    label: s.label || s.title_english || s.title_romaji || s.title || '',
    title: s.title || s.label || '',
    title_english: s.title_english || '',
    title_romaji: s.title_romaji || '',
    format: s.format || 'TV',
    cover_image: s.cover_image || s.coverImage || null,
    episodes: s.episodes || null,
    seasonYear: s.seasonYear || s.startDate?.year || null,
  }));
}

/**
 * Save or update an anime episode in local Continue Watching storage.
 */
export async function saveContinueWatching(entry) {
  if (!entry) return;
  const key = String(entry.anilistId || entry.animeId || '').trim();
  if (!key) return;

  try {
    const raw = await AsyncStorage.getItem(STORAGE_KEY);
    const list = raw ? JSON.parse(raw) : [];
    const safeList = Array.isArray(list) ? list : [];

    const existing = safeList.find(
      (item) => String(item.anilistId || item.animeId || '') === key
    );

    const nextEpisodes = compactEpisodes(entry.episodes) || existing?.episodes || [];
    const nextSeasons = compactSeasons(entry.seasons) || existing?.seasons || [];

    const merged = {
      key,
      animeId: entry.animeId || existing?.animeId || key,
      anilistId: entry.anilistId || existing?.anilistId || null,
      animeTitle: entry.animeTitle || existing?.animeTitle || 'Anime',
      episodeNumber: entry.episodeNumber || existing?.episodeNumber || 1,
      episodeTitle: entry.episodeTitle || existing?.episodeTitle || `${entry.episodeNumber || 1}. Bölüm`,
      coverImage: entry.coverImage || existing?.coverImage || null,
      bannerImage: entry.bannerImage || existing?.bannerImage || null,
      episodeUrl: entry.episodeUrl || existing?.episodeUrl || null,
      streamUrl: entry.streamUrl || existing?.streamUrl || null,
      fansub: entry.fansub || existing?.fansub || null,
      currentTime: typeof entry.currentTime === 'number' ? Math.floor(entry.currentTime) : (existing?.currentTime || 0),
      duration: typeof entry.duration === 'number' && entry.duration > 0 ? Math.floor(entry.duration) : (existing?.duration || 0),
      episodes: nextEpisodes,
      seasons: nextSeasons,
      updatedAt: Date.now(),
    };

    const next = [
      merged,
      ...safeList.filter((item) => String(item.anilistId || item.animeId || '') !== key),
    ].slice(0, MAX_ITEMS);

    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch (err) {
    console.warn('[continueWatchingService] Save error:', err.message);
  }
}

/**
 * Read local Continue Watching entries.
 */
export async function getLocalContinueWatching() {
  try {
    const raw = await AsyncStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

/**
 * Remove an entry from local Continue Watching storage.
 */
export async function removeLocalContinueWatching(key) {
  if (!key) return [];
  try {
    const list = await getLocalContinueWatching();
    const filtered = list.filter(
      (item) =>
        String(item.key) !== String(key) &&
        String(item.anilistId || '') !== String(key) &&
        String(item.animeId || '') !== String(key)
    );
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(filtered));
    return filtered;
  } catch {
    return [];
  }
}

/**
 * Clear local Continue Watching storage (e.g., on logout so accounts stay isolated).
 */
export async function clearLocalContinueWatching() {
  try {
    await AsyncStorage.removeItem(STORAGE_KEY);
  } catch {}
}

/**
 * Merge local Continue Watching entries with backend profileData.watchHistory.
 * Supports both populated `entry.anime` docs and rich AniList-only server entries.
 * Deduplicates by anilistId or animeId and sorts newest first.
 */
export function mergeContinueWatching(localList = [], backendHistory = []) {
  const byKey = new Map();

  for (const item of localList || []) {
    if (!item) continue;
    const key = String(item.anilistId || item.animeId || item.key || '');
    if (!key) continue;
    byKey.set(key, item);
  }

  for (const entry of backendHistory || []) {
    if (!entry) continue;
    const anime = entry.anime && typeof entry.anime === 'object' ? entry.anime : null;
    const anilistId = entry.anilistId || anime?.anilist_id || null;
    const animeMongoId = anime?._id || (typeof entry.anime === 'string' ? entry.anime : null);
    const key = String(anilistId || animeMongoId || entry._id || '');
    if (!key) continue;

    const backendTs = entry.watchedAt ? new Date(entry.watchedAt).getTime() : 0;
    const existing =
      byKey.get(key) ||
      (animeMongoId ? byKey.get(String(animeMongoId)) : null) ||
      (anilistId ? byKey.get(String(anilistId)) : null);

    // Avoid duplicate keys when local used mongoId and backend has anilistId
    if (existing && existing.key && existing.key !== key) {
      byKey.delete(existing.key);
    }

    const epNum = entry.episode || existing?.episodeNumber || 1;
    const resolvedTitle =
      entry.animeTitle ||
      anime?.title_english ||
      anime?.title ||
      anime?.anime_title ||
      anime?.orijinal_ad ||
      anime?.tranimeizle_slug?.replace(/-/g, ' ') ||
      existing?.animeTitle ||
      'Anime';

    const backendNewer = !existing || backendTs >= (existing.updatedAt || 0);

    if (backendNewer) {
      byKey.set(key, {
        key,
        animeId: animeMongoId || existing?.animeId || key,
        anilistId: anilistId || existing?.anilistId || null,
        animeTitle: resolvedTitle,
        episodeNumber: epNum,
        episodeTitle: entry.episodeTitle || existing?.episodeTitle || `${epNum}. Bölüm`,
        coverImage: entry.coverImage || anime?.coverImage || anime?.cover_image || existing?.coverImage || null,
        bannerImage: entry.bannerImage || anime?.bannerImage || anime?.banner_image || existing?.bannerImage || null,
        episodeUrl: entry.episodeUrl || existing?.episodeUrl || null,
        streamUrl: entry.streamUrl || existing?.streamUrl || null,
        fansub: entry.fansub || existing?.fansub || null,
        currentTime: typeof entry.currentTime === 'number' ? entry.currentTime : (existing?.currentTime || 0),
        duration: (typeof entry.duration === 'number' && entry.duration > 0 ? entry.duration : 0) || existing?.duration || 0,
        episodes: existing?.episodes || [],
        seasons: existing?.seasons || [],
        updatedAt: backendTs || existing?.updatedAt || Date.now(),
        rawAnime: anime || existing?.rawAnime || null,
      });
    } else {
      // Keep fresher local entry, enrich any missing fields from backend
      byKey.set(key, {
        ...existing,
        key,
        anilistId: existing.anilistId || anilistId || null,
        animeId: existing.animeId || animeMongoId || key,
        coverImage: existing.coverImage || entry.coverImage || anime?.coverImage || anime?.cover_image || null,
        bannerImage: existing.bannerImage || entry.bannerImage || anime?.bannerImage || anime?.banner_image || null,
        duration: existing.duration || entry.duration || 0,
      });
    }
  }

  return Array.from(byKey.values())
    .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))
    .slice(0, MAX_ITEMS);
}
