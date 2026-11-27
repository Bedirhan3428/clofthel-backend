import AsyncStorage from '@react-native-async-storage/async-storage';
import bundledOffsets from '../constants/fansubOffsets.json';
import { API_BASE_URL } from '../constants/config';

const FANSUB_OFFSETS_KEY = 'clofthel_fansub_offsets_config';
const ANISKIP_CACHE_PREFIX = 'aniskip_v2_cache_';
const MAL_MAP_CACHE_PREFIX = 'aniskip_mal_map_';

const malIdMemoryCache = new Map();

/**
 * Syncs fansub offsets with backend DB using version comparison
 */
export async function syncFansubOffsetsWithBackend() {
  try {
    let localConfig = bundledOffsets;
    try {
      const stored = await AsyncStorage.getItem(FANSUB_OFFSETS_KEY);
      if (stored) {
        localConfig = JSON.parse(stored);
      }
    } catch (e) {}

    const response = await fetch(`${API_BASE_URL}/v1/fansub-offsets`);
    if (response.ok) {
      const remote = await response.json();
      if (remote.success && remote.version > (localConfig.version || 0)) {
        console.log(`✨ [AniSkip] New fansub offsets version found: v${remote.version} (Local: v${localConfig.version || 0}). Updating cache...`);
        const updatedConfig = {
          version: remote.version,
          offsets: remote.offsets
        };
        await AsyncStorage.setItem(FANSUB_OFFSETS_KEY, JSON.stringify(updatedConfig));
        return updatedConfig;
      }
    }
    return localConfig;
  } catch (err) {
    console.warn('[AniSkip] Failed to sync fansub offsets with backend:', err.message);
    return bundledOffsets;
  }
}

/**
 * Resolves MyAnimeList ID (idMal) from an AniList ID via AniList GraphQL.
 * AniSkip API uses MyAnimeList IDs as primary identifiers.
 */
export async function getMalIdFromAnilistId(anilistId) {
  if (!anilistId || isNaN(Number(anilistId))) return null;
  const numId = parseInt(anilistId, 10);
  if (numId <= 0) return null;

  if (malIdMemoryCache.has(numId)) {
    return malIdMemoryCache.get(numId);
  }

  const cacheKey = `${MAL_MAP_CACHE_PREFIX}${numId}`;
  try {
    const stored = await AsyncStorage.getItem(cacheKey);
    if (stored) {
      const parsed = parseInt(stored, 10);
      if (!isNaN(parsed) && parsed > 0) {
        malIdMemoryCache.set(numId, parsed);
        return parsed;
      }
    }
  } catch (e) {}

  try {
    const query = `
      query ($id: Int) {
        Media(id: $id, type: ANIME) {
          id
          idMal
        }
      }
    `;
    const res = await fetch('https://graphql.anilist.co', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'application/json'
      },
      body: JSON.stringify({ query, variables: { id: numId } })
    });

    if (res.ok) {
      const json = await res.json();
      const idMal = json?.data?.Media?.idMal;
      if (idMal && !isNaN(Number(idMal))) {
        const resolvedMalId = parseInt(idMal, 10);
        malIdMemoryCache.set(numId, resolvedMalId);
        await AsyncStorage.setItem(cacheKey, String(resolvedMalId));
        return resolvedMalId;
      }
    }
  } catch (err) {
    console.warn(`[AniSkip] Failed to resolve MAL ID from AniList ID ${numId}:`, err.message);
  }

  // Fallback to numId if AniList is unreachable or same ID
  return numId;
}

/**
 * Normalizes fansub names for reliable Turkish/case-insensitive matching
 */
