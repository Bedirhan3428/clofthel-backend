const express = require('express');
const mongoose = require('mongoose');
const User = require('../models/User');
const Anime = require('../models/Anime');
const { protect } = require('../middleware/authMiddleware');
const { sendEmailUpdateCode } = require('../utils/mailer');

const router = express.Router();

const isObjectId = (val) =>
  typeof val === 'string' && /^[a-fA-F0-9]{24}$/.test(val.trim()) && mongoose.Types.ObjectId.isValid(val.trim());

/**
 * Resolves a MongoDB Anime ObjectId from either a valid ObjectId or an AniList numeric ID.
 * Creates a lightweight Anime document when needed so Favorites / Lists / History work seamlessly for AniList items.
 */
async function resolveOrCreateAnimeObjectId(animeId, meta = {}, createIfMissing = true) {
  if (isObjectId(String(animeId || ''))) {
    return new mongoose.Types.ObjectId(String(animeId).trim());
  }

  const numericAnilistId = Number(meta?.anilistId || meta?.anilist_id || animeId);
  if (!numericAnilistId || Number.isNaN(numericAnilistId) || numericAnilistId <= 0) {
    return null;
  }

  let doc = await Anime.findOne({ anilist_id: numericAnilistId }).select('_id');
  if (doc) return doc._id;

  if (!createIfMissing) return null;

  const title = meta?.animeTitle || meta?.title_english || meta?.title || meta?.orijinal_ad || `Anime ${numericAnilistId}`;
  try {
    doc = await Anime.create({
      tranimeizle_slug: `anilist-${numericAnilistId}`,
      anilist_id: numericAnilistId,
      orijinal_ad: meta?.orijinal_ad || title,
      title_english: meta?.title_english || title,
      title_romaji: meta?.title_romaji || title,
      cover_image: meta?.coverImage || meta?.cover_image || null,
      banner_image: meta?.bannerImage || meta?.banner_image || null,
      format: meta?.format || 'TV',
      genres: Array.isArray(meta?.genres) ? meta.genres : [],
      average_score: meta?.averageScore || meta?.average_score || null,
      season_year: meta?.seasonYear || meta?.season_year || null,
    });
    return doc._id;
  } catch (err) {
    // Handle race condition if another request inserted the same anilist_id concurrently
    const retry = await Anime.findOne({ anilist_id: numericAnilistId }).select('_id');
    return retry ? retry._id : null;
  }
}

/**
 * GET /api/profile
 * Kullanıcının favori, geçmiş, liste ve oynatıcı tercih verilerini getirir
 */
router.get('/', protect, async (req, res) => {
  try {
    const user = await User.findById(req.user._id)
      .populate('favorites', 'tranimeizle_slug orijinal_ad title_english title_romaji cover_image banner_image description genres average_score season_year anilist_id format')
      .populate('watchHistory.anime', 'tranimeizle_slug orijinal_ad title_english title_romaji cover_image banner_image description genres average_score season_year anilist_id format')
      .populate('customLists.animes', 'tranimeizle_slug orijinal_ad title_english title_romaji cover_image banner_image description genres average_score season_year anilist_id format');

    res.status(200).json({
      success: true,
      favorites: user.favorites,
      watchHistory: user.watchHistory,
      customLists: user.customLists,
      avatar: user.avatar,
      notifyOnFavorites: user.notifyOnFavorites !== false,
      playerPreferences: user.playerPreferences || null
    });
  } catch (error) {
    console.error('[Profile GET Error]', error);
    res.status(500).json({ success: false, error: 'Veriler alınamadı.' });
  }
});

/**
 * POST /api/profile/favorite
 * Favorilere ekle/çıkar (Toggle) — Hem Mongo ObjectId hem AniList ID destekler
 */
