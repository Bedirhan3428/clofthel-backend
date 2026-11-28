const express = require('express');
const Groq = require('groq-sdk');
const User = require('../models/User');
const { protect } = require('../middleware/authMiddleware');

const router = express.Router();

const DEFAULT_MONTHLY_TOKEN_LIMIT = Number(process.env.AI_MONTHLY_TOKEN_LIMIT) || 50000; // 50k tokens = 100 kredi/ay
const TOKENS_PER_CREDIT = Number(process.env.AI_TOKENS_PER_CREDIT) || 500;

let cachedWorkingGroqModel = null;

async function discoverActiveGroqChatModels(groq) {
  try {
    const list = await groq.models.list();
    const ids = (list?.data || [])
      .filter((m) => m && m.id && m.active !== false)
      .map((m) => String(m.id))
      .filter((id) => !/whisper|tts|playai|guard|distil-whisper|orpheus|embed|rerank/i.test(id));

    // Prefer fast/quality conversational models first
    ids.sort((a, b) => {
      const score = (x) => {
        if (/llama-3\.3-70b/i.test(x)) return 100;
        if (/llama-4/i.test(x)) return 95;
        if (/llama-3\.1-8b/i.test(x)) return 90;
        if (/qwen/i.test(x)) return 85;
        if (/gpt-oss/i.test(x)) return 80;
        if (/llama/i.test(x)) return 75;
        return 50;
      };
      return score(b) - score(a);
    });
    return ids;
  } catch (err) {
    console.warn('[AI Chat] groq.models.list() failed:', err.message);
    return [];
  }
}

function getCurrentMonthKey() {
  const now = new Date();
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

function getNextMonthResetIso() {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1, 0, 0, 0)).toISOString();
}

function buildQuotaSnapshot(user) {
  const monthKey = getCurrentMonthKey();
  const usage = user.aiUsage || {};
  const isSameMonth = usage.monthKey === monthKey;
  const tokensUsed = isSameMonth ? Math.max(0, Number(usage.tokensUsed) || 0) : 0;
  const monthlyTokenLimit =
    Number(usage.monthlyTokenLimit) > 0
      ? Number(usage.monthlyTokenLimit)
      : DEFAULT_MONTHLY_TOKEN_LIMIT;

  const remainingTokens = Math.max(0, monthlyTokenLimit - tokensUsed);
  const totalCredits = Math.max(1, Math.round(monthlyTokenLimit / TOKENS_PER_CREDIT));
  const remainingCredits = Math.min(totalCredits, Math.ceil(remainingTokens / TOKENS_PER_CREDIT));
  const usedCredits = Math.max(0, totalCredits - remainingCredits);

  return {
    monthKey,
    tokensUsed,
    monthlyTokenLimit,
    remainingTokens,
    totalCredits,
    remainingCredits,
    usedCredits,
    tokensPerCredit: TOKENS_PER_CREDIT,
    resetDate: getNextMonthResetIso(),
  };
}

const ANILIST_LOOKUP_QUERY = `
  query ($search: String) {
    Media(search: $search, type: ANIME, format_in: [TV, MOVIE, ONA], sort: [SEARCH_MATCH, POPULARITY_DESC]) {
      id
      title {
        romaji
        english
        native
      }
      coverImage {
        extraLarge
        large
      }
      bannerImage
      averageScore
      episodes
      format
      status
      genres
      seasonYear
      description(asHtml: false)
    }
  }
`;

async function lookupAnimeOnAniList(title) {
  if (!title || typeof title !== 'string') return null;
  try {
    const res = await fetch('https://graphql.anilist.co', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        query: ANILIST_LOOKUP_QUERY,
        variables: { search: title.trim() },
      }),
    });
    if (!res.ok) return null;
    const json = await res.json();
    const m = json?.data?.Media;
    if (!m || !m.id) return null;

    const displayTitle = m.title?.english || m.title?.romaji || m.title?.native || title.trim();
    const cover = m.coverImage?.extraLarge || m.coverImage?.large || null;

    return {
      _id: m.id,
      id: m.id,
      anilist_id: m.id,
      title: displayTitle,
      title_english: m.title?.english || displayTitle,
      title_romaji: m.title?.romaji || displayTitle,
      orijinal_ad: displayTitle,
      coverImage: cover,
      cover_image: cover,
      bannerImage: m.bannerImage || null,
      banner_image: m.bannerImage || null,
      averageScore: m.averageScore || null,
      average_score: m.averageScore || null,
      episodes: m.episodes || null,
      total_episodes: m.episodes || null,
      format: m.format || 'TV',
      status: m.status || 'FINISHED',
      genres: Array.isArray(m.genres) ? m.genres.slice(0, 4) : [],
      seasonYear: m.seasonYear || null,
      description: m.description ? String(m.description).replace(/<[^>]+>/g, '').trim() : null,
    };
  } catch (err) {
    console.warn('[AI AniList Lookup Error]', title, err.message);
    return null;
  }
}

