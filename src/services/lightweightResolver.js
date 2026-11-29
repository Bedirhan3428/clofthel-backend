/**
 * Lightweight On-Demand Tranimeizle Resolver & Stream Extractor
 * Pure JavaScript, zero-overhead, runs directly in React Native (Hermes).
 * No heavy Node.js server, no synthetic .click() scripts.
 */

/**
 * Normalizes title string into comparison tokens
 */
export function tokenizeTitleClient(str) {
  if (!str) return [];
  const stopwords = ['izle', 'turkce', 'altyazi', 'dublaj', 'full', 'hd', 'anime', 'the', 'no', 'kara', 'de', 'wa', 'ga', 'season', 'sezon', 'part', 'kisim', 'cour', 'movie', 'film', 'ova', 'ona', 'special'];
  return str
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(t => t.length >= 1 && !stopwords.includes(t));
}

export const BASE_URL = 'https://www.tranimeizle.live';

export const MOBILE_HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Linux; Android 14; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/132.0.0.0 Mobile Safari/537.36',
  'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
  'Accept-Language': 'tr-TR,tr;q=0.9,en-US;q=0.8,en;q=0.7',
  'Cache-Control': 'no-cache',
  'Pragma': 'no-cache',
  'Upgrade-Insecure-Requests': '1',
};

export const API_HEADERS = {
  'User-Agent': MOBILE_HEADERS['User-Agent'],
  'Accept': 'application/json, text/plain, */*',
  'Accept-Language': MOBILE_HEADERS['Accept-Language'],
  'Origin': BASE_URL,
  'Referer': `${BASE_URL}/katalog`,
};

/**
 * Extracts anime or episode slug from a tranimeizle URL
 */
export function extractSlugFromUrl(url) {
  if (!url || typeof url !== 'string') return '';
  try {
    const clean = url.split('?')[0].split('#')[0].replace(/\/+$/, '');
    const animeMatch = clean.match(/\/anime\/([^\/]+)$/i);
    if (animeMatch) return decodeURIComponent(animeMatch[1]);
    const pathMatch = clean.match(/^https?:\/\/[^\/]+\/([^\/]+)$/i) || clean.match(/^\/([^\/]+)$/);
    if (pathMatch) return decodeURIComponent(pathMatch[1]);
  } catch (e) {}
  return '';
}

/**
 * Formats ISO/SQL airedAt date into a compact Turkish date string
 */
function formatAiredAtTr(airedAt) {
  if (!airedAt) return '';
  try {
    const d = new Date(String(airedAt).replace(' ', 'T'));
    if (isNaN(d.getTime())) return '';
    const months = ['Oca', 'Şub', 'Mar', 'Nis', 'May', 'Haz', 'Tem', 'Ağu', 'Eyl', 'Eki', 'Kas', 'Ara'];
    return `${d.getDate()} ${months[d.getMonth()]} ${d.getFullYear()}`;
  } catch (e) {
    return '';
  }
}

/**
 * Detects HTTP 5xx / Cloudflare 52x origin failures (maintenance / server down)
 */
export function isServerMaintenanceStatus(status) {
  const code = Number(status) || 0;
  return code >= 500 && code < 600;
}

/**
 * Queries tranimeizle.live Algolia-compatible catalog search JSON API
 */
export async function searchCatalogApi(query, hitsPerPage = 36, timeoutMs = 8000) {
  if (!query || !String(query).trim()) return { ok: false, blocked: false, maintenance: false, hits: [] };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(`${BASE_URL}/api/search/catalog`, {
      method: 'POST',
      headers: {
        ...API_HEADERS,
        'Content-Type': 'application/json',
        'Referer': `${BASE_URL}/katalog?q=${encodeURIComponent(String(query).trim())}`,
      },
      body: JSON.stringify({
        requests: [
          {
            indexName: 'anime',
            params: {
              query: String(query).trim(),
              hitsPerPage,
              page: 0,
            },
          },
        ],
      }),
      signal: controller.signal,
    });
    clearTimeout(timer);

    if (isServerMaintenanceStatus(res.status)) {
      return { ok: false, status: res.status, blocked: false, maintenance: true, hits: [] };
    }

    const text = await res.text();
    if (!res.ok || isBotBlocked(text, text.length)) {
      return { ok: false, status: res.status, blocked: res.status === 403 || isBotBlocked(text, text.length), maintenance: false, hits: [] };
    }

    const json = JSON.parse(text);
    const rawHits = json?.results?.[0]?.hits || [];
    const hits = rawHits
      .filter(h => h && h.slug)
      .map(h => ({
        url: `${BASE_URL}/anime/${h.slug}`,
        slug: h.slug,
        id: h.id || h.objectID || '',
        title: h.title?.primary || h.title?.romaji || h.title?.english || '',
        title_primary: h.title?.primary || '',
        title_romaji: h.title?.romaji || '',
        title_english: h.title?.english || '',
        format: h.type || '',
        year: h.year || null,
        episodeCount: h.episodeCount || 0,
        status: h.status || '',
        posterUrl: h.posterUrl || '',
        fromCatalogApi: true,
      }));

    return { ok: true, status: res.status, blocked: false, hits };
  } catch (err) {
    clearTimeout(timer);
    return { ok: false, status: 0, blocked: false, error: err.message, hits: [] };
  }
}

/**
 * Fetches full anime metadata JSON from tranimeizle.live/api/anime/{slug}
 * Contains externalLinks (including exact AniList & MyAnimeList IDs!)
 */
export async function fetchAnimeDetailApi(slugOrUrl, timeoutMs = 6000) {
  const slug = slugOrUrl && slugOrUrl.includes('/') ? extractSlugFromUrl(slugOrUrl) : String(slugOrUrl || '').trim();
  if (!slug) return null;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${BASE_URL}/api/anime/${encodeURIComponent(slug)}`, {
      method: 'GET',
      headers: {
        ...API_HEADERS,
        'Referer': `${BASE_URL}/anime/${encodeURIComponent(slug)}`,
      },
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!res.ok) return null;
    const text = await res.text();
    if (isBotBlocked(text, text.length)) return null;
    return JSON.parse(text);
  } catch (err) {
    clearTimeout(timer);
    return null;
  }
}

/**
 * Extracts exact AniList and MyAnimeList IDs from tranimeizle anime detail externalLinks
 */
export function extractExternalIds(animeDetail) {
  const result = { anilistId: null, malId: null };
  const links = animeDetail?.externalLinks;
  if (!Array.isArray(links)) return result;

  for (const link of links) {
    if (!link || !link.url) continue;
    const url = String(link.url);
    if (!result.anilistId && (link.provider === 'aniList' || /anilist\.co\/anime\//i.test(url))) {
      const m = url.match(/anilist\.co\/anime\/(\d+)/i);
      if (m) result.anilistId = parseInt(m[1], 10);
    }
    if (!result.malId && (link.provider === 'myAnimeList' || /myanimelist\.net\/anime\//i.test(url))) {
      const m = url.match(/myanimelist\.net\/anime\/(\d+)/i);
      if (m) result.malId = parseInt(m[1], 10);
    }
  }
  return result;
}

/**
 * Fetches full episode list JSON from tranimeizle.live/api/anime/{slug}/episodes?limit=3000
 * Returns exact irregular episode slugs for every published episode.
 */
export async function fetchEpisodesApi(slugOrUrl, timeoutMs = 9000) {
  const slug = slugOrUrl && slugOrUrl.includes('/') ? extractSlugFromUrl(slugOrUrl) : String(slugOrUrl || '').trim();
  if (!slug) return null;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${BASE_URL}/api/anime/${encodeURIComponent(slug)}/episodes?limit=3000`, {
      method: 'GET',
      headers: {
        ...API_HEADERS,
        'Referer': `${BASE_URL}/anime/${encodeURIComponent(slug)}`,
      },
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!res.ok) return null;
    const text = await res.text();
    if (isBotBlocked(text, text.length)) return null;
    const json = JSON.parse(text);
    const items = Array.isArray(json?.items) ? json.items : (Array.isArray(json) ? json : []);

    const epsByNum = new Map();
    for (const item of items) {
      if (!item || !item.slug) continue;
      const epNum = parseInt(item.number, 10);
      if (isNaN(epNum) || epNum <= 0) continue;

      const epUrl = `${BASE_URL}/${String(item.slug).replace(/^\/+/, '')}`;
      const rawTitle = item.naming?.titleEn || item.naming?.titleRomaji || item.title || `${epNum}. Bölüm`;
      const lowerSlug = String(item.slug).toLowerCase();
      if (lowerSlug.includes('ozel-bolum') || /[-_](?:ova|oad|sp)[-_]/i.test(lowerSlug)) {
        continue;
      }

      const thumb = item.thumbnailUrl
        ? (item.thumbnailUrl.startsWith('http') ? item.thumbnailUrl : `${BASE_URL}${item.thumbnailUrl.startsWith('/') ? '' : '/'}${item.thumbnailUrl}`)
        : '';

      if (!epsByNum.has(epNum)) {
        epsByNum.set(epNum, {
          number: epNum,
          title: rawTitle,
          url: epUrl,
          slug: item.slug,
          thumbnail: thumb,
          release_date: formatAiredAtTr(item.airedAt),
          filler: Boolean(item.filler),
          recap: Boolean(item.recap),
          fromApi: true,
        });
      }
    }

    const sorted = Array.from(epsByNum.values()).sort((a, b) => a.number - b.number);
    sorted.fromApi = true;
    sorted.totalCount = sorted.length;
    sorted.overviewUrl = `${BASE_URL}/anime/${slug}`;
    sorted.paginationLinks = [];
    return sorted;
  } catch (err) {
    clearTimeout(timer);
    return null;
  }
}

/**
 * Robust HTTP GET with timeout
 */
export async function fetchHtml(url, timeoutMs = 8000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(url, {
      method: 'GET',
      headers: MOBILE_HEADERS,
      signal: controller.signal,
    });
    clearTimeout(timer);

    const status = res.status;
    const html = await res.text();

    return { status, html, size: html.length, ok: res.ok };
  } catch (err) {
    clearTimeout(timer);
    return { status: 0, html: '', size: 0, error: err.message, ok: false };
  }
}

/**
 * Checks whether the response is a Bot Control / Challenge page or a real page
 */
export function isBotBlocked(html, size = 0) {
  if (!html) return true;
  const trimmed = String(html).trim();
  if (!trimmed) return true;

  // Valid JSON API payloads (e.g., empty Algolia catalog responses < 300 bytes) are NEVER HTML bot challenges
  if ((trimmed.startsWith('{') && trimmed.endsWith('}')) || (trimmed.startsWith('[') && trimmed.endsWith(']'))) {
    return false;
  }

  if (trimmed.length < 300) return true;

  const lower = trimmed.toLowerCase();
  if (
    lower.includes('<title>bot kontrol') ||
    lower.includes('<title>bağlantı doğrulaması') ||
    lower.includes('captcha-holder') ||
    lower.includes('icon-captcha') ||
    lower.includes('cf-turnstile') ||
    lower.includes('just a moment...') ||
    lower.includes('ddos-guard')
  ) {
    return true;
  }

  return false;
}

/**
 * Transforms an internal /explorer/ player URL to a direct .m3u8 stream URL
 * e.g. /explorer/UUID/HASH -> /plateau/UUID/HASH.m3u8
 */
export function transformExplorerToM3u8(url) {
  if (!url || typeof url !== 'string' || !url.includes('/explorer/')) return null;

  try {
    const match = url.match(/\/explorer\/([a-zA-Z0-9_-]+)\/([a-zA-Z0-9_-]+)/);
    if (match) {
      const uuid = match[1];
      const hash = match[2];
      const originMatch = url.match(/^(https?:\/\/[^\/]+)/);
      const origin = originMatch ? originMatch[1] : BASE_URL;
      return `${origin}/plateau/${uuid}/${hash}.m3u8`;
    }
  } catch (e) {
    console.warn('[Resolver] Failed to transform explorer URL:', e.message);
  }
  return null;
}

/**
 * Builds pinpoint search queries from AniList metadata:
 * 1. Exact AniList Romaji & English titles first (for 100% pinpoint catalog API hits)
 * 2. Exact season/title
 * 3. Clean base franchise titles (to retrieve all seasons/parts in one query)
 * 4. Synonyms fallback
 */
export function buildPinpointSearchQueries(animeInput, targetSeason = 1) {
  const animeInfo = typeof animeInput === 'object' && animeInput !== null
    ? animeInput
    : { title: String(animeInput || ''), title_romaji: String(animeInput || '') };

  const queries = [];
  const seenLower = new Set();
  const pushQuery = (q) => {
    const trimmed = String(q || '').replace(/\s+/g, ' ').trim();
    if (!trimmed || trimmed.length < 2) return;
    if (/^\d+[\s.]*(sezon|season)?$/i.test(trimmed)) return;
    const key = trimmed.toLowerCase();
    if (!seenLower.has(key)) {
      seenLower.add(key);
      queries.push(trimmed);
    }
  };

  // 1. Exact AniList titles FIRST (tranimeizle.live indexes exact AniList romaji & english titles!)
  pushQuery(animeInfo.title_romaji);
  pushQuery(animeInfo.title_english);
  pushQuery(animeInfo.season_title);
  pushQuery(animeInfo.title);
  pushQuery(animeInfo.orijinal_ad);

  // 2. Clean base franchise queries (guaranteed to return all seasons/parts of the franchise)
  const rawBaseList = [
    animeInfo.title_romaji,
    animeInfo.title_english,
    animeInfo.franchise_title,
    animeInfo.parent_title,
    animeInfo.title,
  ].filter(Boolean);

  for (const raw of rawBaseList) {
    const clean = getCleanSearchQuery(raw);
    if (clean && clean.length >= 3) pushQuery(clean);
    const franBase = getFranchiseBaseTitle(raw);
    if (franBase && franBase.length >= 3) pushQuery(franBase);
    // Short core title for long subtitles / light-novel titles
    const beforeColon = String(raw).split(/[:：–—]/)[0].trim();
    if (beforeColon && beforeColon.length >= 4 && beforeColon.length < String(raw).length - 3) {
      pushQuery(getCleanSearchQuery(beforeColon) || beforeColon);
    }
    const words = (clean || '').split(/\s+/).filter(Boolean);
    if (words.length > 5) {
      pushQuery(words.slice(0, 4).join(' '));
    }
  }

  // 3. ALL Latin/ASCII synonyms (filter non-Latin scripts BEFORE slicing so CJK/Cyrillic/Arabic synonyms never crowd out short names like "Hyakkano", "KonoSuba", "Roshidere", "DanMachi")
  if (Array.isArray(animeInfo.synonyms)) {
    const isLatinReadable = (s) => {
      const str = String(s || '').trim();
      if (str.length < 2 || str.length > 90) return false;
      // Exclude CJK, Hangul, Cyrillic, Arabic, Thai, Hebrew
      if (/[\u0400-\u04ff\u0590-\u06ff\u0e00-\u0e7f\u3000-\u9fff\uac00-\ud7af]/.test(str)) return false;
      return /[a-zA-Z]{2,}/.test(normalizeTurkish(str));
    };

    const latinSynonyms = animeInfo.synonyms
      .filter(isLatinReadable)
      .map(s => String(s).replace(/\s+/g, ' ').trim())
      .sort((a, b) => a.length - b.length); // Try concise iconic aliases first

    latinSynonyms.slice(0, 10).forEach(s => {
      pushQuery(s);
      const cleanSyn = getCleanSearchQuery(s);
      if (cleanSyn && cleanSyn.length >= 3) pushQuery(cleanSyn);
      const franSyn = getFranchiseBaseTitle(s);
      if (franSyn && franSyn.length >= 3) pushQuery(franSyn);
    });
  }

  return queries.slice(0, 18);
}