router.post('/favorite', protect, async (req, res) => {
  try {
    const { animeId, anilistId, animeMeta } = req.body;
    const meta = animeMeta || req.body || {};

    if (!animeId && !anilistId) {
      return res.status(400).json({ success: false, error: 'Anime ID gerekli.' });
    }

    const resolvedId = await resolveOrCreateAnimeObjectId(animeId, { ...meta, anilistId: anilistId || meta.anilistId }, true);
    if (!resolvedId) {
      return res.status(400).json({ success: false, error: 'Geçersiz Anime ID.' });
    }

    const user = await User.findById(req.user._id);
    const index = user.favorites.findIndex((id) => id.toString() === resolvedId.toString());

    let isFavorite = false;
    if (index > -1) {
      user.favorites.splice(index, 1);
    } else {
      user.favorites.push(resolvedId);
      isFavorite = true;
    }

    await user.save();

    res.status(200).json({
      success: true,
      isFavorite,
      animeObjectId: resolvedId,
      favorites: user.favorites
    });
  } catch (error) {
    console.error('[Profile Favorite Error]', error);
    res.status(500).json({ success: false, error: 'İşlem başarısız.' });
  }
});

/**
 * POST /api/profile/history
 * İzleme geçmişine ekle/güncelle — Tam meta veri + AniList & Mongo ObjectId uyumlu
 */
router.post('/history', protect, async (req, res) => {
  try {
    const {
      animeId,
      anilistId,
      animeTitle,
      coverImage,
      bannerImage,
      episode,
      episodeTitle,
      episodeUrl,
      streamUrl,
      fansub,
      currentTime,
      duration,
    } = req.body;

    const numericAnilistId = Number(anilistId || (!isObjectId(String(animeId || '')) ? animeId : 0)) || null;

    if (!animeId && !numericAnilistId) {
      return res.status(400).json({ success: false, error: 'Anime ID veya AniList ID gerekli.' });
    }

    const epNum = Number(episode) || 1;
    const resolvedAnimeId = await resolveOrCreateAnimeObjectId(
      animeId,
      { anilistId: numericAnilistId, animeTitle, coverImage, bannerImage },
      false
    );

    const user = await User.findById(req.user._id);

    // Aynı animeyi anilistId veya anime ObjectId ile eşleştir
    const existingIndex = user.watchHistory.findIndex((h) => {
      if (numericAnilistId && h.anilistId && Number(h.anilistId) === numericAnilistId) return true;
      if (resolvedAnimeId && h.anime && h.anime.toString() === resolvedAnimeId.toString()) return true;
      return false;
    });

    if (existingIndex > -1) {
      const existing = user.watchHistory[existingIndex];
      if (resolvedAnimeId && !existing.anime) existing.anime = resolvedAnimeId;
      if (numericAnilistId) existing.anilistId = numericAnilistId;
      if (animeTitle) existing.animeTitle = animeTitle;
      if (coverImage) existing.coverImage = coverImage;
      if (bannerImage) existing.bannerImage = bannerImage;
      existing.episode = epNum;
      if (episodeTitle) existing.episodeTitle = episodeTitle;
      if (episodeUrl) existing.episodeUrl = episodeUrl;
      if (streamUrl) existing.streamUrl = streamUrl;
      if (fansub) existing.fansub = fansub;
      if (typeof currentTime === 'number' && !Number.isNaN(currentTime)) {
        existing.currentTime = Math.max(0, Math.floor(currentTime));
      }
      if (typeof duration === 'number' && duration > 0 && !Number.isNaN(duration)) {
        existing.duration = Math.floor(duration);
      }
      existing.watchedAt = new Date();

      // En üste taşı
      const [item] = user.watchHistory.splice(existingIndex, 1);
      user.watchHistory.unshift(item);
    } else {
      user.watchHistory.unshift({
        anime: resolvedAnimeId || null,
        anilistId: numericAnilistId || null,
        animeTitle: animeTitle || null,
        coverImage: coverImage || null,
        bannerImage: bannerImage || null,
        episode: epNum,
        episodeTitle: episodeTitle || `${epNum}. Bölüm`,
        episodeUrl: episodeUrl || null,
        streamUrl: streamUrl || null,
        fansub: fansub || null,
        currentTime: typeof currentTime === 'number' && !Number.isNaN(currentTime) ? Math.max(0, Math.floor(currentTime)) : 0,
        duration: typeof duration === 'number' && duration > 0 && !Number.isNaN(duration) ? Math.floor(duration) : 0,
        watchedAt: new Date()
      });
    }

    // Maksimum 50 kayıt tut
    if (user.watchHistory.length > 50) {
      user.watchHistory = user.watchHistory.slice(0, 50);
    }

    await user.save();

    res.status(200).json({ success: true, watchHistory: user.watchHistory });
  } catch (error) {
    console.error('[Profile History Save Error]', error);
    res.status(500).json({ success: false, error: 'Geçmiş güncellenemedi.' });
  }
});