const SYSTEM_PROMPT = `Sen Clofthel uygulamasının samimi, zeki ve zevkli anime sohbet asistanısın.
Kullanıcıyla doğal, akıcı ve kısa Türkçe sohbet et.
- Kullanıcı sadece sohbet ediyorsa ("selam", "nasılsın", "bugün çok yoruldum" vb.), samimi ve empatik cevap ver; gereksiz yere anime listesi yığma (istersen sohbetin akışında ruh haline uygun 1 anime önerebilirsin).
- Kullanıcı anime önerisi istediğinde veya ruh haline göre bir şeyler aradığında EN FAZLA 1 veya 2 nokta atışı anime öner.
- Bir anime önerdiğinde, o animeyi metnin içinde tam olarak kendi satırında şu özel etiketle yerleştir:
[[ANIME:Official English or Romaji Title]]
- Etiketin içine SADECE animenin gerçek İngilizce veya Romaji adını yaz (örnek: [[ANIME:Frieren: Beyond Journey's End]] veya [[ANIME:Steins;Gate]]). Parantez, yıl veya Türkçe açıklama ekleme.
- Etiketten önce veya sonra 1-2 cümleyle neden kullanıcının o anki ruh haline/isteğine uyduğunu sıcak bir dille anlat.
- Asla uzun madde listeleri veya robotik giriş cümleleri yazma; gerçek bir anime dostu gibi konuş.`;

// GET /api/ai/quota -> Kullanıcının aylık AI kredi & token durumunu döndürür
router.get('/quota', protect, async (req, res) => {
  try {
    const user = await User.findById(req.user._id).select('aiUsage role');
    if (!user) {
      return res.status(404).json({ success: false, error: 'Kullanıcı bulunamadı.' });
    }
    const quota = buildQuotaSnapshot(user);
    res.status(200).json({ success: true, quota });
  } catch (error) {
    console.error('[AI Quota Error]', error);
    res.status(500).json({ success: false, error: 'Kredi bilgisi alınamadı.' });
  }
});