/**
 * 1. Search Tranimeizle and pick the best pinpoint-matching anime overview URL
 */
export async function searchTranimeizleMatch(animeInfo) {
  const targetSeason = parseInt(animeInfo?.season_number || animeInfo?.seasonNumber || detectSeasonNumber(animeInfo?.season_title || animeInfo?.title_romaji || animeInfo?.title, 1), 10) || 1;
  const queriesToTry = buildPinpointSearchQueries(animeInfo, targetSeason);
  const aggregatedByUrl = new Map();

  for (const query of queriesToTry) {
    // Primary: tranimeizle.live JSON Catalog API (fast, structured, exact Romaji/English titles)
    const apiRes = await searchCatalogApi(query, 36);
    if (apiRes.ok && apiRes.hits.length > 0) {
      apiRes.hits.forEach(h => {
        if (!aggregatedByUrl.has(h.url)) aggregatedByUrl.set(h.url, h);
      });

      const verified = await matchAndVerifyCandidate(Array.from(aggregatedByUrl.values()), targetSeason, animeInfo);
      if (verified && (verified.verifiedById || verified.exactTitleMatch)) {
        return verified.url;
      }
    }
    if (apiRes.blocked) break;
  }

  if (aggregatedByUrl.size > 0) {
    const best = await matchAndVerifyCandidate(Array.from(aggregatedByUrl.values()), targetSeason, animeInfo);
    if (best && best.url) return best.url;
  }

  // Direct slug probe fallback for titles unindexed in Algolia
  const probed = await probeDirectSlugsApi(animeInfo, targetSeason);
  if (probed && probed.url) return probed.url;

  // Legacy HTML fallback
  for (const query of queriesToTry.slice(0, 2)) {
    const searchUrl = `${BASE_URL}/katalog?q=${encodeURIComponent(query)}`;
    try {
      const { html, size, ok } = await fetchHtml(searchUrl);
      if (!ok || isBotBlocked(html, size)) continue;
      const candidateLinks = parseSearchResultsHtml(html);
      if (candidateLinks.length > 0) {
        const bestMatch = matchCandidateForSeason(candidateLinks, targetSeason, animeInfo);
        if (bestMatch) return bestMatch;
      }
    } catch (err) {
      console.warn(`[Resolver] Search error for "${query}":`, err.message);
    }
  }

  return null;
}

/**
 * Extracts candidate anime overview links from search HTML
 * Supports both new Nuxt /katalog cards and legacy .flx-block HTML
 */
