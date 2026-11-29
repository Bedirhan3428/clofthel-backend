/**
 * Dedicated Electron Main-Process Scraper (Pure Node.js)
 * Zero CORS, zero browser header restrictions, full AniList/MAL ID verification,
 * multi-name Latin synonym search, direct slug probing, and direct HLS resolution.
 */

const BASE_URL = 'https://www.tranimeizle.live';
const CHROME_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/133.0.0.0 Safari/537.36';

const API_HEADERS = {
  'User-Agent': CHROME_UA,
  'Accept': 'application/json, text/plain, */*',
  'Accept-Language': 'tr-TR,tr;q=0.9,en-US;q=0.8,en;q=0.7',
  'Origin': BASE_URL,
  'Referer': `${BASE_URL}/katalog`,
};

function isMaintenanceStatus(status) {
  const code = Number(status) || 0;
  return code >= 500 && code < 600;
}

function normalizeTurkish(str) {
  return String(str || '')
    .replace(/ı/g, 'i')
    .replace(/İ/g, 'i')
    .replace(/ş/g, 's')
    .replace(/Ş/g, 's')
    .replace(/ğ/g, 'g')
    .replace(/Ğ/g, 'g')
    .replace(/ü/g, 'u')
    .replace(/Ü/g, 'u')
    .replace(/ö/g, 'o')
    .replace(/Ö/g, 'o')
    .replace(/ç/g, 'c')
    .replace(/Ç/g, 'c')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

function normalizeForMatch(str) {
  return normalizeTurkish(str)
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function toSlug(str) {
  return normalizeTurkish(str)
    .toLowerCase()
    .replace(/['’`]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function stripSeasonFromTitle(str) {
  return String(str || '')
    .replace(/\b(?:\d+(?:st|nd|rd|th)?\s*(?:season|sezon)|(?:season|sezon)\s*\d+|(?:part|cour|kisim|kısım)\s*\d+|(?:the\s+)?final\s*(?:season|sezon)?)\b/gi, '')
    .replace(/[:\-–—\s]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function stripSeasonFromSlug(slug) {
  return String(slug || '')
    .replace(/-(?:season|sezon)-\d+$/i, '')
    .replace(/-\d+(?:st|nd|rd|th)?-(?:season|sezon)$/i, '')
    .replace(/-(?:the-)?final-(?:season|sezon)$/i, '')
    .replace(/-(?:part|cour|kisim)-\d+$/i, '')
    .replace(/-\d+$/i, '')
    .replace(/-+$/g, '');
}

function extractSlugFromUrl(url) {
  if (!url || typeof url !== 'string') return '';
  const clean = url.split('?')[0].split('#')[0].replace(/\/+$/, '');
  const mAnime = clean.match(/\/anime\/([^/]+)$/i);
  if (mAnime) return decodeURIComponent(mAnime[1]);
  const mRoot = clean.match(/^https?:\/\/[^/]+\/([^/]+)$/i) || clean.match(/^\/([^/]+)$/);
  if (mRoot) return decodeURIComponent(mRoot[1]);
  return '';
}

function isLatinReadable(s) {
  const str = String(s || '').trim();
  if (str.length < 2 || str.length > 90) return false;
  if (/[\u0400-\u04ff\u0590-\u06ff\u0e00-\u0e7f\u3000-\u9fff\uac00-\ud7af]/.test(str)) return false;
  return /[a-zA-Z]{2,}/.test(normalizeTurkish(str));
}

function formatAiredAtTr(airedAt) {
  if (!airedAt) return '';
  try {
    const d = new Date(String(airedAt).replace(' ', 'T'));
    if (isNaN(d.getTime())) return '';
    const months = ['Oca', 'Şub', 'Mar', 'Nis', 'May', 'Haz', 'Tem', 'Ağu', 'Eyl', 'Eki', 'Kas', 'Ara'];
    return `${d.getDate()} ${months[d.getMonth()]} ${d.getFullYear()}`;
  } catch {
    return '';
  }
}

function extractExternalIds(detail) {
  const out = { anilistId: null, malId: null };
  const links = detail?.externalLinks;
  if (!Array.isArray(links)) return out;
  for (const link of links) {
    if (!link?.url) continue;
    const u = String(link.url);
    if (!out.anilistId && (link.provider === 'aniList' || /anilist\.co\/anime\//i.test(u))) {
      const m = u.match(/anilist\.co\/anime\/(\d+)/i);
      if (m) out.anilistId = parseInt(m[1], 10);
    }
    if (!out.malId && (link.provider === 'myAnimeList' || /myanimelist\.net\/anime\//i.test(u))) {
      const m = u.match(/myanimelist\.net\/anime\/(\d+)/i);
      if (m) out.malId = parseInt(m[1], 10);
    }
  }
  return out;
}

function buildSearchQueries(animeInfo) {
  const queries = [];
  const seen = new Set();
  const push = (q) => {
    const clean = String(q || '').replace(/\s+/g, ' ').trim();
    if (!clean || clean.length < 2) return;
    if (/^\d+[\s.]*(sezon|season)?$/i.test(clean)) return;
    const key = clean.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      queries.push(clean);
    }
  };

  push(animeInfo.title_romaji);
  push(animeInfo.title_english);
  push(animeInfo.season_title);
  push(animeInfo.title);
  push(animeInfo.orijinal_ad);

  const bases = [
    animeInfo.title_romaji,
    animeInfo.title_english,
    animeInfo.franchise_title,
    animeInfo.parent_title,
    animeInfo.title,
  ].filter(Boolean);

  for (const raw of bases) {
    const stripped = stripSeasonFromTitle(raw);
    if (stripped.length >= 3) push(stripped);
    const beforeColon = String(raw).split(/[:：–—]/)[0].trim();
    if (beforeColon.length >= 4 && beforeColon.length < String(raw).length - 3) {
      push(stripSeasonFromTitle(beforeColon) || beforeColon);
    }
  }

  if (Array.isArray(animeInfo.synonyms)) {
    const latin = animeInfo.synonyms
      .filter(isLatinReadable)
      .map((s) => String(s).replace(/\s+/g, ' ').trim())
      .sort((a, b) => a.length - b.length);
    for (const s of latin.slice(0, 10)) {
      push(s);
      const st = stripSeasonFromTitle(s);
      if (st.length >= 3) push(st);
    }
  }

  return queries.slice(0, 16);
}

async function fetchJsonWithTimeout(url, options = {}, timeoutMs = 8000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...options, signal: controller.signal });
    clearTimeout(timer);
    if (isMaintenanceStatus(res.status)) {
      return { ok: false, status: res.status, maintenance: true, data: null };
    }
    if (!res.ok) {
      return { ok: false, status: res.status, maintenance: false, data: null };
    }
    const text = await res.text();
    const trimmed = text.trim();
    if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) {
      return { ok: false, status: res.status, maintenance: false, data: null };
    }
    return { ok: true, status: res.status, maintenance: false, data: JSON.parse(trimmed) };
  } catch (err) {
    clearTimeout(timer);
    return { ok: false, status: 0, maintenance: false, error: err.message, data: null };
  }
}

async function searchCatalogNode(query) {
  const r = await fetchJsonWithTimeout(
    `${BASE_URL}/api/search/catalog`,
    {
      method: 'POST',
      headers: {
        ...API_HEADERS,
        'Content-Type': 'application/json',
        'Referer': `${BASE_URL}/katalog?q=${encodeURIComponent(query)}`,
      },
      body: JSON.stringify({
        requests: [{ indexName: 'anime', params: { query, hitsPerPage: 36, page: 0 } }],
      }),
    },
    8000
  );
  if (r.maintenance) return { ok: false, maintenance: true, status: r.status, hits: [] };
  if (!r.ok) return { ok: false, maintenance: false, status: r.status, hits: [] };

  const rawHits = r.data?.results?.[0]?.hits || [];
  const hits = rawHits
    .filter((h) => h && h.slug)
    .map((h) => ({
      url: `${BASE_URL}/anime/${h.slug}`,
      slug: h.slug,
      title: h.title?.primary || h.title?.romaji || h.title?.english || '',
      title_romaji: h.title?.romaji || '',
      title_english: h.title?.english || '',
      format: h.type || '',
      year: h.year || null,
    }));
  return { ok: true, maintenance: false, status: r.status, hits };
}

async function fetchAnimeDetailNode(slug) {
  if (!slug) return null;
  const r = await fetchJsonWithTimeout(
    `${BASE_URL}/api/anime/${encodeURIComponent(slug)}`,
    {
      method: 'GET',
      headers: { ...API_HEADERS, 'Referer': `${BASE_URL}/anime/${encodeURIComponent(slug)}` },
    },
    6000
  );
  return r.ok ? r.data : null;
}

async function fetchEpisodesNode(slugOrUrl) {
  const slug = String(slugOrUrl || '').includes('/') ? extractSlugFromUrl(slugOrUrl) : String(slugOrUrl || '').trim();
  if (!slug) return [];
  const r = await fetchJsonWithTimeout(
    `${BASE_URL}/api/anime/${encodeURIComponent(slug)}/episodes?limit=3000`,
    {
      method: 'GET',
      headers: { ...API_HEADERS, 'Referer': `${BASE_URL}/anime/${encodeURIComponent(slug)}` },
    },
    10000
  );
  const rawList = Array.isArray(r.data?.items)
    ? r.data.items
    : (Array.isArray(r.data?.episodes) ? r.data.episodes : []);
  if (!r.ok || rawList.length === 0) return [];

  const byNum = new Map();
  for (const ep of rawList) {
    if (!ep?.slug) continue;
    const epNum = parseInt(ep.number ?? ep.episodeNumber, 10);
    if (isNaN(epNum) || epNum <= 0) continue;
    const lowerSlug = String(ep.slug).toLowerCase();
    if (lowerSlug.includes('ozel-bolum') || /[-_](?:ova|oad|sp)[-_]/i.test(lowerSlug)) continue;
    const rawThumb = ep.thumbnailUrl || ep.posterUrl || '';
    const fullThumb = rawThumb
      ? (rawThumb.startsWith('http') ? rawThumb : `${BASE_URL}${rawThumb.startsWith('/') ? '' : '/'}${rawThumb}`)
      : '';
    if (!byNum.has(epNum)) {
      byNum.set(epNum, {
        number: epNum,
        episode_number: epNum,
        title: `${epNum}. Bölüm`,
        episode_title: `${epNum}. Bölüm`,
        url: `${BASE_URL}/${ep.slug}`,
        slug: ep.slug,
        thumbnail: fullThumb,
        release_date: formatAiredAtTr(ep.airedAt),
      });
    }
  }
  return Array.from(byNum.values()).sort((a, b) => a.number - b.number);
}

function titleOverlapScore(cand, animeInfo) {
  const targets = [
    animeInfo.title_romaji,
    animeInfo.title_english,
    animeInfo.title,
    animeInfo.season_title,
    ...(Array.isArray(animeInfo.synonyms) ? animeInfo.synonyms.filter(isLatinReadable) : []),
  ]
    .filter(Boolean)
    .map(normalizeForMatch)
    .filter(Boolean);

  const candTitles = [cand.title, cand.title_romaji, cand.title_english]
    .filter(Boolean)
    .map(normalizeForMatch)
    .filter(Boolean);

  let best = 0;
  for (const ct of candTitles) {
    for (const tt of targets) {
      if (ct === tt) return 1000;
      if (ct.includes(tt) || tt.includes(ct)) {
        best = Math.max(best, 700);
      } else {
        const cSet = new Set(ct.split(' ').filter((w) => w.length >= 2));
        const tWords = tt.split(' ').filter((w) => w.length >= 2);
        if (tWords.length > 0 && cSet.size > 0) {
          let hits = 0;
          for (const w of tWords) if (cSet.has(w)) hits++;
          const ratio = (2 * hits) / (cSet.size + tWords.length);
          best = Math.max(best, Math.round(ratio * 600));
        }
      }
    }
  }
  return best;
}

async function verifyCandidatesNode(candidates, animeInfo) {
  const targetAnilistId = parseInt(animeInfo.anilist_id || animeInfo.id, 10) || 0;
  const targetMalId = parseInt(animeInfo.idMal || animeInfo.mal_id, 10) || 0;

  const ranked = [...candidates]
    .map((c) => ({ cand: c, score: titleOverlapScore(c, animeInfo) }))
    .sort((a, b) => b.score - a.score);

  const toCheck = ranked.slice(0, 8);
  const details = await Promise.all(toCheck.map((item) => fetchAnimeDetailNode(item.cand.slug)));

  const contradicted = new Set();
  for (let i = 0; i < toCheck.length; i++) {
    const item = toCheck[i];
    const detail = details[i];
    if (!detail) continue;
    const ids = extractExternalIds(detail);

    if ((targetAnilistId > 0 && ids.anilistId === targetAnilistId) ||
        (targetMalId > 0 && ids.malId === targetMalId)) {
      return {
        url: item.cand.url,
        slug: detail.slug || item.cand.slug,
        verifiedById: true,
      };
    }
    if ((targetAnilistId > 0 && ids.anilistId && ids.anilistId !== targetAnilistId) ||
        (targetMalId > 0 && ids.malId && ids.malId !== targetMalId)) {
      contradicted.add(item.cand.slug);
    }
  }

  // Fallback only if strong exact/near-exact title match and not contradicted by ID
  const best = ranked.find((r) => !contradicted.has(r.cand.slug) && r.score >= 700);
  if (best) {
    return {
      url: best.cand.url,
      slug: best.cand.slug,
      verifiedById: false,
    };
  }
  return null;
}

async function probeDirectSlugsNode(animeInfo, targetSeason) {
  const season = parseInt(targetSeason, 10) || 1;
  const targetAnilistId = parseInt(animeInfo.anilist_id || animeInfo.id, 10) || 0;
  const targetMalId = parseInt(animeInfo.idMal || animeInfo.mal_id, 10) || 0;

  const slugs = [];
  const seen = new Set();
  const pushSlug = (s) => {
    const clean = String(s || '').replace(/-+/g, '-').replace(/^-+|-+$/g, '');
    if (!clean || clean.length < 4 || clean.length > 90 || seen.has(clean)) return;
    seen.add(clean);
    slugs.push(clean);
  };

  const latinSynonyms = (Array.isArray(animeInfo.synonyms) ? animeInfo.synonyms : [])
    .filter(isLatinReadable)
    .map((s) => String(s).trim())
    .sort((a, b) => a.length - b.length);

  const sources = [
    ...latinSynonyms,
    animeInfo.title_romaji,
    animeInfo.title_english,
    animeInfo.title,
    animeInfo.franchise_title,
  ].filter(Boolean);

  for (const src of sources) {
    const full = toSlug(src);
    if (!full || full.length < 3) continue;
    const base = stripSeasonFromSlug(full) || full;
    if (season > 1) {
      pushSlug(`${base}-${season}-sezon-izle`);
      pushSlug(`${base}-sezon-${season}-izle`);
      pushSlug(`${base}-${season}-izle`);
      if (full !== base) pushSlug(`${full}-izle`);
    } else {
      pushSlug(`${full}-izle`);
      if (base !== full) pushSlug(`${base}-izle`);
    }
    if (slugs.length >= 18) break;
  }

  for (let i = 0; i < slugs.length; i += 6) {
    const batch = slugs.slice(i, i + 6);
    const details = await Promise.all(batch.map((slug) => fetchAnimeDetailNode(slug)));
    for (let j = 0; j < batch.length; j++) {
      const detail = details[j];
      if (!detail) continue;
      const slug = detail.slug || batch[j];
      const ids = extractExternalIds(detail);
      if ((targetAnilistId > 0 && ids.anilistId === targetAnilistId) ||
          (targetMalId > 0 && ids.malId === targetMalId)) {
        return { url: `${BASE_URL}/anime/${slug}`, slug, verifiedById: true };
      }
    }
  }
  return null;
}

async function searchAndExtractEpisodesDesktop(animeInput, seasonNum = 1) {
  const targetSeason = parseInt(seasonNum, 10) || 1;
  const animeInfo =
    typeof animeInput === 'object' && animeInput !== null
      ? { ...animeInput }
      : { title: String(animeInput || ''), title_romaji: String(animeInput || '') };

  const queries = buildSearchQueries(animeInfo);
  const primaryQuery = queries[0] || 'anime';
  const aggregated = new Map();

  for (const q of queries) {
    const res = await searchCatalogNode(q);
    if (res.maintenance) {
      return {
        success: false,
        blocked: false,
        maintenance: true,
        httpStatus: res.status || 503,
        empty: true,
        bestSearchQuery: q,
        candidates: [],
      };
    }
    if (res.ok && res.hits.length > 0) {
      for (const h of res.hits) {
        if (!aggregated.has(h.url)) aggregated.set(h.url, h);
      }
      const matched = await verifyCandidatesNode(Array.from(aggregated.values()), animeInfo);
      if (matched && matched.verifiedById) {
        const episodes = await fetchEpisodesNode(matched.slug);
        if (episodes.length > 0) {
          return {
            success: true,
            targetUrl: matched.url,
            slug: matched.slug,
            verifiedById: true,
            episodes: episodes.slice(0, 50),
            allEpisodes: episodes,
            candidates: Array.from(aggregated.values()),
            bestSearchQuery: q,
            searchUrl: matched.url,
            total: episodes.length,
            fromApi: true,
          };
        }
      }
    }
  }

  if (aggregated.size > 0) {
    const matched = await verifyCandidatesNode(Array.from(aggregated.values()), animeInfo);
    if (matched) {
      const episodes = await fetchEpisodesNode(matched.slug);
      if (episodes.length > 0) {
        return {
          success: true,
          targetUrl: matched.url,
          slug: matched.slug,
          verifiedById: Boolean(matched.verifiedById),
          episodes: episodes.slice(0, 50),
          allEpisodes: episodes,
          candidates: Array.from(aggregated.values()),
          bestSearchQuery: primaryQuery,
          searchUrl: matched.url,
          total: episodes.length,
          fromApi: true,
        };
      }
    }
  }

  // Fallback: direct slug probe for titles unindexed in Algolia (e.g. Hyakkano)
  const probed = await probeDirectSlugsNode(animeInfo, targetSeason);
  if (probed) {
    const episodes = await fetchEpisodesNode(probed.slug);
    if (episodes.length > 0) {
      return {
        success: true,
        targetUrl: probed.url,
        slug: probed.slug,
        verifiedById: true,
        episodes: episodes.slice(0, 50),
        allEpisodes: episodes,
        candidates: Array.from(aggregated.values()),
        bestSearchQuery: probed.slug,
        searchUrl: probed.url,
        total: episodes.length,
        fromApi: true,
        fromDirectProbe: true,
      };
    }
  }

  return {
    success: false,
    blocked: false,
    maintenance: false,
    empty: aggregated.size === 0,
    bestSearchQuery: primaryQuery,
    candidates: Array.from(aggregated.values()),
  };
}

async function resolveEpisodeStreamDesktop(episodeUrl, fansubPriority = ['TRanimeizle', 'seicode', 'BabaPro Fansub'], localOrigin = '') {
  if (!episodeUrl) return null;
  const epSlug = extractSlugFromUrl(episodeUrl);
  if (!epSlug) return null;

  const r = await fetchJsonWithTimeout(
    `${BASE_URL}/api/episode/${encodeURIComponent(epSlug)}`,
    {
      method: 'GET',
      headers: { ...API_HEADERS, 'Referer': `${BASE_URL}/${encodeURIComponent(epSlug)}` },
    },
    8000
  );

  if (r.maintenance) {
    return { streamUrl: null, maintenance: true, httpStatus: r.status || 503 };
  }
  if (!r.ok) return null;

  const videos = Array.isArray(r.data?.videos) ? r.data.videos : [];
  if (videos.length === 0) return null;

  const priorities =
    Array.isArray(fansubPriority) && fansubPriority.length > 0
      ? fansubPriority
      : ['TRanimeizle', 'seicode', 'BabaPro Fansub'];

  const normFs = (s) => normalizeTurkish(String(s || '')).toLowerCase().trim();
  const findVideo = (pred) => {
    for (const p of priorities) {
      const pNorm = normFs(p);
      const found = videos.find((v) => {
        const fNorm = normFs(v?.fansubName);
        return pred(v) && fNorm && (fNorm === pNorm || fNorm.includes(pNorm) || pNorm.includes(fNorm));
      });
      if (found) return found;
    }
    return videos.find(pred) || null;
  };

  const availableFansubs = [...new Set(videos.map((v) => v?.fansubName).filter(Boolean))];

  // 1. Native HLS (AitrVip) — resolve /api/watch/{id} directly in Node.js and route via local /__hls__ proxy!
  const hlsVideo =
    findVideo((v) => v && v.hls === true) ||
    findVideo((v) => v && /aitr/i.test(v.providerName || ''));

  if (hlsVideo && hlsVideo.id) {
    const watchApiUrl = `${BASE_URL}/api/watch/${hlsVideo.id}`;
    const proxiedUrl = localOrigin
      ? `${localOrigin}/__hls__?url=${encodeURIComponent(watchApiUrl)}`
      : watchApiUrl;

    return {
      streamUrl: proxiedUrl,
      rawStreamUrl: watchApiUrl,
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

  // 2. Sibnet fallback
  const sibnetVideo = findVideo((v) => v && /sibnet/i.test(v.providerName || ''));
  if (sibnetVideo && sibnetVideo.id) {
    try {
      const wRes = await fetch(`${BASE_URL}/api/watch/${sibnetVideo.id}`, {
        method: 'GET',
        headers: { ...API_HEADERS, 'Referer': `${BASE_URL}/${encodeURIComponent(epSlug)}` },
      });
      if (wRes.ok) {
        const wBody = (await wRes.text()).trim();
        const m =
          wBody.match(/video\.sibnet\.ru\/(?:shell\.php\?videoid=|v\/|video)(\d+)/i) ||
          wBody.match(/[?&]videoid=(\d+)/i);
        if (m) {
          return {
            streamUrl: `sibnet:${m[1]}`,
            sibnetId: m[1],
            format: 'sibnet',
            sourceType: 'sibnet',
            fansub: sibnetVideo.fansubName || null,
            provider: sibnetVideo.providerName || 'Sibnet',
            availableFansubs,
          };
        }
      }
    } catch {}
  }

  return null;
}

module.exports = {
  searchAndExtractEpisodesDesktop,
  resolveEpisodeStreamDesktop,
  fetchEpisodesNode,
  CHROME_UA,
  BASE_URL,
};