async function handleAiChat(req, res) {
  try {
    const apiKey = (process.env.GROQ_API_KEY || '').trim().replace(/^['"]|['"]$/g, '');
    if (!apiKey) {
      return res.status(503).json({
        success: false,
        error: 'AI servisi şu anda yapılandırılmamış (GROQ_API_KEY eksik).',
      });
    }

    const user = await User.findById(req.user._id).select('aiUsage role');
    if (!user) {
      return res.status(401).json({ success: false, error: 'Oturum geçersiz.' });
    }

    // 1. Aylık kredi/token kotası kontrolü
    const preQuota = buildQuotaSnapshot(user);
    if (preQuota.remainingTokens <= 0) {
      return res.status(429).json({
        success: false,
        code: 'QUOTA_EXCEEDED',
        error: 'Aylık AI kredin doldu. Yeni ayda otomatik yenilenecek.',
        quota: preQuota,
      });
    }

    // Support both multi-turn `messages` array and legacy single `prompt`
    let chatMessages = [];
    if (Array.isArray(req.body?.messages) && req.body.messages.length > 0) {
      chatMessages = req.body.messages
        .filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string' && m.content.trim())
        .slice(-10)
        .map((m) => ({
          role: m.role,
          content: m.content.trim().slice(0, 800),
        }));
    } else if (typeof req.body?.prompt === 'string' && req.body.prompt.trim()) {
      chatMessages = [{ role: 'user', content: req.body.prompt.trim().slice(0, 800) }];
    }

    if (chatMessages.length === 0) {
      return res.status(400).json({ success: false, error: 'Lütfen bir mesaj yazın.' });
    }

    const groq = new Groq({ apiKey });
    const envModel = (process.env.GROQ_MODEL || '').trim();
    const initialModels = [
      ...(cachedWorkingGroqModel ? [cachedWorkingGroqModel] : []),
      ...(envModel ? [envModel] : []),
      'llama-3.3-70b-versatile',
      'llama-3.1-8b-instant',
      'openai/gpt-oss-20b',
      'openai/gpt-oss-120b',
    ];
    const tried = new Set();
    let rawReply = '';
    let usedTokens = 0;
    let lastErr = null;

    const tryModelList = async (list) => {
      for (const model of list) {
        if (!model || tried.has(model)) continue;
        tried.add(model);
        try {
          const completion = await groq.chat.completions.create({
            messages: [{ role: 'system', content: SYSTEM_PROMPT }, ...chatMessages],
            model,
            temperature: 0.72,
            max_tokens: 600,
          });
          rawReply = (completion.choices?.[0]?.message?.content || '').trim();
          usedTokens = Number(completion.usage?.total_tokens) || 0;
          if (rawReply) {
            cachedWorkingGroqModel = model;
            return true;
          }
        } catch (err) {
          lastErr = err;
          console.warn(`[AI Chat] Model ${model} failed (${err.status || 'err'}):`, err.message);
        }
      }
      return false;
    };

    const ok = await tryModelList(initialModels);
    if (!ok) {
      // Live discovery: query Groq's /openai/v1/models for currently active models on this API key
      const discovered = await discoverActiveGroqChatModels(groq);
      if (discovered.length > 0) {
        console.log('[AI Chat] Discovered active Groq models:', discovered.slice(0, 5).join(', '));
        await tryModelList(discovered.slice(0, 5));
      }
    }

    if (!rawReply) {
      throw lastErr || new Error('Yapay zeka yanıt üretemedi.');
    }

    // Fallback token estimate if provider omits usage
    if (usedTokens <= 0) {
      const charTotal =
        SYSTEM_PROMPT.length +
        chatMessages.reduce((sum, m) => sum + m.content.length, 0) +
        rawReply.length;
      usedTokens = Math.max(250, Math.ceil(charTotal / 3.5));
    }

    // 2. Kullanılan gerçek token sayısını kullanıcının aylık kotasına işle
    const currentMonth = getCurrentMonthKey();
    const prevUsed = user.aiUsage?.monthKey === currentMonth ? (Number(user.aiUsage?.tokensUsed) || 0) : 0;
    user.aiUsage = {
      monthKey: currentMonth,
      tokensUsed: prevUsed + usedTokens,
      monthlyTokenLimit: user.aiUsage?.monthlyTokenLimit || null,
    };
    await user.save();

    const postQuota = buildQuotaSnapshot(user);

    // 3. Extract [[ANIME:Title]] tags and resolve them in parallel on AniList
    const tagRegex = /\[\[ANIME:\s*([^\]]+?)\s*\]\]/gi;
    const foundTitles = [];
    let match;
    while ((match = tagRegex.exec(rawReply)) !== null) {
      const title = match[1].trim();
      if (title) foundTitles.push(title);
    }

    const uniqueTitles = [];
    const seenLower = new Set();
    for (const t of foundTitles) {
      const lower = t.toLowerCase();
      if (!seenLower.has(lower) && uniqueTitles.length < 3) {
        seenLower.add(lower);
        uniqueTitles.push(t);
      }
    }

    const resolvedList = await Promise.all(uniqueTitles.map((t) => lookupAnimeOnAniList(t)));
    const animes = [];
    const titleToIndex = new Map();

    resolvedList.forEach((animeObj, i) => {
      if (animeObj) {
        const idx = animes.length;
        animes.push(animeObj);
        titleToIndex.set(uniqueTitles[i].toLowerCase(), idx);
      }
    });

    const formattedReply = rawReply
      .replace(tagRegex, (_full, rawTitle) => {
        const idx = titleToIndex.get(String(rawTitle || '').trim().toLowerCase());
        if (idx !== undefined) {
          return `\n[[ANIME_CARD:${idx}]]\n`;
        }
        return `**${String(rawTitle || '').trim()}**`;
      })
      .replace(/\n{3,}/g, '\n\n')
      .trim();

    res.status(200).json({
      success: true,
      reply: formattedReply,
      animes,
      data: animes,
      quota: postQuota,
      tokensUsedThisTurn: usedTokens,
    });
  } catch (error) {
    console.error('[AI Chat Error]', error?.status || '', error?.message || error);
    res.status(500).json({
      success: false,
      error: `Şu an yanıt veremedim (${error?.status || 'Hata'}). Lütfen tekrar dene.`,
    });
  }
}

router.post('/chat', protect, handleAiChat);
router.post('/recommend', protect, handleAiChat);

module.exports = router;
