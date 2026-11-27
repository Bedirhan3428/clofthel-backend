import AsyncStorage from '@react-native-async-storage/async-storage';

const LOGO_CACHE_PREFIX = 'clofthel_anime_logo_v1_';
const memoryCache = new Map();
const inFlight = new Map();

/**
 * Synchronous in-memory cache lookup so components never flash blank or lose logos on scroll/remount.
 */
export function getCachedAnimeArtwork(anilistId) {
  const numId = parseInt(anilistId, 10);
  if (!numId || isNaN(numId) || numId <= 0) return null;
  return memoryCache.get(numId) || null;
}

/**
 * Fetches official transparent PNG ClearLogo (and optional 16:9 fanart) for an anime
 * using Fribb's public api.ani.zip mapping (IMDb -> Metahub PNG, TVDB ClearLogo PNG).
 * Never returns opaque .jpg icons so logos always float cleanly on dark obsidian backgrounds.
 */
export async function fetchAnimeArtwork(anilistId) {
  const numId = parseInt(anilistId, 10);
  if (!numId || isNaN(numId) || numId <= 0) return { logoUrl: null, fanartUrl: null };

  if (memoryCache.has(numId)) {
    return memoryCache.get(numId);
  }

  if (inFlight.has(numId)) {
    return inFlight.get(numId);
  }

  const task = (async () => {
    const storageKey = `${LOGO_CACHE_PREFIX}${numId}`;
    try {
      const cachedRaw = await AsyncStorage.getItem(storageKey);
      if (cachedRaw) {
        const parsed = JSON.parse(cachedRaw);
        if (parsed && typeof parsed === 'object' && parsed.ts && (Date.now() - parsed.ts < 14 * 24 * 60 * 60 * 1000)) {
          const result = { logoUrl: parsed.logoUrl || null, fanartUrl: parsed.fanartUrl || null };
          memoryCache.set(numId, result);
          return result;
        }
      }
    } catch (e) {}

    let logoUrl = null;
    let fanartUrl = null;

    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5000);
      const res = await fetch(`https://api.ani.zip/mappings?anilist_id=${numId}`, {
        headers: { Accept: 'application/json' },
        signal: controller.signal,
      });
      clearTimeout(timer);

      if (res.ok) {
        const data = await res.json();
        const images = Array.isArray(data?.images) ? data.images : [];
        const imdbId = data?.mappings?.imdb_id || null;

        // 1. Prefer transparent TVDB Clearlogo PNG/WebP
        const tvdbClearLogo = images.find(
          img => img?.url && /clearlogo/i.test(img.coverType || '') && /\.(png|webp)(?:$|\?)/i.test(img.url)
        );

        // 2. Fallback to any transparent logo PNG/WebP (skip opaque .jpg icons!)
        const anyPngLogo = images.find(
          img => img?.url && /logo/i.test(img.coverType || '') && /\.(png|webp)(?:$|\?)/i.test(img.url)
        );

        // 3. Metahub transparent PNG logo via IMDb ID (high-res, reliable PNG)
        const metahubLogo = imdbId ? `https://images.metahub.space/logo/medium/${imdbId}/img` : null;

        // Prefer Metahub PNG when available (consistently crisp transparent PNG), else TVDB PNG clearlogo
        if (metahubLogo) {
          try {
            const headCtrl = new AbortController();
            const headTimer = setTimeout(() => headCtrl.abort(), 2500);
            const headRes = await fetch(metahubLogo, { method: 'HEAD', signal: headCtrl.signal });
            clearTimeout(headTimer);
            const ct = headRes.headers?.get?.('content-type') || '';
            if (headRes.ok && (!ct || ct.includes('png') || ct.includes('webp') || ct.includes('image'))) {
              logoUrl = metahubLogo;
            }
          } catch (e) {}
        }

        if (!logoUrl) {
          logoUrl = tvdbClearLogo?.url || anyPngLogo?.url || null;
        }

        const fanartImg = images.find(img => img?.url && /fanart/i.test(img.coverType || ''));
        fanartUrl = fanartImg?.url || null;
      }
    } catch (e) {
      // Network timeout or offline: cleanly fall back to styled typography
    }

    const result = { logoUrl, fanartUrl };
    memoryCache.set(numId, result);
    try {
      await AsyncStorage.setItem(storageKey, JSON.stringify({ ...result, ts: Date.now() }));
    } catch (e) {}

    return result;
  })();

  inFlight.set(numId, task);
  try {
    return await task;
  } finally {
    inFlight.delete(numId);
  }
}