/**
 * DELETE /api/profile/history/:key
 * İzleme geçmişinden tek bir animeyi kaldırır (anilistId, animeId veya entry _id ile)
 */
router.delete('/history/:key', protect, async (req, res) => {
  try {
    const key = String(req.params.key || '').trim();
    if (!key) {
      return res.status(400).json({ success: false, error: 'Geçersiz kayıt anahtarı.' });
    }

    const user = await User.findById(req.user._id);
    const numKey = Number(key);
    user.watchHistory = (user.watchHistory || []).filter((h) => {
      if (h._id && h._id.toString() === key) return false;
      if (h.anime && h.anime.toString() === key) return false;
      if (!Number.isNaN(numKey) && numKey > 0 && h.anilistId && Number(h.anilistId) === numKey) return false;
      return true;
    });

    await user.save();
    res.status(200).json({ success: true, watchHistory: user.watchHistory });
  } catch (error) {
    console.error('[Profile History Delete Error]', error);
    res.status(500).json({ success: false, error: 'Geçmiş kaydı silinemedi.' });
  }
});

/**
 * GET /api/profile/preferences
 * Kullanıcının sunucuda kayıtlı oynatıcı tercihlerini getirir
 */
router.get('/preferences', protect, async (req, res) => {
  try {
    const user = await User.findById(req.user._id).select('playerPreferences');
    res.status(200).json({
      success: true,
      preferences: user?.playerPreferences || null
    });
  } catch (error) {
    console.error('[Profile Preferences GET Error]', error);
    res.status(500).json({ success: false, error: 'Tercihler alınamadı.' });
  }
});

/**
 * PUT /api/profile/preferences
 * Kullanıcının oynatıcı tercihlerini sunucuya kaydeder
 */
router.put('/preferences', protect, async (req, res) => {
  try {
    const incoming = req.body?.preferences || req.body;
    if (!incoming || typeof incoming !== 'object' || Array.isArray(incoming)) {
      return res.status(400).json({ success: false, error: 'Geçersiz tercih verisi.' });
    }

    const allowedKeys = [
      'doubleTapEnabled',
      'swipeSeekEnabled',
      'skipInterval',
      'buttonSize',
      'defaultSpeed',
      'clarityMode',
      'autoSkipIntro',
      'autoNextEpisode',
      'defaultAspectMode',
      'fansubPriority',
    ];

    const sanitized = {};
    for (const k of allowedKeys) {
      if (incoming[k] !== undefined) {
        sanitized[k] = incoming[k];
      }
    }

    const user = await User.findById(req.user._id);
    user.playerPreferences = {
      ...(user.playerPreferences && typeof user.playerPreferences === 'object' ? user.playerPreferences : {}),
      ...sanitized,
      updatedAt: Date.now(),
    };
    user.markModified('playerPreferences');
    await user.save();

    res.status(200).json({
      success: true,
      preferences: user.playerPreferences
    });
  } catch (error) {
    console.error('[Profile Preferences PUT Error]', error);
    res.status(500).json({ success: false, error: 'Tercihler kaydedilemedi.' });
  }
});

// ── CUSTOM LISTS (ÖZEL LİSTELER) ──────────────────────────

/**
 * POST /api/profile/lists
 * Yeni özel liste oluşturur
 */
router.post('/lists', protect, async (req, res) => {
  try {
    const { name } = req.body;
    if (!name || name.trim() === '') {
      return res.status(400).json({ success: false, error: 'Liste adı boş olamaz.' });
    }

    const user = await User.findById(req.user._id);
    user.customLists.push({ name: name.trim(), animes: [] });
    await user.save();

    res.status(200).json({ success: true, customLists: user.customLists });
  } catch (error) {
    res.status(500).json({ success: false, error: 'Liste oluşturulamadı.' });
  }
});