export function parseSearchResultsHtml(html) {
  const candidates = [];
  const seen = new Set();

  if (!html) return candidates;

  // Pattern 0: New Nuxt /katalog cards (<a href="/anime/..."><h3>Title</h3>...</a>)
  const nuxtCardRegex = /<a[^>]+href=["'](\/anime\/[^"'?#]+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let nMatch;
  while ((nMatch = nuxtCardRegex.exec(html)) !== null) {
    let href = nMatch[1].trim();
    const content = nMatch[2];
    if (href.includes('-bolum') || href.includes('/arama') || href.includes('/katalog')) continue;
    href = `${BASE_URL}${href}`;
    if (seen.has(href)) continue;

    const h3Match = content.match(/<h3[^>]*>([\s\S]*?)<\/h3>/i);
    const altMatch = content.match(/alt=["']([^"']+)["']/i);
    let title = h3Match ? h3Match[1].replace(/<[^>]*>/g, '').trim() : (altMatch ? altMatch[1].trim() : '');
    if (!title) {
      title = content.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
    }
    if (title && title.length > 1 && title.length < 180) {
      seen.add(href);
      candidates.push({ url: href, slug: extractSlugFromUrl(href), title });
    }
  }

  // Pattern 1: flx-block cards (legacy Tranimeizle search results)
  const blockRegex = /<div[^>]*class=["'][^"']*flx-block[^"']*["'][^>]*data-href=["']([^"']+)["']/gi;
  let blockMatch;
  while ((blockMatch = blockRegex.exec(html)) !== null) {
    let href = blockMatch[1].trim();
    if (href.startsWith('/')) href = `${BASE_URL}${href}`;
    if (!href.includes('/anime/') || href.includes('-bolum') || seen.has(href)) continue;

    const idx = blockMatch.index;
    const slice = html.slice(idx, idx + 1500);
    const h4Match = slice.match(/<h4>([^<]+)<\/h4>/i);
    const chipMatch = slice.match(/<span[^>]*class=["']info-chip(?:\s+pull-right)?["']>([^<]+)<\/span>/i);
    const format = chipMatch ? chipMatch[1].trim() : '';

    let title = h4Match ? h4Match[1].trim() : '';
    if (!title) {
      const altMatch = slice.match(/alt=["']([^"']+)["']/i);
      title = altMatch ? altMatch[1].trim() : '';
    }

    if (title) {
      seen.add(href);
      candidates.push({ url: href, slug: extractSlugFromUrl(href), title, format });
    }
  }

  // Pattern 2: Fallback to all <a href="/anime/..."> tags
  const aRegex = /<a\s+[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let match;
  while ((match = aRegex.exec(html)) !== null) {
    let href = match[1].trim();
    const content = match[2];

    if (
      !href ||
      href.startsWith('#') ||
      href.startsWith('javascript:') ||
      !href.includes('/anime/') ||
      href.includes('-bolum') ||
      href.includes('/arama') ||
      href.includes('/katalog') ||
      href.includes('/kategori') ||
      href === '/'
    ) {
      continue;
    }

    if (href.startsWith('/')) href = `${BASE_URL}${href}`;
    if (seen.has(href)) continue;

    const titleMatch = content.match(/<h[1-6][^>]*>([\s\S]*?)<\/h[1-6]>/i) ||
                       content.match(/class=["'][^"']*title[^"']*["'][^>]*>([\s\S]*?)<\/[^>]+>/i) ||
                       content.match(/alt=["']([^"']+)["']/i);

    let title = '';
    if (titleMatch) {
      title = titleMatch[1].replace(/<[^>]*>/g, '').trim();
    } else {
      title = content.replace(/<[^>]*>/g, '').trim();
    }

    if (title && title.length > 1 && title.length < 150) {
      seen.add(href);
      candidates.push({ url: href, slug: extractSlugFromUrl(href), title });
    }
  }

  return candidates;
}

/**
 * Normalizes title string for high-precision comparisons
 */
export function normalizeAnimeTitle(str) {
  if (!str) return '';
  return str
    .toLowerCase()
    .replace(/&amp;/g, '&')
    .replace(/&#039;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/\bthe\s+final\s+season\b/gi, 'season 4')
    .replace(/\bfinal\s+season\b/gi, 'season 4')
    .replace(/\b(?:season|sezon)\s*iii\b/gi, 'sezon 3')
    .replace(/\b(?:season|sezon)\s*ii\b/gi, 'sezon 2')
    .replace(/\b(?:season|sezon)\s*iv\b/gi, 'sezon 4')
    .replace(/\b(?:season|sezon)\s*v\b/gi, 'sezon 5')
    .replace(/\b(?:season|sezon)\s*vi\b/gi, 'sezon 6')
    .replace(/\biii\b/gi, '3')
    .replace(/\bii\b/gi, '2')
    .replace(/\biv\b/gi, '4')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Classifies anime format dynamically into 'MOVIE', 'SPECIAL', or 'TV'
 * Works with AniList metadata objects, format strings, Tranimeizle candidates or titles
 */
export function classifyAnimeFormat(item) {
  if (!item) return 'TV';
  let raw = '';
  if (typeof item === 'object' && item !== null) {
    if (item.format) {
      const f = String(item.format).toUpperCase();
      if (['SPECIAL', 'OVA', 'MUSIC'].includes(f)) return 'SPECIAL';
      if (f === 'MOVIE') return 'MOVIE';
      if (['TV', 'TV_SHORT', 'ONA'].includes(f)) return 'TV';
    }
    raw = `${item.title || ''} ${item.title_romaji || ''} ${item.title_english || ''} ${item.url || ''} ${item.label || ''}`;
  } else {
    raw = String(item);
  }
  const low = normalizeTurkish(raw).toLowerCase();

  // Explicit Special / OVA markers that ALWAYS qualify as SPECIAL
  const isExplicitSpecial = /\bozel\s*bolum\b/i.test(low) ||
                            /\bspecial\s*episode\b/i.test(low) ||
                            /\b(?:ova|oad)\b/i.test(low) ||
                            /[-_](?:ova|oad|recap|offline|chibi|omake)[-_]/i.test(low) ||
                            low.includes('offline') ||
                            low.includes('omake') ||
                            low.includes('chibi') ||
                            low.includes('picture drama') ||
                            low.includes('audio drama') ||
                            low.includes('drama cd') ||
                            low.includes('recap') ||
                            low.includes('ozet') ||
                            low.includes('soushuuhen') ||
                            low.includes('parody') ||
                            low.includes('parodi') ||
                            low.includes('extra edition');

  if (isExplicitSpecial) {
    return 'SPECIAL';
  }

  // If item has explicit TV season marker, it is CANON TV, not a special
  const hasExplicitSeason = /\b(\d+)\s*\.?\s*(?:st|nd|rd|th)?\s*(?:sezon|season)\b/i.test(low) ||
                            /\b(?:sezon|season)\s*\d+\b/i.test(low) ||
                            /\bs\d{1,2}\b/i.test(low);
  if (hasExplicitSeason) {
    return 'TV';
  }

  // Check Movie patterns
  if (
    low.includes('movie') ||
    low.includes('filmi') ||
    low.includes('filmler') ||
    low.includes('film-izle') ||
    low.includes('filmi-izle') ||
    low.includes('gekijouban') ||
    /\bfilm\b/i.test(low)
  ) {
    return 'MOVIE';
  }

  // Contextual check: "özel sınav" (special exam) or "özel ders" is NOT a special anime format
  const isSpecialContextOnly = /\bozel\s*(?:sinav|ders|guc|kuvvet|harekat|tim|operasyon)\b/i.test(low) ||
                               /\bspecial\s*(?:exam|ops|operations|forces|force|power|powers|lesson|class|assignment)\b/i.test(low);

  if (!isSpecialContextOnly) {
    if (
      low.includes('special') ||
      low.includes('specials') ||
      low.includes('ozel') ||
      low.includes('side story') ||
      low.includes('tokubetsu') ||
      low.includes('petit') ||
      low.includes('puchi') ||
      low.includes('bonus') ||
      low.includes('extras') ||
      low.includes('short anime') ||
      low.includes('kisa anime') ||
      /\bsp\b/i.test(low) ||
      /[-_](?:sp|special|ozel)[-_]/i.test(low)
    ) {
      return 'SPECIAL';
    }
  }

  return 'TV';
}

/**
 * Checks if item represents a special, OVA, OAD, ONA, or recap
 */
export function isSpecial(item) {
  if (!item) return false;
  return classifyAnimeFormat(item) === 'SPECIAL';
}

/**
 * Checks if item represents a full anime movie
 */
export function isMovie(item) {
  if (!item) return false;
  return classifyAnimeFormat(item) === 'MOVIE';
}

/**
 * Checks if title or URL represents a movie (Specials are strictly excluded!)
 */
export function isMovieOrOva(titleOrUrl) {
  if (!titleOrUrl) return false;
  return isMovie(titleOrUrl);
}

function levenshteinDistance(s1, s2) {
  if (s1 === s2) return 0;
  if (s1.length === 0) return s2.length;
  if (s2.length === 0) return s1.length;
  const v0 = new Array(s2.length + 1);
  const v1 = new Array(s2.length + 1);
  for (let i = 0; i < s2.length + 1; i++) v0[i] = i;
  for (let i = 0; i < s1.length; i++) {
    v1[0] = i + 1;
    for (let j = 0; j < s2.length; j++) {
      const cost = s1[i] === s2[j] ? 0 : 1;
      v1[j + 1] = Math.min(v1[j] + 1, v0[j + 1] + 1, v0[j] + cost);
    }
    for (let j = 0; j <= s2.length; j++) v0[j] = v1[j];
  }
  return v1[s2.length];
}

function stringSimilarityRatio(str1, str2) {
  const s1 = (str1 || '').replace(/\s+/g, '');
  const s2 = (str2 || '').replace(/\s+/g, '');
  if (!s1 || !s2) return 0;
  if (s1 === s2) return 1.0;
  const maxLen = Math.max(s1.length, s2.length);
  if (maxLen === 0) return 1.0;
  const dist = levenshteinDistance(s1, s2);
  return Math.max(0, (maxLen - dist) / maxLen);
}

/**
/**
 * Extracts subtitle tokens that differentiate seasons (e.g. Shiratorizawa, To the Top)
 */
export function getSubtitleTokens(title, franchiseTitle = '') {
  const fullNorm = normalizeAnimeTitle(title);
  const franNorm = normalizeAnimeTitle(franchiseTitle);
  const franSet = new Set(franNorm.split(' '));
  return fullNorm.split(' ').filter(t => t.length > 1 && !franSet.has(t) && !/^(season|sezon|izle|anime|bitti|devam|tv|ediyor)$/i.test(t));
}

/**
 * Normalizes Turkish characters to their ASCII equivalents
 */
export function normalizeTurkish(str) {
  if (!str) return '';
  return str
    .replace(/İ/g, 'i')
    .replace(/I/g, 'i')
    .replace(/ı/g, 'i')
    .replace(/ğ/g, 'g')
    .replace(/Ğ/g, 'g')
    .replace(/ü/g, 'u')
    .replace(/Ü/g, 'u')
    .replace(/ş/g, 's')
    .replace(/Ş/g, 's')
    .replace(/ö/g, 'o')
    .replace(/Ö/g, 'o')
    .replace(/ç/g, 'c')
    .replace(/Ç/g, 'c');
}

/**
 * Extracts season number from title, slug or metadata with Roman numeral and final season support
 */
export function detectSeasonNumber(titleOrUrl, fallback = 1) {
  if (!titleOrUrl) return fallback;
  const raw = String(titleOrUrl);
  const full = normalizeTurkish(raw).toLowerCase().replace(/[^a-z0-9]/g, ' ').replace(/\s+/g, ' ').trim();

  // Classroom of the Elite franchise handling: "2-nensei" / "2. Sınıf" / "2nd Year" is Season 4!
  if (/youkoso|classroom\s*of\s*the\s*elite/i.test(full)) {
    if (/4th\s*season|4\s*sezon|\bseason\s*4\b|\bsezon\s*4\b/i.test(full)) return 4;
    if (/2\s*nensei|2\s*sinif|2nd\s*year|second\s*year/i.test(full)) return 4;
    if (/3rd\s*season|3\s*sezon|\bseason\s*3\b|\bsezon\s*3\b/i.test(full)) return 3;
    if (/2nd\s*season|2\s*sezon|\bseason\s*2\b|\bsezon\s*2\b/i.test(full)) return 2;
    if (/1st\s*season|1\s*sezon|\bseason\s*1\b|\bsezon\s*1\b/i.test(full)) return 1;
  }

  // 1. Explicit prefix season markers (e.g. 4. Sezon, 4th Season, 4 Sezon)
  const mPref = full.match(/\b(\d+)(?:st|nd|rd|th)?\s*(?:sezon|season)\b/) || full.match(/\bs(\d{1,2})\b/);
  if (mPref) return parseInt(mPref[1], 10);

  // 2. Explicit suffix season markers (e.g. Sezon 4, Season 4)
  const mSuff = full.match(/\b(?:season|sezon)\s*(\d+)(?!\s*(?:sinif|nensei|grade|year|part|cour|kisim|gakki))\b/);
  if (mSuff) return parseInt(mSuff[1], 10);

  // 3. Ordinals and Roman Numerals (ensure NOT followed by part/year/grade/gakki)
  const notFollowedBySubUnit = '(?!\s*(?:part|cour|kisim|sinif|nensei|grade|year|semester|gakki|stage|round|half))';

  if (new RegExp('\\b(?:x|10th)\\b' + notFollowedBySubUnit, 'i').test(full)) return 10;
  if (new RegExp('\\b(?:ix|9th)\\b' + notFollowedBySubUnit, 'i').test(full)) return 9;
  if (new RegExp('\\b(?:viii|8th)\\b' + notFollowedBySubUnit, 'i').test(full)) return 8;
  if (new RegExp('\\b(?:vii|7th)\\b' + notFollowedBySubUnit, 'i').test(full)) return 7;
  if (new RegExp('\\b(?:vi|6th)\\b' + notFollowedBySubUnit, 'i').test(full)) return 6;
  if (new RegExp('\\b(?:v|5th)\\b' + notFollowedBySubUnit, 'i').test(full)) return 5;
  if (new RegExp('\\b(?:iv|4th)\\b' + notFollowedBySubUnit, 'i').test(full)) return 4;
  if (new RegExp('\\b(?:iii|3rd)\\b' + notFollowedBySubUnit, 'i').test(full)) return 3;
  if (new RegExp('\\b(?:ii|2nd)\\b' + notFollowedBySubUnit, 'i').test(full)) return 2;

  return fallback;
}

/**
 * High-precision season detection for candidate cards (Zero-Tolerance: only explicit season markers)
 */
export function detectCandidateSeason(candTitle, candUrl, fallback = 1) {
  const raw = `${candTitle || ''} ${candUrl || ''}`;
  const full = normalizeTurkish(raw).toLowerCase().replace(/[^a-z0-9]/g, ' ').replace(/\s+/g, ' ').trim();

  // Classroom of the Elite franchise handling: "2-nensei" / "2. Sınıf" / "2nd Year" is Season 4!
  if (/youkoso|classroom\s*of\s*the\s*elite/i.test(full)) {
    if (/4th\s*season|4\s*sezon|\bseason\s*4\b|\bsezon\s*4\b/i.test(full)) return 4;
    if (/2\s*nensei|2\s*sinif|2nd\s*year|second\s*year/i.test(full)) return 4;
    if (/3rd\s*season|3\s*sezon|\bseason\s*3\b|\bsezon\s*3\b/i.test(full)) return 3;
    if (/2nd\s*season|2\s*sezon|\bseason\s*2\b|\bsezon\s*2\b/i.test(full)) return 2;
    if (/1st\s*season|1\s*sezon|\bseason\s*1\b|\bsezon\s*1\b/i.test(full)) return 1;
  }

  // 1. Explicit prefix season markers (e.g. 4. Sezon, 4th Season, 4 Sezon)
  const mPref = full.match(/\b(\d+)(?:st|nd|rd|th)?\s*(?:sezon|season)\b/) || full.match(/\bs(\d{1,2})\b/);
  if (mPref) return parseInt(mPref[1], 10);

  // 2. Explicit suffix season markers (e.g. Sezon 4, Season 4)
  const mSuff = full.match(/\b(?:season|sezon)\s*(\d+)(?!\s*(?:sinif|nensei|grade|year|part|cour|kisim|gakki))\b/);
  if (mSuff) return parseInt(mSuff[1], 10);

  // 3. Ordinals and Roman Numerals (ensure NOT followed by part/year/grade/gakki)
  const notFollowedBySubUnit = '(?!\s*(?:part|cour|kisim|sinif|nensei|grade|year|semester|gakki|stage|round|half))';

  if (new RegExp('\\b(?:x|10th)\\b' + notFollowedBySubUnit, 'i').test(full)) return 10;
  if (new RegExp('\\b(?:ix|9th)\\b' + notFollowedBySubUnit, 'i').test(full)) return 9;
  if (new RegExp('\\b(?:viii|8th)\\b' + notFollowedBySubUnit, 'i').test(full)) return 8;
  if (new RegExp('\\b(?:vii|7th)\\b' + notFollowedBySubUnit, 'i').test(full)) return 7;
  if (new RegExp('\\b(?:vi|6th)\\b' + notFollowedBySubUnit, 'i').test(full)) return 6;
  if (new RegExp('\\b(?:v|5th)\\b' + notFollowedBySubUnit, 'i').test(full)) return 5;
  if (new RegExp('\\b(?:iv|4th)\\b' + notFollowedBySubUnit, 'i').test(full)) return 4;
  if (new RegExp('\\b(?:iii|3rd)\\b' + notFollowedBySubUnit, 'i').test(full)) return 3;
  if (new RegExp('\\b(?:ii|2nd)\\b' + notFollowedBySubUnit, 'i').test(full)) return 2;

  // No explicit season marker
  return fallback;
}

/**
 * Extracts part/kısım/cour number (e.g. 2. Kısım, Part 2, Cour 2, Kanketsu-hen)
 */
export function detectPartNumber(titleOrUrl, fallback = 1, secondaryUrl = '') {
  if (!titleOrUrl && !secondaryUrl) return fallback;

  const parsePart = (str) => {
    if (!str) return null;
    const clean = normalizeTurkish(String(str)).toLowerCase().replace(/[^a-z0-9]/g, ' ').replace(/\s+/g, ' ').trim();
    if (clean.includes('kanketsu hen') || clean.includes('final chapters')) return 3;
    if (/\b(?:2nd|second)\s*(?:part|cour|kisim)\b/.test(clean)) return 2;
    if (/\b(?:3rd|third)\s*(?:part|cour|kisim)\b/.test(clean)) return 3;
    if (/\b(?:4th|fourth)\s*(?:part|cour|kisim)\b/.test(clean)) return 4;
    const m = clean.match(/\b(?:part|cour|kisim)\s*(\d+)\b/) ||
              clean.match(/\b(\d+)\s*(?:kisim|part|cour)\b/);
    if (m) return parseInt(m[1], 10);
    return null;
  };

  const primaryPart = parsePart(titleOrUrl);
  if (primaryPart !== null) return primaryPart;

  // If primary title explicitly specifies a season (e.g. 2. Sezon) without a part,
  // it is Part 1! Do NOT let a secondary URL typo (e.g. part-2) override the title!
  const tClean = normalizeTurkish(String(titleOrUrl)).toLowerCase();
  if (/\b\d+\s*\.?\s*sezon\b/.test(tClean) || /\bseason\s*\d+\b/.test(tClean) || /\bs\d{1,2}\b/.test(tClean)) {
    return 1;
  }

  if (secondaryUrl) {
    const secondaryPart = parsePart(secondaryUrl);
    if (secondaryPart !== null) return secondaryPart;
  }

  return fallback;
}

/**
 * Strict exact-comparison title normalizer (preserves season/part words & numbers without rewriting)
 */
export function normalizeExactTitle(str) {
  if (!str) return '';
  return normalizeTurkish(String(str))
    .toLowerCase()
    .replace(/&amp;/g, '&')
    .replace(/&#039;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Checks whether candidate has an exact pinpoint title match against AniList Romaji/English/Title
 */
export function hasPinpointTitleMatch(candidate, animeInfo) {
  if (!candidate || !animeInfo) return false;
  const candExactList = [
    candidate.title_romaji,
    candidate.title_english,
    candidate.title_primary,
    candidate.title,
  ].map(normalizeExactTitle).filter(t => t.length >= 2);

  const targetExactList = [
    animeInfo.title_romaji,
    animeInfo.title_english,
    animeInfo.season_title,
    animeInfo.title,
  ].map(normalizeExactTitle).filter(t => t.length >= 2);

  for (const ct of candExactList) {
    if (targetExactList.includes(ct)) return true;
  }
  return false;
}

/**
 * High-precision candidate scoring against AniList metadata (Romaji, English, synonyms, season, format, year)
 */
export function scoreCandidateAgainstAniList(candidate, animeInput, targetSeason = 1) {
  const animeInfo = typeof animeInput === 'object' && animeInput !== null
    ? animeInput
    : { title: String(animeInput || ''), title_romaji: String(animeInput || '') };

  const candTitlePrimary = candidate.title_primary || candidate.title || '';
  const candTitleRomaji = candidate.title_romaji || '';
  const candTitleEnglish = candidate.title_english || '';
  const candTitle = [candTitlePrimary, candTitleRomaji, candTitleEnglish].filter(Boolean).join(' ') || '';
  const candUrl = candidate.url || '';
  const candText = `${candTitle} ${candUrl}`;
  const candNorm = normalizeAnimeTitle(candText);
  const candTokens = tokenizeTitleClient(candText);

  // Collect all expected title variants from AniList
  const expectedTitles = [];
  if (animeInfo.title_romaji) expectedTitles.push(animeInfo.title_romaji);
  if (animeInfo.title_english && !expectedTitles.includes(animeInfo.title_english)) expectedTitles.push(animeInfo.title_english);
  if (animeInfo.season_title && !expectedTitles.includes(animeInfo.season_title)) expectedTitles.push(animeInfo.season_title);
  if (animeInfo.title && !expectedTitles.includes(animeInfo.title)) expectedTitles.push(animeInfo.title);
  if (animeInfo.orijinal_ad && !expectedTitles.includes(animeInfo.orijinal_ad)) expectedTitles.push(animeInfo.orijinal_ad);
  if (Array.isArray(animeInfo.synonyms)) {
    animeInfo.synonyms.slice(0, 10).forEach(s => {
      if (s && !expectedTitles.includes(s)) expectedTitles.push(s);
    });
  }

  // Format classification
  const candFormat = classifyAnimeFormat(candidate);
  const targetFormat = classifyAnimeFormat(animeInfo);

  // STRICT RULE: If candidate is a special, strictly eliminate it (-999999) - specials are never wanted!
  if (candFormat === 'SPECIAL' || isSpecial(candidate)) {
    return -999999;
  }

  const hasExplicitTvSeason = /[-_](\d+)[-_](?:sezon|season)/i.test(candText) ||
                              /(\d+)\s*\.?\s*(?:sezon|season)/i.test(candText) ||
                              /(?:sezon|season)\s*(\d+)/i.test(candText) ||
                              /\b(?:2nd|3rd|4th|5th|6th|7th|8th)\s*season\b/i.test(candText) ||
                              /[-_](?:2nd|3rd|4th|5th|6th|7th|8th)[-_]season/i.test(candText);

  if (targetFormat === 'TV' && (candFormat === 'MOVIE' || isMovie(candidate))) {
    return -999999;
  }
  if (targetFormat === 'MOVIE' && hasExplicitTvSeason && candFormat !== 'MOVIE') {
    return -999999;
  }

  // Check exact pinpoint title match on structured Romaji / English / Primary fields!
  const targetRomajiExact = normalizeExactTitle(animeInfo.title_romaji);
  const targetEnglishExact = normalizeExactTitle(animeInfo.title_english);
  const targetPrimaryExact = normalizeExactTitle(animeInfo.season_title || animeInfo.title);
  const candRomajiExact = normalizeExactTitle(candTitleRomaji);
  const candEnglishExact = normalizeExactTitle(candTitleEnglish);
  const candPrimaryExact = normalizeExactTitle(candTitlePrimary);

  let exactPinpointBonus = 0;
  if (targetRomajiExact && candRomajiExact && targetRomajiExact === candRomajiExact) {
    exactPinpointBonus = 10000;
  } else if (targetEnglishExact && candEnglishExact && targetEnglishExact === candEnglishExact) {
    exactPinpointBonus = 10000;
  } else if (
    (targetRomajiExact && (candPrimaryExact === targetRomajiExact || candEnglishExact === targetRomajiExact)) ||
    (targetEnglishExact && (candPrimaryExact === targetEnglishExact || candRomajiExact === targetEnglishExact)) ||
    (targetPrimaryExact && (candPrimaryExact === targetPrimaryExact || candRomajiExact === targetPrimaryExact || candEnglishExact === targetPrimaryExact))
  ) {
    exactPinpointBonus = 8000;
  }

  // Year alignment bonus / penalty (critical for remakes & multi-season entries)
  const targetYear = parseInt(animeInfo.startYear || animeInfo.seasonYear || animeInfo.startDate?.year, 10) || 0;
  const candYear = parseInt(candidate.year, 10) || 0;
  let yearScore = 0;
  if (targetYear > 1950 && candYear > 1950) {
    const diff = Math.abs(targetYear - candYear);
    if (diff === 0) yearScore = 1500;
    else if (diff === 1) yearScore = 300;
    else yearScore = -1200;
  }

  // If we have an exact Romaji/English pinpoint match AND compatible format (and not wildly different remake year),
  // return immediately with top priority so named seasons without "2. Sezon" are NEVER falsely disqualified!
  if (exactPinpointBonus >= 8000 && !(targetYear > 1950 && candYear > 1950 && Math.abs(targetYear - candYear) >= 3)) {
    return exactPinpointBonus + yearScore + 2500;
  }

  const targetPart = animeInfo.part_number || detectPartNumber(animeInfo.title || animeInfo.season_title, 1);
  const isTargetFinal = Boolean(animeInfo.is_final || /\bfinal\b/i.test(animeInfo.title || animeInfo.season_title));

  const candExplicitSeason = detectCandidateSeason(candTitle, candUrl, 0);
  const candPart = detectPartNumber(candTitle, 1, candUrl);
  const candIsFinal = /\b(?:the\s+)?final(?:\s+sezon|\s+season)?\b/i.test(`${candTitle} ${candUrl}`) ||
                      /[-_]final[-_]/i.test(candUrl) ||
                      candTitle.toLowerCase().includes('final');

  // Named Season Detection
  const targetHasExplicitSeason = hasExplicitSeasonNumber(animeInfo.season_title || animeInfo.title);
  const franBaseTitle = animeInfo.franchise_title || animeInfo.parent_title || getFranchiseBaseTitle(animeInfo.title_romaji || animeInfo.title);
  const franBaseTokens = getFranchiseBaseTitle(franBaseTitle).toLowerCase().split(/[^a-z0-9]+/).filter(t => t.length >= 2);
  const targetDistinctTokens = getDistinctSeasonTokens(animeInfo, franBaseTokens);
  const isNamedTarget = !targetHasExplicitSeason && targetDistinctTokens.length > 0;

  let candSeason = candExplicitSeason;
  let namedSeasonMatched = false;

  if (candSeason === 0) {
    if (candIsFinal && isTargetFinal) {
      candSeason = targetSeason;
    } else if (isNamedTarget) {
      const candTokenSet = new Set(candTokens);
      const matchesDistinct = targetDistinctTokens.every(t => candTokenSet.has(t) || (t.length > 1 && candNorm.includes(t)));
      if (matchesDistinct) {
        candSeason = targetSeason;
        namedSeasonMatched = true;
      } else {
        candSeason = 1;
      }
    } else {
      candSeason = 1;
    }
  }

  // STRICT ZERO-TOLERANCE SEASON & PART CHECK FOR TV SERIES:
  let seasonScore = 0;
  if (targetFormat === 'TV') {
    if (candSeason !== targetSeason) {
      return -999999;
    }

    if (!isNamedTarget && targetSeason === 1) {
      const candTokenSet = new Set(candTokens);
      for (const tok of KNOWN_SEQUEL_TOKENS) {
        if (candTokenSet.has(tok)) {
          return -999999;
        }
      }
    }

    if (targetPart > 1 && candPart !== targetPart) {
      return -999999;
    }
    if (targetPart === 1 && candPart > 1) {
      return -999999;
    }

    seasonScore += 2500;
    if (namedSeasonMatched) {
      seasonScore += 1500;
    }

    if (isTargetFinal && candIsFinal) {
      seasonScore += 1200;
    } else if (!isTargetFinal && candIsFinal) {
      seasonScore -= 800;
    }
  } else if (targetFormat === 'MOVIE') {
    if (candFormat === 'MOVIE' || isMovie(candidate) || !hasExplicitTvSeason) {
      seasonScore += 2500;
    } else {
      return -999999;
    }
  }

  // Multi-Language Franchise verification across ALL AniList title variants (Romaji, English, Synonyms)
  let franchiseMatched = false;
  for (const exp of expectedTitles) {
    const expClean = getCleanSearchQuery(exp);
    const expNorm = normalizeAnimeTitle(expClean);
    const expTokens = tokenizeTitleClient(expNorm);
    if (expTokens.length > 0) {
      const matched = expTokens.filter(t => candNorm.includes(t));
      if (matched.length > 0) {
        franchiseMatched = true;
        break;
      }
    }
  }
  if (!franchiseMatched && expectedTitles.length > 0) {
    return -99999;
  }

  // Compare EVERY candidate title field (primary, romaji, english) against ALL AniList title variants
  const candVariants = [candTitleRomaji, candTitleEnglish, candTitlePrimary].filter(t => t && t.length >= 2);
  if (candVariants.length === 0) candVariants.push(candUrl);

  let bestTitleScore = 0;
  for (const candVar of candVariants) {
    const candTitleNorm = normalizeAnimeTitle(candVar);
    const candTitleTokens = tokenizeTitleClient(candVar);

    for (const expected of expectedTitles) {
      const expNorm = normalizeAnimeTitle(expected);
      const expTokens = tokenizeTitleClient(expected);
      if (expTokens.length === 0) continue;

      const sim = stringSimilarityRatio(candTitleNorm, expNorm);
      let titleScore = sim * 500;

      if (candTitleNorm === expNorm) {
        titleScore += 1000;
      }

      let overlapCount = 0;
      const expSet = new Set(expTokens);
      const matchedTokens = new Set();
      candTitleTokens.forEach(t => {
        if (expSet.has(t) && !matchedTokens.has(t)) {
          matchedTokens.add(t);
          overlapCount++;
        }
      });

      const recall = overlapCount / expTokens.length;
      const precision = candTitleTokens.length > 0 ? (overlapCount / candTitleTokens.length) : 0;
      const f1 = (precision + recall) > 0 ? (2 * precision * recall) / (precision + recall) : 0;
      titleScore += f1 * 500;

      if (candTitleNorm.includes(expNorm) || expNorm.includes(candTitleNorm)) {
        titleScore += 250;
      }

      if (candTitleTokens.length > expTokens.length) {
        const extraTokens = candTitleTokens.filter(t => !expSet.has(t));
        titleScore -= extraTokens.length * 100;
      }

      if (titleScore > bestTitleScore) {
        bestTitleScore = titleScore;
      }
    }
  }

  // STRICT GUARD: Never match an unrelated anime solely on matching year or season number!
  if (exactPinpointBonus === 0 && bestTitleScore < 450) {
    return -999999;
  }

  return exactPinpointBonus + yearScore + seasonScore + bestTitleScore;
}

/**
 * Ranks candidates AND verifies top candidates against tranimeizle.live's exact AniList / MAL externalLinks IDs.
 * Guarantees 100% pinpoint ("nokta atışı") selection across seasons, parts, named sequels, and remakes.
 */
export async function matchAndVerifyCandidate(candidates, seasonNumber = 1, animeInput = '') {
  if (!candidates || candidates.length === 0) return null;
  const targetSeason = parseInt(seasonNumber, 10) || 1;
  const animeInfo = typeof animeInput === 'object' && animeInput !== null
    ? animeInput
    : { title: String(animeInput || ''), title_romaji: String(animeInput || '') };

  const targetFormat = classifyAnimeFormat(animeInfo);
  let pool = candidates.filter(c => c && c.url && /\/anime\/[^/?#]+/i.test(c.url) && !isSpecial(c));
  if (targetFormat === 'TV') {
    pool = pool.filter(c => !isMovie(c));
  }
  if (pool.length === 0) {
    pool = candidates.filter(c => c && c.url && /\/anime\/[^/?#]+/i.test(c.url));
  }
  if (pool.length === 0) return null;

  const targetAnilistId = parseInt(animeInfo.anilist_id || animeInfo.id, 10) || 0;
  const targetMalId = parseInt(animeInfo.idMal || animeInfo.mal_id, 10) || 0;

  // Score every candidate; also keep a soft similarity rank for ID verification fallback
  const scored = pool.map(cand => {
    const strictScore = scoreCandidateAgainstAniList(cand, animeInfo, targetSeason);
    const exactTitleMatch = hasPinpointTitleMatch(cand, animeInfo);
    return { cand, strictScore, exactTitleMatch };
  }).sort((a, b) => b.strictScore - a.strictScore);

  const validScored = scored.filter(s => s.strictScore >= 0);

  // If we have AniList or MAL ID, verify top candidates against /api/anime/{slug} externalLinks!
  if (targetAnilistId > 0 || targetMalId > 0) {
    // Check #1 strict candidate first (fast single request)
    const toVerify = [];
    const seenSlugs = new Set();
    const pushForVerify = (item) => {
      const slug = item?.cand?.slug || extractSlugFromUrl(item?.cand?.url);
      if (!slug || seenSlugs.has(slug)) return;
      seenSlugs.add(slug);
      toVerify.push({ ...item, slug });
    };

    validScored.slice(0, 5).forEach(pushForVerify);
    // Include MOVIE candidates that have a pinpoint title match even if AniList lists it as TV (e.g. Kaguya-sama 4th Season / First Kiss wa Owaranai)
    if (targetFormat === 'TV') {
      candidates
        .filter(c => c && c.url && /\/anime\/[^/?#]+/i.test(c.url) && isMovie(c) && hasPinpointTitleMatch(c, animeInfo))
        .slice(0, 3)
        .forEach(c => pushForVerify({ cand: c, strictScore: 2000, exactTitleMatch: true }));
    }
    // Also include top raw catalog hits of matching format in case season heuristic missed a quirky title
    if (toVerify.length < 6) {
      pool
        .filter(c => classifyAnimeFormat(c) === targetFormat)
        .slice(0, 5)
        .forEach(c => pushForVerify({ cand: c, strictScore: scoreCandidateAgainstAniList(c, animeInfo, targetSeason), exactTitleMatch: hasPinpointTitleMatch(c, animeInfo) }));
    }

    const contradictedSlugs = new Set();

    // Fast path: check #1 candidate first
    if (toVerify.length > 0) {
      const first = toVerify[0];
      const detail = await fetchAnimeDetailApi(first.slug);
      if (detail) {
        const ids = extractExternalIds(detail);
        if ((targetAnilistId > 0 && ids.anilistId === targetAnilistId) || (targetMalId > 0 && ids.malId === targetMalId)) {
          return {
            url: first.cand.url,
            slug: first.slug,
            candidate: first.cand,
            score: first.strictScore,
            exactTitleMatch: first.exactTitleMatch,
            verifiedById: true,
          };
        }
        if ((targetAnilistId > 0 && ids.anilistId && ids.anilistId !== targetAnilistId) ||
            (targetMalId > 0 && ids.malId && ids.malId !== targetMalId)) {
          contradictedSlugs.add(first.slug);
        }
      }
    }

    // Parallel check remaining candidates (#2..#6) if #1 wasn't an ID match
    if (toVerify.length > 1) {
      const rest = toVerify.slice(1, 6);
      const details = await Promise.all(rest.map(item => fetchAnimeDetailApi(item.slug)));
      for (let i = 0; i < rest.length; i++) {
        const item = rest[i];
        const detail = details[i];
        if (!detail) continue;
        const ids = extractExternalIds(detail);
        if ((targetAnilistId > 0 && ids.anilistId === targetAnilistId) || (targetMalId > 0 && ids.malId === targetMalId)) {
          return {
            url: item.cand.url,
            slug: item.slug,
            candidate: item.cand,
            score: item.strictScore,
            exactTitleMatch: item.exactTitleMatch,
            verifiedById: true,
          };
        }
        if ((targetAnilistId > 0 && ids.anilistId && ids.anilistId !== targetAnilistId) ||
            (targetMalId > 0 && ids.malId && ids.malId !== targetMalId)) {
          contradictedSlugs.add(item.slug);
        }
      }
    }

    // Only fall back to a non-contradicted strong title match (never pick an unrelated anime or wrong season!)
    const fallbackUncontradicted = validScored.find(s => {
      const slug = s.cand.slug || extractSlugFromUrl(s.cand.url);
      return !contradictedSlugs.has(slug) && (s.exactTitleMatch || s.strictScore >= 1500);
    });
    if (fallbackUncontradicted) {
      return {
        url: fallbackUncontradicted.cand.url,
        slug: fallbackUncontradicted.cand.slug || extractSlugFromUrl(fallbackUncontradicted.cand.url),
        candidate: fallbackUncontradicted.cand,
        score: fallbackUncontradicted.strictScore,
        exactTitleMatch: fallbackUncontradicted.exactTitleMatch,
        verifiedById: false,
      };
    }

    return null;
  }

  // No AniList/MAL ID provided: use strict score winner
  if (validScored.length === 0) return null;
  const top = validScored[0];
  return {
    url: top.cand.url,
    slug: top.cand.slug || extractSlugFromUrl(top.cand.url),
    candidate: top.cand,
    score: top.strictScore,
    exactTitleMatch: top.exactTitleMatch,
    verifiedById: false,
  };
}

/**
 * Matches candidates against expected titles using comprehensive AniList scoring
 */
export function pickBestCandidate(candidates, expectedTitles) {
  if (!candidates || candidates.length === 0) return null;

  const animeInfo = Array.isArray(expectedTitles)
    ? { title_romaji: expectedTitles[0] || '', title_english: expectedTitles[1] || '', synonyms: expectedTitles.slice(2) }
    : (typeof expectedTitles === 'object' ? expectedTitles : { title: String(expectedTitles) });

  return matchCandidateForSeason(candidates, 1, animeInfo);
}

/**
 * Cleans anime title for optimal Tranimeizle search results
 * Strips season markers, roman numerals, and subtitles so search returns all seasons
 */
export function getCleanSearchQuery(title) {
  if (!title) return '';
  let clean = title;

  // 1. Remove bracketed text first: [1080p], (TV), etc.
  clean = clean.replace(/[\(\[\{].*?[\)\]\}]/g, ' ');

  // 2. Remove full season phrases
  clean = clean.replace(/\b(?:the\s+)?final\s*(?:season|sezon)\b/gi, ' ');
  clean = clean.replace(/\b\d+\s*\.?\s*(?:season|sezon)\b/gi, ' ');
  clean = clean.replace(/\b(?:season|sezon)\s*\d+\b/gi, ' ');
  clean = clean.replace(/\b\d+(?:st|nd|rd|th)\s*season\b/gi, ' ');

  // 3. Remove standalone ordinals like "4th", "2nd", "3rd"
  clean = clean.replace(/\b\d+(?:st|nd|rd|th)\b/gi, ' ');

  // 4. Remove school grade / year arcs (e.g. "2. Sınıf", "2-nensei-hen", "2nd Year")
  clean = clean.replace(/\b\d+\s*\.?\s*s[ıi]n[ıi]f\b/gi, ' ');
  clean = clean.replace(/\b\d+-nensei(?:-hen)?\b/gi, ' ');
  clean = clean.replace(/\b(?:first|second|third|1st|2nd|3rd)\s*year\b/gi, ' ');

  // 5. Remove part / cour / term indicators (e.g. "1. Kısım", "Part 2", "1-gakki")
  clean = clean.replace(/\b(?:part|cour|kisim|k[ıi]s[ıi]m)\s*\d+\b/gi, ' ');
  clean = clean.replace(/\b\d+\s*\.?\s*(?:part|cour|kisim|k[ıi]s[ıi]m)\b/gi, ' ');
  clean = clean.replace(/\b\d+-gakki\b/gi, ' ');
  clean = clean.replace(/\b(?:ichi|ni|san)\s*gakki\b/gi, ' ');

  // 6. Remove Roman numerals (e.g. II, III, IV)
  clean = clean.replace(/\b(?:II|III|IV|V|VI|VII|VIII|IX|X)\b/g, ' ');

  // 7. Convert colons and dashes to spaces so subtitles (e.g. "Naruto: Shippuuden" -> "Naruto Shippuuden") are preserved
  clean = clean.replace(/[:\-–—]/g, ' ');

  // 8. Strip lingering punctuation and extra spaces
  clean = clean.replace(/[.,\-_]/g, ' ').replace(/\s+/g, ' ').trim();
  return clean || title;
}

/**
 * Checks if a title explicitly contains a season number or season keyword (e.g. 2. Sezon, Season 2, S2, 2nd Season)
 */
export function hasExplicitSeasonNumber(title) {
  if (!title) return false;
  const t = String(title).toLowerCase();
  return (
    /\b(\d+)\s*\.?\s*(?:st|nd|rd|th)?\s*(?:sezon|season)\b/i.test(t) ||
    /\b(?:season|sezon)\s*\d+\b/i.test(t) ||
    /\bs\d{1,2}\b/i.test(t) ||
    /\b(?:first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth)\s*season\b/i.test(t) ||
    /\b(?:ii|iii|iv|v|vi|vii|viii|ix|x)\b/i.test(t)
  );
}

/**
 * Extracts primary franchise title before colon/dash/parentheses (e.g. "Dragon Ball" from "Dragon Ball: Daima")
 */
export function getFranchiseBaseTitle(title) {
  if (!title) return '';
  const raw = String(title).replace(/[\(\[\{].*?[\)\]\}]/g, ' ').trim();
  const parts = raw.split(/[:\-–—]/);
  return parts[0].trim();
}

/**
 * Extracts distinctive tokens that differentiate named seasons (e.g. ['z'], ['super'], ['shippuuden'])
 */
export function getDistinctSeasonTokens(titleOrObj, franchiseBaseTokens = []) {
  const titles = typeof titleOrObj === 'object' && titleOrObj !== null
    ? [titleOrObj.season_title, titleOrObj.title, titleOrObj.title_romaji, titleOrObj.title_english].filter(Boolean)
    : [String(titleOrObj || '')];

  const baseSet = new Set(franchiseBaseTokens.map(t => normalizeAnimeTitle(t)));
  const stopWords = new Set(['the', 'and', 'or', 'of', 'in', 'to', 'a', 'an', 'tv', 'izle', 'dizi', 'hd', 'full', 'anime', 'bolum', 'season', 'sezon', 'film', 'movie', 'ova', 'special', 'specials', 'ozel']);

  const distinct = new Set();
  for (const t of titles) {
    const norm = normalizeAnimeTitle(t);
    const tokens = norm.split(' ').filter(w => w.length >= 1 && !baseSet.has(w) && !stopWords.has(w));
    tokens.forEach(tok => distinct.add(tok));
  }
  return Array.from(distinct);
}

export const KNOWN_SEQUEL_TOKENS = new Set(['z', 'gt', 'super', 'daima', 'kai', 'heroes', 'shippuuden', 'boruto', 'brotherhood', 'alicization']);

/**
 * Arama sayfasında listelenen animelerden ilk çıkan sonucun içindeki linki alır
 */
export function getFirstAnimeLinkFromSearch(html) {
  if (!html) return null;

  // 1. .flx-block with data-href
  const blockMatch = html.match(/<div[^>]*class=["'][^"']*flx-block[^"']*["'][^>]*data-href=["']([^"']+)["']/i);
  if (blockMatch && blockMatch[1]) {
    let href = blockMatch[1].trim();
    return href.startsWith('http') ? href : `${BASE_URL}${href.startsWith('/') ? '' : '/'}${href}`;
  }

  // 2. <a href="/anime/...">
  const animeLinkMatch = html.match(/<a[^>]+href=["']((?:https?:\/\/[^\/]+)?\/anime\/[^"']+)["']/i);
  if (animeLinkMatch && animeLinkMatch[1]) {
    let href = animeLinkMatch[1].trim();
    if (!href.includes('-bolum') && !href.includes('/arama') && !href.includes('/kategori')) {
      return href.startsWith('http') ? href : `${BASE_URL}${href.startsWith('/') ? '' : '/'}${href}`;
    }
  }

  // 3. parseSearchResultsHtml ilk eleman
  const candidates = parseSearchResultsHtml(html);
  if (candidates.length > 0) {
    return candidates[0].url;
  }

  return null;
}

/**
 * Intelligently matches candidates against AniList title and specific season number
 * Avoids movies, OVAs, wrong seasons, and uses F1 + Levenshtein accuracy
 */
export function matchCandidateForSeason(candidates, seasonNumber = 1, animeInput = '') {
  if (!candidates || candidates.length === 0) return null;
  const targetSeason = parseInt(seasonNumber, 10) || 1;
  const animeInfo = typeof animeInput === 'object' && animeInput !== null
    ? animeInput
    : { title: String(animeInput || ''), title_romaji: String(animeInput || '') };

  const targetFormat = classifyAnimeFormat(animeInfo);

  // STRICT RULE: Only valid tranimeizle /anime/ links, never ads or /takvim!
  const safeCandidates = candidates.filter(c => {
    const u = String(c?.url || '');
    return /^(\/|https?:\/\/[^/]*tranimeizle[^/]*\/)/i.test(u) && /\/anime\/[^/?#]+/i.test(u);
  });
  if (safeCandidates.length === 0) return null;

  // Filter out specials/OVAs
  let pool = safeCandidates.filter(c => !isSpecial(c));
  if (targetFormat === 'TV') {
    pool = pool.filter(c => !isMovie(c));
  }
  if (pool.length === 0) pool = safeCandidates;

  let bestScore = -999999;
  let bestCandidate = null;

  pool.forEach(cand => {
    const score = scoreCandidateAgainstAniList(cand, animeInfo, targetSeason);
    if (score > bestScore) {
      bestScore = score;
      bestCandidate = cand.url;
    }
  });

  // If even best score is negative, NO valid candidate matched this season!
  if (bestScore < 0) {
    return null;
  }

  if (bestCandidate && bestCandidate.startsWith('/')) {
    bestCandidate = `${BASE_URL}${bestCandidate}`;
  }

  return bestCandidate;
}

/**
 * Extracts distinct season pills from Tranimeizle candidates
 */
export function extractSeasonsFromCandidates(candidates, baseAnimeId = 'anime') {
  if (!candidates || candidates.length <= 1) return [];

  const seasonsMap = new Map();

  candidates.forEach(cand => {
    // STRICT RULE: Skip specials/OVAs and movies from season pills completely
    if (isSpecial(cand) || isMovie(cand)) {
      return;
    }

    const seasonNum = detectCandidateSeason(cand.title, cand.url, 1);

    // Keep primary entry for each season
    if (!seasonsMap.has(seasonNum)) {
      seasonsMap.set(seasonNum, {
        _id: `${baseAnimeId}_s${seasonNum}`,
        season_number: seasonNum,
        label: cand.title_english || cand.title_romaji || cand.title || `${seasonNum}. Sezon`,
        title: cand.title,
        title_romaji: cand.title_romaji || '',
        title_english: cand.title_english || '',
        url: cand.url,
        category: 'seasons'
      });
    }
  });

  if (seasonsMap.size <= 1) return [];

  return Array.from(seasonsMap.values()).sort((a, b) => a.season_number - b.season_number);
}

/**
 * Parses episode links from anime detail HTML
 * Supports new Nuxt a[data-slug] (.ep-tile / .ep-card), legacy .animeDetail-items li, flx-block, and <a> lists
 */
export function parseEpisodesHtml(html, currentUrl = '') {
  if (!html) return [];

  const seenUrls = new Set();
  const epsByNumber = new Map();

  // Pattern -1: New Nuxt EpisodePanel (<a href="/..." data-slug="..." title="...">)
  const slugAnchorRegex = /<a([^>]*data-slug=["']([^"']+)["'][^>]*)>([\s\S]*?)<\/a>/gi;
  let saMatch;
  while ((saMatch = slugAnchorRegex.exec(html)) !== null) {
    const attrs = saMatch[1];
    const slug = saMatch[2].trim();
    const content = saMatch[3];
    if (!slug) continue;

    const href = slug.startsWith('http') ? slug : `${BASE_URL}/${slug.replace(/^\/+/, '')}`;
    if (seenUrls.has(href)) continue;

    const titleAttr = attrs.match(/title=["']([^"']+)["']/i);
    const numSpan = content.match(/<span[^>]*class=["'][^"']*ep-num[^"']*["'][^>]*>([^<]+)<\/span>/i) ||
                    content.match(/<span[^>]*>\s*(\d+)\s*<\/span>/i);
    const epNumFromSlug = slug.match(/[-_](\d+)[-_]bolum/i) || slug.match(/bolum[-_](\d+)/i);
    const epNum = numSpan
      ? parseInt(String(numSpan[1]).replace(/\D/g, ''), 10)
      : (epNumFromSlug ? parseInt(epNumFromSlug[1], 10) : null);

    if (!epNum || isNaN(epNum) || epNum <= 0) continue;
    const lowerSlug = slug.toLowerCase();
    if (lowerSlug.includes('ozel-bolum') || /[-_](?:ova|oad|sp)[-_]/i.test(lowerSlug)) continue;

    const imgMatch = content.match(/<img[^>]+src=["']([^"']+)["']/i);
    const thumb = imgMatch ? imgMatch[1].trim() : '';
    const epTitle = (titleAttr ? titleAttr[1].trim() : '') || `${epNum}. Bölüm`;

    seenUrls.add(href);
    if (!epsByNumber.has(epNum)) {
      epsByNumber.set(epNum, {
        number: epNum,
        title: epTitle,
        url: href,
        slug,
        thumbnail: thumb,
        release_date: '',
      });
    }
  }

  // Pattern 0: All <li episode items (handles both episodeBtn data-slug and standard <a>)
  const liRegex = /<li([^>]*)>([\s\S]*?)<\/li>/gi;
  let liMatch;
  while ((liMatch = liRegex.exec(html)) !== null) {
    const liAttrs = liMatch[1];
    const liContent = liMatch[2];

    // Check data-slug / data-href on li attributes or inside liContent
    const slugMatch = liAttrs.match(/data-slug=["']([^"']+)["']/i) ||
                      liAttrs.match(/data-href=["']([^"']+)["']/i) ||
                      liContent.match(/data-slug=["']([^"']+)["']/i) ||
                      liContent.match(/data-href=["']([^"']+)["']/i);

    const aMatch = liContent.match(/<a[^>]+href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/i);

    let href = '';
    if (aMatch) {
      href = aMatch[1].trim();
    } else if (slugMatch) {
      href = slugMatch[1].trim();
      if (!href.startsWith('/')) href = '/' + href;
    }

    if (!href) continue;
    if (href.startsWith('/')) href = `${BASE_URL}${href}`;
    if (seenUrls.has(href)) continue;

    // Filter out non-episode URLs
    if (href.includes('/kategori') || href.includes('/arama') || href.includes('/tag')) continue;

    // Check if it is a movie or episode link
    const isMovieLink = href.includes('filmi-izle') ||
                        href.includes('film-izle') ||
                        href.includes('movie-izle') ||
                        href.includes('tek-parca') ||
                        href.endsWith('-filmi') ||
                        href.includes('-filmi/');
    const isBolumLink = href.includes('-bolum') || href.includes('/bolum/') || href.includes('bolum');

    if (!isBolumLink && !isMovieLink) continue;

    // Thumbnail
    const imgMatch = liContent.match(/<img[^>]+src=["']([^"']+)["']/i);
    const thumb = imgMatch ? imgMatch[1].trim() : '';

    // Title (Supports .title span, .etitle span, alt, etc.)
    const titleSpanMatch = liContent.match(/<p[^>]*class=["'][^"']*title[^"']*["'][^>]*>[\s\S]*?<span>([^<]+)<\/span>/i) ||
                           liContent.match(/<div[^>]*class=["'][^"']*etitle[^"']*["'][^>]*>[\s\S]*?<span>([^<]+)<\/span>/i) ||
                           liContent.match(/<span[^>]*>([^<]*bolum[^<]*)<\/span>/i);
    const altMatch = liContent.match(/alt=["']([^"']+)["']/i);
    let title = titleSpanMatch ? titleSpanMatch[1].trim() : (altMatch ? altMatch[1].trim() : '');

    // Release date
    const dateMatch = liContent.match(/<small[^>]*class=["'][^"']*author[^"']*["'][^>]*>([\s\S]*?)<\/small>/i) ||
                      liContent.match(/<small[^>]*>([\s\S]*?)<\/small>/i);
    let releaseDate = '';
    if (dateMatch) {
      releaseDate = dateMatch[1].replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
    }

    // SADECE NOKTA (.), BOŞLUK, VEYA GEÇERSİZ / BUTON METİNLERİNİ KESİNLİKLE FİLTRELE
    if (!title || title === '.' || /^[.\s,;:!?•·…\-_]+$/.test(title) || title.length < 2) {
      title = '';
    }

    const lower = title.toLowerCase();
    const lowerHref = href.toLowerCase();
    if (
      lower === 'hemen izle' ||
      lower === 'ilk bölüm' ||
      lower === 'ilk bolum' ||
      lower === 'fragman' ||
      lower === 'tanıtım' ||
      lower.includes('özel') ||
      lower.includes('ozel') ||
      lower.includes('özet') ||
      /\b(?:ova|oad|sp|special|specials|recap)\b/i.test(lower) ||
      lowerHref.includes('ozel-bolum') ||
      lowerHref.includes('special') ||
      /[-_](?:ova|oad|sp|recap)[-_]/i.test(lowerHref)
    ) {
      continue;
    }

    // Episode number from href, slug or title
    let epNum = null;
    const epMatch = href.match(/[-_](\d+)[-_]bolum/i) ||
                    href.match(/bolum[-_](\d+)/i) ||
                    title.match(/(\d+)\.\s*Bölüm/i) ||
                    title.match(/Bölüm\s*(\d+)/i);
    if (epMatch) {
      epNum = parseInt(epMatch[1], 10);
    } else if (isMovieLink || isMovie(href) || isMovie(title) || isMovie(currentUrl)) {
      epNum = 1;
    }

    if (!epNum || isNaN(epNum) || epNum <= 0) continue;

    if (!title && epNum === 1 && (isMovieLink || isMovie(href) || isMovie(currentUrl))) {
      title = 'Film';
    }

    seenUrls.add(href);

    const epObj = {
      number: epNum,
      title: title || `${epNum}. Bölüm`,
      url: href,
      thumbnail: thumb,
      release_date: releaseDate,
    };

    if (epsByNumber.has(epNum)) {
      const existing = epsByNumber.get(epNum);
      const newHasThumb = Boolean(thumb);
      const oldHasThumb = Boolean(existing.thumbnail);
      const newTitleLen = (epObj.title || '').length;
      const oldTitleLen = (existing.title || '').length;

      if ((!oldHasThumb && newHasThumb) || (newTitleLen > oldTitleLen)) {
        epsByNumber.set(epNum, epObj);
      }
    } else {
      epsByNumber.set(epNum, epObj);
    }
  }

  // Pattern 1: flx-block episode cards
  if (epsByNumber.size === 0) {
    let match;
    const blockRegex = /<div[^>]*class="[^"]*flx-block[^"]*"[^>]*data-href="([^"]+)"([\s\S]*?)<\/div>/gi;
    while ((match = blockRegex.exec(html)) !== null) {
      let href = match[1].trim();
      if (href.startsWith('/')) href = `${BASE_URL}${href}`;
      if (!seenUrls.has(href)) {
        seenUrls.add(href);
        const content = match[2];
        const titleMatch = content.match(/<h4>([^<]+)<\/h4>/i);
        let bTitle = titleMatch ? titleMatch[1].trim() : '';
        if (!bTitle || bTitle === '.' || /^[.\s,;:!?•·…\-_]+$/.test(bTitle)) {
          bTitle = '';
        }

        const lowerBTitle = bTitle.toLowerCase();
        const lowerBHref = href.toLowerCase();
        if (
          lowerBTitle.includes('özel') ||
          lowerBTitle.includes('ozel') ||
          lowerBTitle.includes('özet') ||
          /\b(?:ova|oad|ona|sp|special|specials|recap)\b/i.test(lowerBTitle) ||
          lowerBHref.includes('ozel-bolum') ||
          lowerBHref.includes('special') ||
          /[-_](?:ova|oad|ona|sp|recap)[-_]/i.test(lowerBHref)
        ) {
          continue;
        }

        const isMovieLink = href.includes('filmi-izle') || href.includes('film-izle') || href.includes('tek-parca') || href.includes('-filmi');
        const epMatch = href.match(/[-_](\d+)[-_]bolum/i) || (bTitle ? bTitle.match(/(\d+)\.\s*Bölüm/i) : null);
        let epNum = epMatch ? parseInt(epMatch[1], 10) : (isMovieLink ? 1 : null);
        if (!epNum || isNaN(epNum) || epNum <= 0) continue;

        const epObj = {
          number: epNum,
          title: bTitle || `${epNum}. Bölüm`,
          url: href,
        };

        if (!epsByNumber.has(epNum)) {
          epsByNumber.set(epNum, epObj);
        }
      }
    }
  }

  // Pattern 2: Single-episode movie or embedded video player fallback
  if (epsByNumber.size === 0 && html && currentUrl) {
    const isSpecialContent = isSpecial(currentUrl) || isSpecial(html.slice(0, 3000));
    if (!isSpecialContent) {
      const hasPlayer = html.includes('animeDetail-video-player') ||
                        html.includes('explorer/') ||
                        html.includes('sibnet') ||
                        html.includes('<iframe') ||
                        html.includes('video-player');
      const isMovieContent = isMovie(currentUrl) || isMovie(html.slice(0, 3000));
      if (hasPlayer || isMovieContent) {
        const titleMatch = html.match(/<div[^>]*class=["'][^"']*playlist-title[^"']*["'][^>]*>[\s\S]*?<h1>([\s\S]*?)<\/h1>/i) ||
                           html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
        const filmTitle = titleMatch ? titleMatch[1].replace(/<[^>]*>/g, '').trim() : 'Film';
        const posterMatch = html.match(/<div[^>]*class=["'][^"']*poster[^"']*["'][\s\S]*?<img[^>]+src=["']([^"']+)["']/i);
        const filmThumb = posterMatch ? posterMatch[1].trim() : '';

        epsByNumber.set(1, {
          number: 1,
          title: filmTitle || 'Film',
          url: currentUrl.startsWith('http') ? currentUrl : `${BASE_URL}${currentUrl.startsWith('/') ? '' : '/'}${currentUrl}`,
          thumbnail: filmThumb,
          release_date: ''
        });
      }
    }
  }

  // Sort episodes by number ascending
  const episodes = Array.from(epsByNumber.values()).sort((a, b) => a.number - b.number);
  return episodes;
}

/**
 * Parses full anime metadata, synopsis, details, and episodes from anime detail HTML
 */
export function parseAnimeDetailsHtml(html) {
  if (!html) return null;

  const result = {};

  // 1. Title
  const titleMatch = html.match(/<div[^>]*class=["'][^"']*playlist-title[^"']*["'][^>]*>[\s\S]*?<h1>([\s\S]*?)<\/h1>/i) ||
                     html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
  result.title = titleMatch ? titleMatch[1].replace(/<[^>]*>/g, '').trim() : '';

  // 2. Poster
  const posterMatch = html.match(/<div[^>]*class=["'][^"']*poster[^"']*["'][\s\S]*?<img[^>]+src=["']([^"']+)["']/i);
  result.poster = posterMatch ? posterMatch[1].trim() : '';

  // 3. Diğer İsimleri (Alternative Titles)
  const altNames = [];
  const altSectionMatch = html.match(/<dd[^>]*>\s*Diğer İsimleri\s*<\/dd>([\s\S]*?)<dd/i);
  if (altSectionMatch) {
    const dtRegex = /<dt[^>]*>([\s\S]*?)<\/dt>/gi;
    let dtM;
    while ((dtM = dtRegex.exec(altSectionMatch[1])) !== null) {
      const txt = dtM[1].replace(/<[^>]*>/g, '').trim();
      if (txt) {
        txt.split(/,\s*/).forEach(n => {
          const trimmed = n.trim();
          if (trimmed && !altNames.includes(trimmed)) altNames.push(trimmed);
        });
      }
    }
  }
  result.alternative_names = altNames;

  // 4. Genres (Anime Türü)
  const genres = [];
  const genreRegex = /<a[^>]*class=["'][^"']*genre[^"']*["'][^>]*>([\s\S]*?)<\/a>/gi;
  let gM;
  while ((gM = genreRegex.exec(html)) !== null) {
    const g = gM[1].replace(/<[^>]*>/g, '').trim();
    if (g && !genres.includes(g)) genres.push(g);
  }
  result.genres = genres;

  // 5. Details (Anime Tipi, Bölüm Sayısı, Başlangıç Tarihi, Eklenme Tarihi, Puanlama, Bölüm Süresi, Yapım Yılı)
  const dlPairs = {};
  const ddDtRegex = /<dd[^>]*>([\s\S]*?)<\/dd>\s*<dt[^>]*>([\s\S]*?)<\/dt>/gi;
  let pairM;
  while ((pairM = ddDtRegex.exec(html)) !== null) {
    const key = pairM[1].replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim();
    const val = pairM[2].replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim();
    if (key) dlPairs[key] = val;
  }
  result.details = dlPairs;

  // Puanlama / Oy hesabı
  const starsMatch = html.match(/<dd[^>]*>\s*Puanlama\s*\(\s*OY\s*:\s*(\d+)\s*\)\s*<\/dd>[\s\S]*?<dt[^>]*>([\s\S]*?)<\/dt>/i);
  if (starsMatch) {
    const votes = parseInt(starsMatch[1], 10) || 0;
    const starBlock = starsMatch[2];
    const fullStars = (starBlock.match(/fa-star(?!\-o)\b/g) || []).length;
    result.rating = {
      score_5: fullStars,
      score_10: fullStars * 2,
      votes: votes
    };
  }

  // Fansublar
  const fansubs = [];
  const fansubRegex = /<a[^>]*class=["'][^"']*post-category[^"']*["'][^>]*>([\s\S]*?)<\/a>/gi;
  let fM;
  while ((fM = fansubRegex.exec(html)) !== null) {
    const f = fM[1].replace(/<[^>]*>/g, '').trim();
    if (f && !fansubs.includes(f)) fansubs.push(f);
  }
  result.fansubs = fansubs;

  // 6. Anime Konusu (Synopsis)
  const descMatch = html.match(/<span[^>]*class=["'][^"']*headerSized[^"']*["'][^>]*>\s*Anime Konusu\s*<\/span>([\s\S]*?)<\/div>/i);
  if (descMatch) {
    let cleanDesc = descMatch[1]
      .replace(/<p><\/p>/g, '')
      .replace(/<p><strong>[\s\S]*?<\/strong><\/p>/gi, '')
      .replace(/<[^>]*>/g, '\n')
      .split('\n')
      .map(l => l.trim())
      .filter(Boolean)
      .join('\n\n');
    result.synopsis = cleanDesc.trim();
  }

  // 7. Episodes
  result.episodes = parseEpisodesHtml(html);
  result.total_episodes = result.episodes.length;

  return result;
}

/**
 * Detects and extracts pagination links from anime overview page HTML
 * Supports <ul class="pagination">, a[href*="sayfa="], a[href*="page="], /anime/.../2, etc.
 */
export function extractPaginationLinks(html, currentUrl = '') {
  if (!html) return [];
  const links = [];
  const seen = new Set();
  if (currentUrl) seen.add(currentUrl);

  const aRegex = /<a\s+[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let match;
  while ((match = aRegex.exec(html)) !== null) {
    let href = match[1].trim();
    const content = match[2];
    const text = content.replace(/<[^>]*>/g, '').trim();

    const isPageNum = /^\d+$/.test(text);
    const hasPageParam = href.includes('sayfa=') || href.includes('page=') || /\/\d+$/.test(href);

    if ((isPageNum || hasPageParam) && !href.includes('/arama') && !href.includes('/kategori') && !href.includes('-bolum')) {
      if (href.startsWith('/')) href = `${BASE_URL}${href}`;
      if (!seen.has(href)) {
        seen.add(href);
        links.push(href);
      }
    }
  }

  return links;
}

/**
 * Intelligently extrapolates missing episodes using the anime's detected slug pattern.
 * e.g. If episodes 1 to 10 are extracted (/haikyuu-1-bolum-izle) and targetTotal is 25,
 * generates missing episodes 11 to 25 (/haikyuu-11-bolum-izle) so no episodes are cut off.
 * Supports maxLimit to generate episodes in incremental batches of 50.
 */
export function completeMissingEpisodes(extractedEpisodes, targetTotal = 0, animeTitle = '', defaultThumb = '', maxLimit = 50) {
  if (!Array.isArray(extractedEpisodes) || extractedEpisodes.length === 0) return extractedEpisodes || [];
  const total = parseInt(targetTotal, 10) || 0;
  const limit = maxLimit && maxLimit > 0 ? (total > 0 ? Math.min(total, maxLimit) : maxLimit) : total;

  if (!limit || (limit <= extractedEpisodes.length && (!total || extractedEpisodes.length >= total))) {
    return limit > 0 ? extractedEpisodes.slice(0, limit) : extractedEpisodes;
  }

  const epsByNum = new Map();
  extractedEpisodes.forEach(ep => {
    const num = parseInt(ep.number || ep.episode_number, 10);
    if (!isNaN(num) && num > 0) epsByNum.set(num, ep);
  });

  // Detect URL pattern
  let sampleEp = null;
  let urlPattern = null;

  for (const ep of extractedEpisodes) {
    const url = ep.url || '';
    const m = url.match(/^(https?:\/\/[^\/]+.*\/|.*?)([a-zA-Z0-9_-]+[-_])(\d+)([-_]bolum(?:-izle)?.*)$/i) ||
              url.match(/^(.*\/)([a-zA-Z0-9_-]+[-_])(\d+)([-_]bolum.*)$/i) ||
              url.match(/^(.*[-_])(\d+)([-_]bolum.*)$/i);
    if (m) {
      sampleEp = ep;
      urlPattern = {
        fullPrefix: m[1] + (m[2] || ''),
        suffix: m[4] || m[3]
      };
      break;
    }
  }

  if (!urlPattern) {
    return limit > 0 ? extractedEpisodes.slice(0, limit) : extractedEpisodes;
  }

  // Title pattern
  let titlePrefix = animeTitle ? `${animeTitle} ` : '';
  let titleSuffix = '. Bölüm';
  if (sampleEp && (sampleEp.title || sampleEp.episode_title)) {
    const epTitle = sampleEp.title || sampleEp.episode_title;
    const tMatch = epTitle.match(/^(.*?)(\d+)(\.?\s*Bölüm.*)$/i);
    if (tMatch) {
      titlePrefix = tMatch[1];
      titleSuffix = tMatch[3];
    }
  }

  const thumb = (sampleEp && sampleEp.thumbnail) || defaultThumb || '';

  for (let num = 1; num <= limit; num++) {
    if (!epsByNum.has(num)) {
      const generatedUrl = `${urlPattern.fullPrefix}${num}${urlPattern.suffix}`;
      const generatedTitle = `${titlePrefix}${num}${titleSuffix}`;
      epsByNum.set(num, {
        number: num,
        episode_number: num,
        title: generatedTitle,
        episode_title: generatedTitle,
        url: generatedUrl,
        thumbnail: thumb,
        release_date: null
      });
    }
  }

  const result = Array.from(epsByNum.values()).sort((a, b) => (a.number || a.episode_number) - (b.number || b.episode_number));
  return limit > 0 ? result.slice(0, limit) : result;
}

/**
 * 2. Fetches anime overview page and extracts all episodes
 * Primary: tranimeizle.live JSON Episodes API (/api/anime/{slug}/episodes?limit=3000) — exact irregular slugs!
 * Fallback: HTML parsing + pagination
 */
export async function fetchEpisodesForAnime(animeOverviewUrl, targetTotal = 0, animeTitle = '', targetFormat = '', batchLimit = 50) {
  if (!animeOverviewUrl) return [];

  // Native Electron Desktop IPC path (pure Node.js, zero CORS)
  if (typeof window !== 'undefined' && window.__CLOFTHEL_DESKTOP__?.fetchEpisodesForAnime) {
    try {
      const desktopEps = await window.__CLOFTHEL_DESKTOP__.fetchEpisodesForAnime(animeOverviewUrl);
      if (Array.isArray(desktopEps) && desktopEps.length > 0) {
        const sliced = batchLimit && batchLimit > 0 ? desktopEps.slice(0, batchLimit) : desktopEps;
        sliced.totalCount = desktopEps.length;
        sliced.overviewUrl = animeOverviewUrl;
        sliced.paginationLinks = [];
        sliced.hasMore = desktopEps.length > sliced.length;
        sliced.fromApi = true;
        sliced.allEpisodes = desktopEps;
        return sliced;
      }
    } catch (e) {
      console.warn('[Resolver Desktop IPC] fetchEpisodesForAnime error:', e?.message);
    }
  }

  // Primary: tranimeizle.live JSON API (returns ALL real episodes with exact irregular slugs!)
  const slug = extractSlugFromUrl(animeOverviewUrl);
  if (slug && animeOverviewUrl.includes('/anime/')) {
    const apiEps = await fetchEpisodesApi(slug);
    if (apiEps && apiEps.length > 0) {
      const totalCount = apiEps.length;
      const sliced = batchLimit && batchLimit > 0 ? apiEps.slice(0, batchLimit) : apiEps;
      sliced.totalCount = totalCount;
      sliced.overviewUrl = animeOverviewUrl;
      sliced.paginationLinks = [];
      sliced.hasMore = totalCount > sliced.length;
      sliced.fromApi = true;
      sliced.allEpisodes = apiEps;
      return sliced;
    }
  }

  const { html, size, ok } = await fetchHtml(animeOverviewUrl);
  if (!ok || isBotBlocked(html, size)) {
    console.warn('[Resolver] Overview page blocked or empty:', animeOverviewUrl);
    return [];
  }

  let episodes = parseEpisodesHtml(html, animeOverviewUrl);

  // Read Toplam count from page if targetTotal not provided
  let totalCount = parseInt(targetTotal, 10) || 0;
  if (!totalCount) {
    const totalMatch = html.match(/<p[^>]*class=["'][^"']*animeDetail-desc[^"']*["'][^>]*>[\s\S]*?Toplam\s*<span>(\d+)<\/span>/i) ||
                       html.match(/Toplam\s*<span>(\d+)<\/span>/i) ||
                       html.match(/Toplam\s*(\d+)/i);
    if (totalMatch) {
      totalCount = parseInt(totalMatch[1], 10) || 0;
    }
  }

  const effectiveTotal = totalCount || episodes.length;

  // Check and traverse pagination pages if episodes are incomplete and under batchLimit
  const paginationLinks = extractPaginationLinks(html, animeOverviewUrl);
  if (paginationLinks.length > 0 && episodes.length < batchLimit && (effectiveTotal === 0 || episodes.length < effectiveTotal)) {
    const seenUrls = new Set(episodes.map(e => e.url));
    const epsByNum = new Map(episodes.map(e => [e.number, e]));

    for (const pageUrl of paginationLinks) {
      if (epsByNum.size >= batchLimit) break;
      try {
        const pageRes = await fetchHtml(pageUrl, 8000);
        if (pageRes.ok && !isBotBlocked(pageRes.html, pageRes.size)) {
          const pageEps = parseEpisodesHtml(pageRes.html, pageUrl);
          pageEps.forEach(ep => {
            if (!seenUrls.has(ep.url) && !epsByNum.has(ep.number)) {
              seenUrls.add(ep.url);
              epsByNum.set(ep.number, ep);
            }
          });
        }
      } catch (pErr) {
        console.warn('[Resolver] Pagination fetch error:', pErr.message);
      }
    }
    episodes = Array.from(epsByNum.values()).sort((a, b) => a.number - b.number);
  }

  // Single-episode movie or 1-episode anime fallback if episodes is empty (Specials are strictly excluded)
  if (episodes.length === 0 && !isSpecial(animeOverviewUrl) && (targetFormat === 'MOVIE' || totalCount === 1 || targetTotal === 1 || isMovie(animeOverviewUrl))) {
    const titleMatch = html.match(/<div[^>]*class=["'][^"']*playlist-title[^"']*["'][^>]*>[\s\S]*?<h1>([\s\S]*?)<\/h1>/i) ||
                       html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
    const filmTitle = titleMatch ? titleMatch[1].replace(/<[^>]*>/g, '').trim() : (animeTitle || 'Film');
    const posterMatch = html.match(/<div[^>]*class=["'][^"']*poster[^"']*["'][\s\S]*?<img[^>]+src=["']([^"']+)["']/i);
    const filmThumb = posterMatch ? posterMatch[1].trim() : '';
    episodes = [{
      number: 1,
      title: filmTitle || 'Film',
      url: animeOverviewUrl,
      thumbnail: filmThumb,
      release_date: ''
    }];
  }

  if (episodes.length > 0 && (effectiveTotal > episodes.length || episodes.length < batchLimit)) {
    episodes = completeMissingEpisodes(episodes, effectiveTotal, animeTitle, '', batchLimit);
  } else if (episodes.length > batchLimit) {
    episodes = episodes.slice(0, batchLimit);
  }

  episodes.totalCount = effectiveTotal;
  episodes.overviewUrl = animeOverviewUrl;
  episodes.paginationLinks = paginationLinks;
  episodes.hasMore = effectiveTotal > episodes.length;

  return episodes;
}

/**
 * 2b. Kullanıcı aşağı kaydırdıkça sonraki bölümleri (50'şerli) kademeli olarak çeker/tamamlar
 */
export async function fetchNextEpisodesBatch({
  overviewUrl = '',
  currentCount = 0,
  batchSize = 50,
  targetTotal = 0,
  animeTitle = '',
  targetFormat = '',
  defaultThumb = '',
  paginationLinks = [],
  existingEpisodes = []
}) {
  const currentTotal = parseInt(targetTotal, 10) || 0;
  const nextLimit = currentCount + batchSize;
  const effectiveTarget = currentTotal > 0 ? Math.min(currentTotal, nextLimit) : nextLimit;

  if (currentTotal > 0 && currentCount >= currentTotal) {
    return {
      episodes: existingEpisodes,
      newEpisodes: [],
      hasMore: false,
      totalCount: currentTotal
    };
  }

  // If existingEpisodes already holds the full API episode pool (fromApi), slice directly — NEVER fabricate slugs!
  const hasRealPool = Array.isArray(existingEpisodes) && existingEpisodes.length > currentCount && existingEpisodes.some(e => e?.fromApi || e?.slug);
  if (hasRealPool) {
    const sorted = [...existingEpisodes].sort((a, b) => (a.number || a.episode_number) - (b.number || b.episode_number));
    const sliced = sorted.slice(0, nextLimit);
    const newlyAdded = sorted.slice(currentCount, nextLimit);
    return {
      episodes: sorted,
      newEpisodes: newlyAdded,
      hasMore: sorted.length > sliced.length,
      totalCount: sorted.length
    };
  }

  // Try fetching full real episode list via tranimeizle.live JSON API first!
  const slug = extractSlugFromUrl(overviewUrl);
  if (slug && overviewUrl.includes('/anime/')) {
    const apiEps = await fetchEpisodesApi(slug);
    if (apiEps && apiEps.length > 0) {
      const sliced = apiEps.slice(0, nextLimit);
      const newlyAdded = apiEps.filter(ep => ep.number > currentCount && ep.number <= (sliced[sliced.length - 1]?.number || nextLimit));
      return {
        episodes: apiEps,
        newEpisodes: newlyAdded,
        hasMore: apiEps.length > sliced.length,
        totalCount: apiEps.length
      };
    }
  }

  const epsByNum = new Map();
  (existingEpisodes || []).forEach(ep => {
    const num = parseInt(ep.number || ep.episode_number, 10);
    if (!isNaN(num) && num > 0) epsByNum.set(num, ep);
  });

  if (Array.isArray(paginationLinks) && paginationLinks.length > 0) {
    const seenUrls = new Set((existingEpisodes || []).map(e => e.url));
    const estimatedPageStart = Math.max(0, Math.floor(currentCount / 14));
    const pagesToTry = paginationLinks.slice(estimatedPageStart, estimatedPageStart + 3);

    for (const pageUrl of pagesToTry) {
      if (epsByNum.size >= effectiveTarget) break;
      try {
        const pageRes = await fetchHtml(pageUrl, 8000);
        if (pageRes.ok && !isBotBlocked(pageRes.html, pageRes.size)) {
          const pageEps = parseEpisodesHtml(pageRes.html, pageUrl);
          pageEps.forEach(ep => {
            if (!seenUrls.has(ep.url) && !epsByNum.has(ep.number)) {
              seenUrls.add(ep.url);
              epsByNum.set(ep.number, ep);
            }
          });
        }
      } catch (e) {
        console.warn('[Resolver] Next batch page fetch error:', e.message);
      }
    }
  }

  let fullList = Array.from(epsByNum.values()).sort((a, b) => (a.number || a.episode_number) - (b.number || b.episode_number));

  if (fullList.length < effectiveTarget) {
    fullList = completeMissingEpisodes(fullList, currentTotal || effectiveTarget, animeTitle, defaultThumb, effectiveTarget);
  } else if (fullList.length > effectiveTarget) {
    fullList = fullList.slice(0, effectiveTarget);
  }

  const newlyAdded = fullList.filter(ep => {
    const n = parseInt(ep.number || ep.episode_number, 10);
    return n > currentCount;
  });

  const hasMore = currentTotal > 0 ? fullList.length < currentTotal : newlyAdded.length > 0;

  return {
    episodes: fullList,
    newEpisodes: newlyAdded,
    hasMore,
    totalCount: currentTotal || fullList.length
  };
}

/**
 * Direct Slug Prober for anime missing from tranimeizle.live's Algolia search index
 * (e.g. "Hyakkano" / "The 100 Girlfriends" where /api/search/catalog returns 0 hits
 *  but /api/anime/hyakkano-izle and /api/anime/hyakkano-2-sezon-izle are live).
 * Derives candidate slugs from AniList synonyms & titles, probes GET /api/anime/{slug}
 * in parallel, and strictly verifies against AniList/MAL IDs (or pinpoint title match).
 */
export async function probeDirectSlugsApi(animeInfo = {}, targetSeason = 1) {
  const season = parseInt(targetSeason, 10) || 1;
  const targetAnilistId = parseInt(animeInfo.anilist_id || animeInfo.id, 10) || 0;
  const targetMalId = parseInt(animeInfo.idMal || animeInfo.mal_id, 10) || 0;

  const toSlug = (raw) => {
    const norm = normalizeTurkish(String(raw || ''))
      .toLowerCase()
      .replace(/['’`]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');
    return norm;
  };

  const stripSeasonFromSlug = (slug) => {
    return slug
      .replace(/-(?:season|sezon)-\d+$/i, '')
      .replace(/-\d+(?:st|nd|rd|th)?-(?:season|sezon)$/i, '')
      .replace(/-(?:the-)?final-(?:season|sezon)$/i, '')
      .replace(/-(?:part|cour|kisim)-\d+$/i, '')
      .replace(/-\d+$/i, '')
      .replace(/-+$/g, '');
  };

  const candidateSlugs = [];
  const seen = new Set();
  const pushSlug = (s) => {
    const clean = String(s || '').replace(/-+/g, '-').replace(/^-+|-+$/g, '');
    if (!clean || clean.length < 4 || clean.length > 90) return;
    if (!seen.has(clean)) {
      seen.add(clean);
      candidateSlugs.push(clean);
    }
  };

  // Collect source names: prioritize short Latin synonyms first (e.g., "Hyakkano", "100 Kanojo", "Roshidere", "Oregairu")
  const rawSynonyms = Array.isArray(animeInfo.synonyms) ? animeInfo.synonyms : [];
  const latinSynonyms = rawSynonyms
    .map(s => String(s || '').trim())
    .filter(s => s.length >= 3 && s.length <= 70 && !/[\u0400-\u04ff\u0590-\u06ff\u0e00-\u0e7f\u3000-\u9fff\uac00-\ud7af]/.test(s) && /[a-zA-Z]{2,}/.test(normalizeTurkish(s)))
    .sort((a, b) => a.length - b.length);

  const rawSources = [
    ...latinSynonyms,
    animeInfo.title_romaji,
    animeInfo.title_english,
    animeInfo.title,
    animeInfo.franchise_title,
  ].filter(Boolean);

  for (const src of rawSources) {
    const fullSlug = toSlug(src);
    if (!fullSlug || fullSlug.length < 3) continue;
    const baseSlug = stripSeasonFromSlug(fullSlug) || fullSlug;

    if (season > 1) {
      pushSlug(`${baseSlug}-${season}-sezon-izle`);
      pushSlug(`${baseSlug}-sezon-${season}-izle`);
      pushSlug(`${baseSlug}-${season}-izle`);
      if (fullSlug !== baseSlug) {
        pushSlug(`${fullSlug}-izle`);
      }
    } else {
      pushSlug(`${fullSlug}-izle`);
      if (baseSlug !== fullSlug) {
        pushSlug(`${baseSlug}-izle`);
      }
    }
    if (candidateSlugs.length >= 18) break;
  }

  const toProbe = candidateSlugs.slice(0, 18);
  if (toProbe.length === 0) return null;

  let fallbackMatch = null;
  for (let start = 0; start < toProbe.length; start += 6) {
    const batch = toProbe.slice(start, start + 6);
    const results = await Promise.all(
      batch.map(async (slug) => {
        const detail = await fetchAnimeDetailApi(slug, 5000);
        return detail ? { slug: detail.slug || slug, detail } : null;
      })
    );

    for (const item of results) {
      if (!item || !item.detail) continue;
      const { slug, detail } = item;
      const ids = extractExternalIds(detail);

      // 1. Pinpoint AniList or MAL ID match — stop immediately!
      if ((targetAnilistId > 0 && ids.anilistId === targetAnilistId) ||
          (targetMalId > 0 && ids.malId === targetMalId)) {
        return {
          url: `${BASE_URL}/anime/${slug}`,
          slug,
          detail,
          verifiedById: true,
          exactTitleMatch: true,
        };
      }

      // Reject explicit ID contradiction
      if ((targetAnilistId > 0 && ids.anilistId && ids.anilistId !== targetAnilistId) ||
          (targetMalId > 0 && ids.malId && ids.malId !== targetMalId)) {
        continue;
      }

      // 2. Fallback: uncontradicted pinpoint title + season match
      if (!fallbackMatch) {
        const cand = {
          url: `${BASE_URL}/anime/${slug}`,
          slug,
          title: detail.title || detail.titles?.primary || '',
          title_romaji: detail.titles?.romaji || '',
          title_english: detail.titles?.english || '',
          format: detail.type || '',
        };
        const exactTitle = hasPinpointTitleMatch(cand, animeInfo);
        const score = scoreCandidateAgainstAniList(cand, animeInfo, season);
        if (exactTitle || score >= 1500) {
          fallbackMatch = {
            url: cand.url,
            slug,
            detail,
            verifiedById: false,
            exactTitleMatch: exactTitle,
          };
        }
      }
    }
  }

  return fallbackMatch;
}

/**
 * Pinpoint AniList -> tranimeizle.live Search & Episode Extraction Pipeline:
 * 1. Searches POST /api/search/catalog with exact AniList Romaji/English titles first
 * 2. Scores candidates and verifies against exact AniList/MAL ID via GET /api/anime/{slug}
 * 3. Falls back to direct slug probing (/api/anime/{slug}) for titles unindexed in Algolia
 * 4. Fetches exact episode slugs via GET /api/anime/{slug}/episodes?limit=3000
 */
export async function searchAndExtractEpisodes(animeInput, seasonNum = 1, targetTotalInput = 0, targetFormatInput = '') {
  // Native Electron Desktop IPC path (dedicated Node.js scraper, zero CORS)
  if (typeof window !== 'undefined' && window.__CLOFTHEL_DESKTOP__?.searchAndExtractEpisodes) {
    try {
      return await window.__CLOFTHEL_DESKTOP__.searchAndExtractEpisodes(animeInput, seasonNum);
    } catch (e) {
      console.warn('[Resolver Desktop IPC] searchAndExtractEpisodes error:', e?.message);
    }
  }

  const targetSeason = parseInt(seasonNum, 10) || 1;
  const animeInfo = typeof animeInput === 'object' && animeInput !== null
    ? { ...animeInput }
    : { title: String(animeInput || ''), title_romaji: String(animeInput || '') };

  const targetTotal = parseInt(animeInfo.episodes || animeInfo.total_episodes || targetTotalInput, 10) || 0;
  const targetFormat = animeInfo.format || targetFormatInput || classifyAnimeFormat(animeInfo);
  animeInfo.format = targetFormat;
  const primaryTitle = animeInfo.title_romaji || animeInfo.title_english || animeInfo.title || '';

  const queriesToTry = buildPinpointSearchQueries(animeInfo, targetSeason);
  const primarySearchQuery = queriesToTry[0] || (typeof animeInput === 'string' ? animeInput : 'anime');
  const catalogWebUrl = `${BASE_URL}/katalog?q=${encodeURIComponent(primarySearchQuery)}`;

  let lastSearchUrl = catalogWebUrl;
  const aggregatedByUrl = new Map();
  let isBlocked = false;
  let bestMatched = null;

  for (const rawQuery of queriesToTry) {
    lastSearchUrl = `${BASE_URL}/katalog?q=${encodeURIComponent(rawQuery)}`;
    try {
      const apiRes = await searchCatalogApi(rawQuery, 36);
      if (apiRes.maintenance) {
        return {
          success: false,
          blocked: false,
          maintenance: true,
          httpStatus: apiRes.status || 503,
          empty: true,
          searchUrl: catalogWebUrl,
          bestSearchQuery: primarySearchQuery,
          candidates: [],
        };
      }
      if (apiRes.blocked) {
        isBlocked = true;
        break;
      }

      if (apiRes.ok && apiRes.hits.length > 0) {
        apiRes.hits.forEach(h => {
          if (!aggregatedByUrl.has(h.url)) aggregatedByUrl.set(h.url, h);
        });

        const matched = await matchAndVerifyCandidate(Array.from(aggregatedByUrl.values()), targetSeason, animeInfo);
        if (matched && matched.url) {
          bestMatched = matched;
          // Stop searching immediately once verified by exact AniList/MAL ID or exact title match!
          if (matched.verifiedById || matched.exactTitleMatch) {
            const episodes = await fetchEpisodesForAnime(matched.url, targetTotal, primaryTitle, targetFormat, 50);
            if (episodes && episodes.length > 0) {
              return {
                success: true,
                targetUrl: matched.url,
                slug: matched.slug,
                verifiedById: Boolean(matched.verifiedById),
                episodes,
                allEpisodes: episodes.allEpisodes || episodes,
                candidates: Array.from(aggregatedByUrl.values()),
                bestSearchQuery: rawQuery,
                searchUrl: lastSearchUrl,
                total: episodes.totalCount || episodes.length,
                fromApi: Boolean(episodes.fromApi),
              };
            }
          }
        }
      }
    } catch (err) {
      console.warn(`[Resolver] searchAndExtract error for "${rawQuery}":`, err.message);
    }
  }

  // If we collected candidates across queries and have a non-verified high-confidence match, fetch its episodes now
  if (!isBlocked && aggregatedByUrl.size > 0) {
    const finalMatch = bestMatched || await matchAndVerifyCandidate(Array.from(aggregatedByUrl.values()), targetSeason, animeInfo);
    if (finalMatch && finalMatch.url) {
      const episodes = await fetchEpisodesForAnime(finalMatch.url, targetTotal, primaryTitle, targetFormat, 50);
      if (episodes && episodes.length > 0) {
        return {
          success: true,
          targetUrl: finalMatch.url,
          slug: finalMatch.slug,
          verifiedById: Boolean(finalMatch.verifiedById),
          episodes,
          allEpisodes: episodes.allEpisodes || episodes,
          candidates: Array.from(aggregatedByUrl.values()),
          bestSearchQuery: primarySearchQuery,
          searchUrl: catalogWebUrl,
          total: episodes.totalCount || episodes.length,
          fromApi: Boolean(episodes.fromApi),
        };
      }
    }
  }

  // Fallback: Direct slug probe via /api/anime/{slug} for anime missing from Algolia search index (e.g. Hyakkano)
  if (!isBlocked) {
    try {
      const probed = await probeDirectSlugsApi(animeInfo, targetSeason);
      if (probed && probed.url) {
        const episodes = await fetchEpisodesForAnime(probed.url, targetTotal, primaryTitle, targetFormat, 50);
        if (episodes && episodes.length > 0) {
          return {
            success: true,
            targetUrl: probed.url,
            slug: probed.slug,
            verifiedById: Boolean(probed.verifiedById),
            episodes,
            allEpisodes: episodes.allEpisodes || episodes,
            candidates: Array.from(aggregatedByUrl.values()),
            bestSearchQuery: probed.slug,
            searchUrl: probed.url,
            total: episodes.totalCount || episodes.length,
            fromApi: Boolean(episodes.fromApi),
            fromDirectProbe: true,
          };
        }
      }
    } catch (err) {
      console.warn('[Resolver] probeDirectSlugsApi error:', err.message);
    }
  }

  return {
    success: false,
    blocked: isBlocked,
    empty: aggregatedByUrl.size === 0,
    searchUrl: catalogWebUrl,
    bestSearchQuery: primarySearchQuery,
    candidates: Array.from(aggregatedByUrl.values()),
  };
}

/**
 * 3. Resolves stream URL for a specific episode page
 * Primary: tranimeizle.live JSON Episode API (/api/episode/{slug}) -> /api/watch/{video.id}
 * Fallback: Legacy HTML /explorer/ m3u8, Sibnet ID, or direct iframe
 */
export async function resolveEpisodeStream(episodeUrl, fansubPriority = ['TRanimeizle', 'seicode', 'BabaPro Fansub']) {
  if (!episodeUrl) return null;

  // Native Electron Desktop IPC path (dedicated Node.js stream + local HLS proxy)
  if (typeof window !== 'undefined' && window.__CLOFTHEL_DESKTOP__?.resolveEpisodeStream) {
    try {
      return await window.__CLOFTHEL_DESKTOP__.resolveEpisodeStream(episodeUrl, fansubPriority);
    } catch (e) {
      console.warn('[Resolver Desktop IPC] resolveEpisodeStream error:', e?.message);
    }
  }

  // Primary: tranimeizle.live JSON API
  const epSlug = extractSlugFromUrl(episodeUrl);
  if (epSlug && episodeUrl.includes('tranimeizle.')) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 8000);
      const res = await fetch(`${BASE_URL}/api/episode/${encodeURIComponent(epSlug)}`, {
        method: 'GET',
        headers: {
          ...API_HEADERS,
          'Referer': `${BASE_URL}/${encodeURIComponent(epSlug)}`,
        },
        signal: controller.signal,
      });
      clearTimeout(timer);

      if (isServerMaintenanceStatus(res.status)) {
        return {
          streamUrl: null,
          maintenance: true,
          httpStatus: res.status,
        };
      }

      if (res.ok) {
        const text = await res.text();
        if (!isBotBlocked(text, text.length)) {
          const epData = JSON.parse(text);
          const videos = Array.isArray(epData?.videos) ? epData.videos : [];
          if (videos.length > 0) {
            const priorities = Array.isArray(fansubPriority) && fansubPriority.length > 0
              ? fansubPriority
              : ['TRanimeizle', 'seicode', 'BabaPro Fansub'];

            const normFs = (s) => normalizeTurkish(String(s || '')).toLowerCase().trim();
            const findVideo = (predicate) => {
              for (const p of priorities) {
                const pNorm = normFs(p);
                const found = videos.find(v => {
                  const fNorm = normFs(v.fansubName);
                  return predicate(v) && fNorm && (fNorm === pNorm || fNorm.includes(pNorm) || pNorm.includes(fNorm));
                });
                if (found) return found;
              }
              return videos.find(predicate) || null;
            };

            const availableFansubs = [...new Set(videos.map(v => v?.fansubName).filter(Boolean))];
            console.log(`🏷️ [Resolver Fansub] Bölüm: ${epSlug} | Mevcut Fansublar: [${availableFansubs.join(', ') || 'Yok'}] | Öncelik: [${priorities.join(' > ')}]`);

            // 1. Prefer native HLS (AitrVip) with user's fansub priority
            const hlsVideo = findVideo(v => v && v.hls === true) ||
                             findVideo(v => v && /aitr/i.test(v.providerName || ''));
            if (hlsVideo && hlsVideo.id) {
              console.log(`✅ [Resolver Fansub] Seçilen Fansub: "${hlsVideo.fansubName || 'Bilinmiyor'}" | Oynatıcı: ${hlsVideo.providerName || 'AitrVip'} (HLS) | Bölüm: ${epSlug}`);
              return {
                streamUrl: `${BASE_URL}/api/watch/${hlsVideo.id}`,
                episodeSlug: epSlug,
                videoId: hlsVideo.id,
                format: 'hls',
                sourceType: 'tranimeizle_live_hls',
                fansub: hlsVideo.fansubName || null,
                provider: hlsVideo.providerName || 'AitrVip',
                availableFansubs,
                introStart: hlsVideo.introStart ?? null,
                introEnd: hlsVideo.introEnd ?? null,
                outroStart: hlsVideo.outroStart ?? null,
                outroEnd: hlsVideo.outroEnd ?? null,
              };
            }

            // 2. Fallback: Sibnet provider via /api/watch/{id}
            const sibnetVideo = findVideo(v => v && /sibnet/i.test(v.providerName || ''));
            if (sibnetVideo && sibnetVideo.id) {
              const wRes = await fetch(`${BASE_URL}/api/watch/${sibnetVideo.id}`, {
                method: 'GET',
                headers: {
                  ...API_HEADERS,
                  'Referer': `${BASE_URL}/${encodeURIComponent(epSlug)}`,
                },
              });
              if (wRes.ok) {
                const wBody = (await wRes.text()).trim();
                const sibMatch = wBody.match(/video\.sibnet\.ru\/(?:shell\.php\?videoid=|v\/|video)(\d+)/i) ||
                                 wBody.match(/[?&]videoid=(\d+)/i);
                if (sibMatch) {
                  console.log(`✅ [Resolver Fansub] Seçilen Fansub: "${sibnetVideo.fansubName || 'Bilinmiyor'}" | Oynatıcı: ${sibnetVideo.providerName || 'Sibnet'} | Bölüm: ${epSlug}`);
                  return {
                    streamUrl: `sibnet:${sibMatch[1]}`,
                    sibnetId: sibMatch[1],
                    format: 'sibnet',
                    sourceType: 'sibnet',
                    fansub: sibnetVideo.fansubName || null,
                    provider: sibnetVideo.providerName || 'Sibnet',
                    availableFansubs,
                  };
                }
              }
            }
          }
        }
      }
    } catch (apiErr) {
      console.warn('[Resolver] /api/episode resolve error, falling back to HTML:', apiErr.message);
    }
  }

  const { html, size, ok } = await fetchHtml(episodeUrl);
  if (!ok || isBotBlocked(html, size)) {
    console.warn('[Resolver] Episode page blocked or unreadable:', episodeUrl);
    return null;
  }

  // Detect fansub from HTML if available
  let detectedFansub = null;
  const fansubMatch = html.match(/class=["'][^"']*fansubSelector[^"']*active[^"']*["'][^>]*data-fad=["']([^"']+)["']/i) ||
                      html.match(/class=["'][^"']*fansubSelector[^"']*["'][^>]*data-fad=["']([^"']+)["']/i) ||
                      html.match(/id=["']fansubInfoLink["'][^>]*>([^<]+)<\/a>/i);
  if (fansubMatch) {
    detectedFansub = fansubMatch[1].trim();
  }

  // 1. Check for /explorer/ URLs in iframes, scripts, or data attributes
  const explorerMatch = html.match(/(https?:\/\/[^\/"'\s]+)?\/explorer\/[a-zA-Z0-9_-]+\/[a-zA-Z0-9_-]+[^\s"']*/i);
  if (explorerMatch) {
    const explorerUrl = explorerMatch[0].startsWith('http')
      ? explorerMatch[0]
      : `${BASE_URL}${explorerMatch[0]}`;
    const m3u8Url = transformExplorerToM3u8(explorerUrl);
    if (m3u8Url) {
      return {
        streamUrl: m3u8Url,
        format: 'hls',
        sourceType: 'tranimeizle_native',
        fansub: detectedFansub,
      };
    }
  }

  // 2. Check for Sibnet player iframes
  const sibnetMatch = html.match(/video\.sibnet\.ru\/(?:shell\.php\?videoid=|v\/|video)(\d+)/i);
  if (sibnetMatch) {
    const sibnetId = sibnetMatch[1];
    return {
      streamUrl: `sibnet:${sibnetId}`,
      sibnetId,
      format: 'sibnet',
      sourceType: 'sibnet',
      fansub: detectedFansub,
    };
  }

  // 3. Check for general iframe src
  const iframeMatch = html.match(/<iframe[^>]+src=["']([^"']+)["']/i);
  if (iframeMatch) {
    const iframeSrc = iframeMatch[1];
    if (iframeSrc.includes('/explorer/')) {
      const fullUrl = iframeSrc.startsWith('http') ? iframeSrc : `${BASE_URL}${iframeSrc}`;
      const m3u8 = transformExplorerToM3u8(fullUrl);
      if (m3u8) {
        return {
          streamUrl: m3u8,
          format: 'hls',
          sourceType: 'tranimeizle_native',
          fansub: detectedFansub,
        };
      }
    }
    return {
      streamUrl: iframeSrc,
      format: 'iframe',
      sourceType: 'external_iframe',
      fansub: detectedFansub,
    };
  }

  return null;
}