function normalizeFansubKey(str) {
  if (!str) return '';
  return String(str)
    .replace(/İ/g, 'i')
    .replace(/I/g, 'i')
    .replace(/ı/g, 'i')
    .toLowerCase()
    .replace(/ğ/g, 'g')
    .replace(/ü/g, 'u')
    .replace(/ş/g, 's')
    .replace(/ö/g, 'o')
    .replace(/ç/g, 'c')
    .replace(/[\[\]\(\)\-_.:]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function stripFansubSuffix(norm) {
  return norm.replace(/\b(fansub|fansubs|ceviri|sub|subs|team|ekibi|turkce)\b/g, '').replace(/\s+/g, ' ').trim();
}

/**
 * Loads merged fansub offset table (bundled defaults + backend synced overrides)
 */
async function loadMergedOffsetsMap() {
  let offsetsMap = { ...(bundledOffsets.offsets || {}) };
  try {
    const stored = await AsyncStorage.getItem(FANSUB_OFFSETS_KEY);
    if (stored) {
      const parsed = JSON.parse(stored);
      if (parsed.offsets && typeof parsed.offsets === 'object') {
        offsetsMap = { ...offsetsMap, ...parsed.offsets };
      }
    }
  } catch (e) {}
  return offsetsMap;
}

/**
 * Matches a single fansub name against the offset table (exact -> normalized -> stripped -> substring)
 */
function matchSingleFansubOffset(fansubName, offsetsMap) {
  const cleanFs = normalizeFansubKey(fansubName);
  if (!cleanFs) return null;
  const strippedFs = stripFansubSuffix(cleanFs);

  const entries = Object.entries(offsetsMap).filter(([k]) => k.toLowerCase() !== 'default');

  // 1. Exact normalized match
  for (const [key, val] of entries) {
    if (normalizeFansubKey(key) === cleanFs) {
      return { offsetSeconds: Number(val) || 0, matchedKey: key };
    }
  }

  // 2. Exact match after stripping generic words ("Fansub", "Çeviri", etc.)
  if (strippedFs) {
    for (const [key, val] of entries) {
      const strippedKey = stripFansubSuffix(normalizeFansubKey(key));
      if (strippedKey && strippedKey === strippedFs) {
        return { offsetSeconds: Number(val) || 0, matchedKey: key };
      }
    }
  }

  // 3. Fuzzy substring match (min 3 chars to avoid accidental matches)
  for (const [key, val] of entries) {
    const cleanKey = normalizeFansubKey(key);
    const strippedKey = stripFansubSuffix(cleanKey);
    if (cleanKey.length >= 3 && (cleanFs.includes(cleanKey) || cleanKey.includes(cleanFs))) {
      return { offsetSeconds: Number(val) || 0, matchedKey: key };
    }
    if (strippedKey.length >= 3 && strippedFs.length >= 3 && (strippedFs.includes(strippedKey) || strippedKey.includes(strippedFs))) {
      return { offsetSeconds: Number(val) || 0, matchedKey: key };
    }
  }

  return null;
}

/**
 * Resolves exact intro offset seconds strictly for the playing video's fansub.
 * If videoFansub is known, NEVER falls back to unrelated fansubs from the anime's general list.
 */
export async function resolveFansubOffset(videoFansub = null, fallbackFansubList = []) {
  const offsetsMap = await loadMergedOffsetsMap();
  const defaultOffset = Number(offsetsMap['default']) || 0;

  // 1. Strict per-video fansub resolution
  if (videoFansub && String(videoFansub).trim()) {
    const matched = matchSingleFansubOffset(videoFansub, offsetsMap);
    if (matched) {
      return {
        offsetSeconds: matched.offsetSeconds,
        matchedKey: matched.matchedKey,
        activeFansub: String(videoFansub).trim(),
        source: 'video_fansub_exact',
      };
    }
    return {
      offsetSeconds: defaultOffset,
      matchedKey: null,
      activeFansub: String(videoFansub).trim(),
      source: 'video_fansub_default',
    };
  }

  // 2. Fallback only if videoFansub was not detected
  if (Array.isArray(fallbackFansubList) && fallbackFansubList.length > 0) {
    for (const fs of fallbackFansubList) {
      if (!fs) continue;
      const matched = matchSingleFansubOffset(fs, offsetsMap);
      if (matched) {
        return {
          offsetSeconds: matched.offsetSeconds,
          matchedKey: matched.matchedKey,
          activeFansub: String(fs).trim(),
          source: 'fallback_fansub_list',
        };
      }
    }
  }

  return {
    offsetSeconds: defaultOffset,
    matchedKey: null,
    activeFansub: null,
    source: 'default',
  };
}

/**
 * Gets intro offset seconds for an anime given its fansub list
 */
export async function getFansubOffsetSeconds(fansubList = [], videoFansub = null) {
  const res = await resolveFansubOffset(videoFansub, fansubList);
  return res.offsetSeconds;
}

/**
 * Fetches AniSkip opening & ending intervals for the anime episode.
 * Automatically resolves AniList ID -> MyAnimeList ID and applies Fansub Intro Offset.
/**
 * Extracts pure, clean episode number from episode strings or titles.
 * Handles formats like:
 * - "2. Sezon 1. Bölüm" -> 1
 * - "Bölüm 25" -> 25
 * - "S02E08" -> 8
 * - "2x05" -> 5
 * - "12" -> 12
 */
export function parseCleanEpisodeNumber(ep, title = '') {
  const combined = (String(ep || '') + ' ' + String(title || '')).trim();

  // 1. Explicit Episode tag like "1. Bölüm" or "Bölüm 1" or "Episode 1" or "Ep. 1"
  const epMatch = combined.match(/(?:bölüm|bolum|episode|ep\.?|#)\s*(\d+)/i) || 
                  combined.match(/(\d+)\s*\.\s*(?:bölüm|bolum)/i);
  if (epMatch) {
    const num = parseInt(epMatch[1], 10);
    if (!isNaN(num) && num > 0) return num;
  }

  // 2. S02E08 or 2x08
  const sMatch = combined.match(/s\d+e(\d+)/i) || combined.match(/\d+x(\d+)/i);
  if (sMatch) {
    const num = parseInt(sMatch[1], 10);
    if (!isNaN(num) && num > 0) return num;
  }

  // 3. Just number
  if (typeof ep === 'number' && !isNaN(ep) && ep > 0) return Math.floor(ep);
  if (typeof ep === 'string' && /^\d+$/.test(ep.trim())) {
    return parseInt(ep.trim(), 10);
  }

  // 4. Decimal/Float e.g. "12.5"
  const floatMatch = String(ep).match(/^(\d+)(?:\.\d+)?$/);
  if (floatMatch) {
    return parseInt(floatMatch[1], 10);
  }

  // 5. Number excluding Season prefix (e.g. "2. Sezon 5" -> ignore 2, take 5)
  const nonSeasonMatch = combined.replace(/(\d+)\s*\.\s*(?:sezon|season)/gi, '').match(/(\d+)/);
  if (nonSeasonMatch) {
    const num = parseInt(nonSeasonMatch[1], 10);
    if (!isNaN(num) && num > 0) return num;
  }

  return 1;
}

/**
 * Low-level AniSkip API call with caching
 */
async function queryAniSkipApi(malId, epNum, epLen = 0) {
  if (!malId || !epNum) return null;
  const cacheKey = `${ANISKIP_CACHE_PREFIX}${malId}_${epNum}`;
  try {
    const cached = await AsyncStorage.getItem(cacheKey);
    if (cached) {
      return JSON.parse(cached);
    }
  } catch (e) {}

  try {
    // episodeLength=0 prevents AniSkip from rejecting due to slight player length mismatches
    const url = `https://api.aniskip.com/v2/skip-times/${malId}/${epNum}?types=op&types=ed&episodeLength=0`;
    const response = await fetch(url);
    if (response.ok) {
      const json = await response.json();
      if (json.found && Array.isArray(json.results) && json.results.length > 0) {
        await AsyncStorage.setItem(cacheKey, JSON.stringify(json.results));
        return json.results;
      }
    }
  } catch (err) {
    // Network or API error
  }
  return null;
}

/**
 * Fetches AniSkip opening & ending intervals for the anime episode.
 * Automatically resolves AniList ID -> MyAnimeList ID and applies Fansub Intro Offset.
 * Supports multi-season shows, season relative numbers, and fallback MAL IDs.
 */
export async function fetchAniSkipTimes(anilistIdOrOptions, episodeNumber, episodeLength = 0, fansubList = [], providedMalId = null) {
  let anilistId = anilistIdOrOptions;
  let ep = episodeNumber;
  let epLen = episodeLength;
  let fansubs = fansubList;
  let videoFansub = null;
  let malId = providedMalId;
  let epTitle = '';
  let fallbackMalIds = [];
  let videoTimings = null;

  // Support options object
  if (typeof anilistIdOrOptions === 'object' && anilistIdOrOptions !== null) {
    anilistId = anilistIdOrOptions.anilistId;
    ep = anilistIdOrOptions.episodeNumber;
    epLen = anilistIdOrOptions.episodeLength || 0;
    videoFansub = anilistIdOrOptions.videoFansub || null;
    fansubs = anilistIdOrOptions.fansubList || anilistIdOrOptions.fansubs || [];
    malId = anilistIdOrOptions.malId || null;
    epTitle = anilistIdOrOptions.episodeTitle || '';
    videoTimings = anilistIdOrOptions.videoTimings || null;
    if (Array.isArray(anilistIdOrOptions.fallbackMalIds)) {
      fallbackMalIds = anilistIdOrOptions.fallbackMalIds;
    }
  }

  // 0. If the video source API itself already provided exact per-video intro/outro timings, use them directly!
  if (videoTimings && typeof videoTimings.introStart === 'number' && typeof videoTimings.introEnd === 'number' && videoTimings.introEnd > videoTimings.introStart) {
    const start = Math.max(0, parseFloat(videoTimings.introStart.toFixed(2)));
    const end = Math.max(0, parseFloat(videoTimings.introEnd.toFixed(2)));
    const edValid = typeof videoTimings.outroStart === 'number' && typeof videoTimings.outroEnd === 'number' && videoTimings.outroEnd > videoTimings.outroStart;
    const opInterval = {
      rawStartTime: start,
      rawEndTime: end,
      startTime: start,
      endTime: end,
      duration: Math.max(0, parseFloat((end - start).toFixed(2))),
      fansubOffset: 0,
      skipType: 'op',
      source: 'video_api',
    };
    const edInterval = edValid ? {
      rawStartTime: videoTimings.outroStart,
      rawEndTime: videoTimings.outroEnd,
      startTime: Math.max(0, parseFloat(videoTimings.outroStart.toFixed(2))),
      endTime: Math.max(0, parseFloat(videoTimings.outroEnd.toFixed(2))),
      duration: Math.max(0, parseFloat((videoTimings.outroEnd - videoTimings.outroStart).toFixed(2))),
      fansubOffset: 0,
      skipType: 'ed',
      source: 'video_api',
    } : null;

    console.log(`✅ [AniSkip] Videoya özel sunucu intro süreleri kullanılıyor (Fansub: "${videoFansub || 'Bilinmiyor'}"): OP ${opInterval.startTime}s - ${opInterval.endTime}s`);
    return {
      op: opInterval,
      ed: edInterval,
      fansubOffset: 0,
      activeFansub: videoFansub || null,
      matchedFansubKey: videoFansub || null,
      source: 'video_api',
      malId: malId ? parseInt(malId, 10) : null,
      anilistId: anilistId ? parseInt(anilistId, 10) : null,
    };
  }

  // Parse clean and raw episode numbers
  const cleanEpNum = parseCleanEpisodeNumber(ep, epTitle);
  const rawNumOnly = parseInt(String(ep || '').replace(/\D+/g, ''), 10);
  const rawEpNum = !isNaN(rawNumOnly) && rawNumOnly > 0 ? rawNumOnly : cleanEpNum;

  // Resolve Candidate MyAnimeList IDs
  const candidateMalIds = [];
  if (malId && !isNaN(Number(malId)) && Number(malId) > 0) {
    candidateMalIds.push(parseInt(malId, 10));
  }
  for (const fId of fallbackMalIds) {
    if (fId && !isNaN(Number(fId)) && Number(fId) > 0) {
      const parsed = parseInt(fId, 10);
      if (!candidateMalIds.includes(parsed)) {
        candidateMalIds.push(parsed);
      }
    }
  }

  if (candidateMalIds.length === 0 && anilistId) {
    const resolvedMalId = await getMalIdFromAnilistId(anilistId);
    if (resolvedMalId) {
      candidateMalIds.push(resolvedMalId);
    }
  }

  if (candidateMalIds.length === 0) {
    console.warn('[AniSkip] Could not resolve valid MAL ID for AniList ID:', anilistId);
    return null;
  }

  let rawSkipData = null;
  let matchedMalId = null;
  let matchedEpNum = null;

  // Try each candidate MAL ID with cleanEpNum, then rawEpNum if different
  for (const cMalId of candidateMalIds) {
    // 1. Try with clean episode number
    rawSkipData = await queryAniSkipApi(cMalId, cleanEpNum, epLen);
    if (rawSkipData && rawSkipData.length > 0) {
      matchedMalId = cMalId;
      matchedEpNum = cleanEpNum;
      break;
    }

    // 2. If cleanEpNum failed and rawEpNum is different, try rawEpNum
    if (rawEpNum !== cleanEpNum) {
      rawSkipData = await queryAniSkipApi(cMalId, rawEpNum, epLen);
      if (rawSkipData && rawSkipData.length > 0) {
        matchedMalId = cMalId;
        matchedEpNum = rawEpNum;
        break;
      }
    }
  }

  if (!rawSkipData || rawSkipData.length === 0) {
    console.log(`ℹ️ [AniSkip] No skip times found for Candidate MAL IDs [${candidateMalIds.join(', ')}] Ep ${cleanEpNum}`);
    return null;
  }

  // Calculate Fansub Intro Offset strictly for THIS video's fansub
  const fansubInfo = await resolveFansubOffset(videoFansub, fansubs);
  const fansubOffset = fansubInfo.offsetSeconds;

  let opInterval = null;
  let edInterval = null;

  for (const item of rawSkipData) {
    if (item.skipType === 'op' && item.interval) {
      const start = Math.max(0, parseFloat((item.interval.startTime + fansubOffset).toFixed(2)));
      const end = Math.max(0, parseFloat((item.interval.endTime + fansubOffset).toFixed(2)));
      opInterval = {
        rawStartTime: item.interval.startTime,
        rawEndTime: item.interval.endTime,
        startTime: start,
        endTime: end,
        duration: Math.max(0, parseFloat((end - start).toFixed(2))),
        fansubOffset,
        skipType: 'op'
      };
    } else if (item.skipType === 'ed' && item.interval) {
      const start = Math.max(0, parseFloat((item.interval.startTime + fansubOffset).toFixed(2)));
      const end = Math.max(0, parseFloat((item.interval.endTime + fansubOffset).toFixed(2)));
      edInterval = {
        rawStartTime: item.interval.startTime,
        rawEndTime: item.interval.endTime,
        startTime: start,
        endTime: end,
        duration: Math.max(0, parseFloat((end - start).toFixed(2))),
        fansubOffset,
        skipType: 'ed'
      };
    }
  }

  console.log(
    `✅ [AniSkip + Fansub] Video Fansub: "${fansubInfo.activeFansub || 'Bilinmiyor'}" (Eşleşen: ${fansubInfo.matchedKey || 'default'}) | Fansub Intro Süresi: +${fansubOffset}s | MAL: ${matchedMalId} Ep: ${matchedEpNum} | ` +
    (opInterval ? `Ham OP: ${opInterval.rawStartTime}s-${opInterval.rawEndTime}s ➔ Ayarlı OP: ${opInterval.startTime}s-${opInterval.endTime}s` : 'OP Yok')
  );

  return {
    op: opInterval,
    ed: edInterval,
    fansubOffset,
    activeFansub: fansubInfo.activeFansub,
    matchedFansubKey: fansubInfo.matchedKey,
    fansubOffsetSource: fansubInfo.source,
    malId: matchedMalId,
    anilistId: anilistId ? parseInt(anilistId, 10) : null
  };
}