/**
 * DELETE /api/profile/lists/:listId
 * Özel listeyi siler
 */
router.delete('/lists/:listId', protect, async (req, res) => {
  try {
    const user = await User.findById(req.user._id);
    user.customLists = user.customLists.filter(list => list._id.toString() !== req.params.listId);
    await user.save();

    res.status(200).json({ success: true, customLists: user.customLists });
  } catch (error) {
    res.status(500).json({ success: false, error: 'Liste silinemedi.' });
  }
});

/**
 * POST /api/profile/lists/anime
 * Bir listeye anime ekler veya çıkarır — Hem Mongo ObjectId hem AniList ID destekler
 */
router.post('/lists/anime', protect, async (req, res) => {
  try {
    const { listId, animeId, anilistId, animeMeta } = req.body;
    const meta = animeMeta || req.body || {};
    if (!listId || (!animeId && !anilistId)) {
      return res.status(400).json({ success: false, error: 'Eksik bilgi gönderildi.' });
    }

    const resolvedId = await resolveOrCreateAnimeObjectId(animeId, { ...meta, anilistId: anilistId || meta.anilistId }, true);
    if (!resolvedId) {
      return res.status(400).json({ success: false, error: 'Geçersiz Anime ID.' });
    }

    const user = await User.findById(req.user._id);
    const listIndex = user.customLists.findIndex(l => l._id.toString() === listId);
    
    if (listIndex === -1) {
      return res.status(404).json({ success: false, error: 'Liste bulunamadı.' });
    }

    const animeIndex = user.customLists[listIndex].animes.findIndex(a => a.toString() === resolvedId.toString());
    
    if (animeIndex > -1) {
      // Zaten var, listeden çıkar
      user.customLists[listIndex].animes.splice(animeIndex, 1);
    } else {
      // Listeye ekle
      user.customLists[listIndex].animes.push(resolvedId);
    }

    await user.save();

    const populatedUser = await User.findById(req.user._id).populate('customLists.animes', 'tranimeizle_slug orijinal_ad title_english title_romaji cover_image banner_image description genres average_score season_year anilist_id format');

    res.status(200).json({ success: true, customLists: populatedUser.customLists });
  } catch (error) {
    console.error('[Profile List Anime Error]', error);
    res.status(500).json({ success: false, error: 'Anime listeye eklenemedi.' });
  }
});

/**
 * PUT /api/profile/avatar
 * Kullanıcının profil fotoğrafını günceller
 */
router.put('/avatar', protect, async (req, res) => {
  try {
    const { avatarUrl } = req.body;
    
    const user = await User.findById(req.user._id);
    user.avatar = avatarUrl || null;
    await user.save();

    res.status(200).json({ success: true, avatar: user.avatar });
  } catch (error) {
    res.status(500).json({ success: false, error: 'Avatar güncellenemedi.' });
  }
});

/**
 * PUT /api/profile/update-name
 * Kullanıcının adını günceller
 */
router.put('/update-name', protect, async (req, res) => {
  try {
    const { name } = req.body;
    if (!name || name.trim() === '') {
      return res.status(400).json({ success: false, error: 'İsim alanı boş olamaz.' });
    }

    const user = await User.findById(req.user._id);
    user.name = name.trim();
    await user.save();

    res.status(200).json({
      success: true,
      message: 'İsim başarıyla güncellendi.',
      user: {
        _id: user._id,
        name: user.name,
        email: user.email,
        avatar: user.avatar,
        role: user.role
      }
    });
  } catch (error) {
    console.error('[Update Name Error]', error);
    res.status(500).json({ success: false, error: 'İsim güncellenemedi.' });
  }
});

/**
 * PUT /api/profile/update-email
 * Kullanıcının e-postasını günceller ve yeni e-postaya doğrulama kodu gönderir
 */
router.put('/update-email', protect, async (req, res) => {
  try {
    const { email } = req.body;
    if (!email) {
      return res.status(400).json({ success: false, error: 'E-posta adresi gereklidir.' });
    }

    const newEmail = email.toLowerCase().trim();

    // Mevcut email ile aynı mı?
    if (newEmail === req.user.email.toLowerCase()) {
      return res.status(400).json({ success: false, error: 'Yeni e-posta adresi eskisinden farklı olmalıdır.' });
    }

    // Başka bir kullanıcı kullanıyor mu?
    const existingUser = await User.findOne({ email: newEmail });
    if (existingUser) {
      return res.status(400).json({ success: false, error: 'Bu e-posta adresi zaten başka bir hesap tarafından kullanılıyor.' });
    }

    // 6 haneli kod oluştur
    const code = Math.floor(100000 + Math.random() * 900000).toString();
    const expires = new Date(Date.now() + 15 * 60 * 1000); // 15 dakika

    const user = await User.findById(req.user._id);
    user.email = newEmail;
    user.isVerified = false;
    user.verificationCode = code;
    user.verificationCodeExpires = expires;
    await user.save();

    console.log('\n=============================================');
    console.log(`[EMAIL UPDATE VERIFICATION CODE] Email: ${newEmail} -> CODE: ${code}`);
    console.log('=============================================\n');

    // Mail gönder
    await sendEmailUpdateCode(newEmail, code);

    res.status(200).json({
      success: true,
      message: 'Doğrulama kodu yeni e-postanıza gönderildi.',
      requiresVerification: true,
      email: newEmail
    });
  } catch (error) {
    console.error('[Update Email Error]', error);
    res.status(500).json({ success: false, error: 'E-posta güncellenemedi.' });
  }
});

/**
 * PUT /api/profile/settings/notifications/favorites
 * Favoriler için bildirimleri açar/kapatır
 */
router.put('/settings/notifications/favorites', protect, async (req, res) => {
  try {
    const { enabled } = req.body;
    const user = await User.findById(req.user._id);
    user.notifyOnFavorites = Boolean(enabled);
    await user.save();
    res.status(200).json({ success: true, notifyOnFavorites: user.notifyOnFavorites });
  } catch (error) {
    res.status(500).json({ success: false, error: 'Ayar güncellenemedi.' });
  }
});

/**
 * PUT /api/profile/lists/:listId/notifications
 * Özel liste için bildirimleri açar/kapatır
 */
router.put('/lists/:listId/notifications', protect, async (req, res) => {
  try {
    const { enabled } = req.body;
    const user = await User.findById(req.user._id);
    const listIndex = user.customLists.findIndex(l => l._id.toString() === req.params.listId);
    
    if (listIndex === -1) {
      return res.status(404).json({ success: false, error: 'Liste bulunamadı.' });
    }

    user.customLists[listIndex].notificationsEnabled = Boolean(enabled);
    await user.save();
    
    res.status(200).json({ success: true, customLists: user.customLists });
  } catch (error) {
    res.status(500).json({ success: false, error: 'Ayar güncellenemedi.' });
  }
});

/**
 * POST /api/profile/push-token
 * Kullanıcının Expo Push Token'ını kaydeder
 */
router.post('/push-token', protect, async (req, res) => {
  try {
    const { token } = req.body;
    if (!token) {
      return res.status(400).json({ success: false, error: 'Token gereklidir.' });
    }

    const user = await User.findById(req.user._id);
    
    // Eğer token dizide yoksa ekle
    if (!user.expoPushTokens) {
      user.expoPushTokens = [];
    }

    if (!user.expoPushTokens.includes(token)) {
      user.expoPushTokens.push(token);
      await user.save();
    }

    res.status(200).json({ success: true, message: 'Push token kaydedildi.' });
  } catch (error) {
    console.error('Push token kaydetme hatası:', error);
    res.status(500).json({ success: false, error: 'Token kaydedilemedi.' });
  }
});

/**
 * POST /api/profile/accept-legal
 * Kullanıcının yasal onay durumunu kabul edildi olarak günceller
 */
router.post('/accept-legal', protect, async (req, res) => {
  try {
    const user = await User.findById(req.user._id);
    user.hasAcceptedLegal = true;
    await user.save();
    res.status(200).json({ success: true, message: 'Yasal onay kaydedildi.' });
  } catch (error) {
    console.error('[Accept Legal Route Error]', error);
    res.status(500).json({ success: false, error: 'Yasal onay kaydedilemedi.' });
  }
});

module.exports = router;
