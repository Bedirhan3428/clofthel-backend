'use client';

import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { FaAndroid, FaStar, FaPlay, FaDownload, FaArrowLeft } from 'react-icons/fa';

interface AniListAnime {
  id: number;
  title: { romaji: string; english: string | null; native: string | null };
  coverImage: { extraLarge: string; large: string };
  bannerImage: string | null;
  averageScore: number | null;
  episodes: number | null;
  format: string;
  status: string;
  genres: string[];
  description: string | null;
  startDate: { year: number | null };
  studios: { nodes: { name: string }[] };
}

const QUERY = `
  query ($id: Int) {
    Media(id: $id, type: ANIME) {
      id
      title { romaji english native }
      coverImage { extraLarge large }
      bannerImage
      averageScore
      episodes
      format
      status
      genres
      description(asHtml: false)
      startDate { year }
      studios(isMain: true) { nodes { name } }
    }
  }
`;

const FORMAT_LABEL: Record<string, string> = {
  TV: 'Dizi',
  MOVIE: 'Film',
  OVA: 'OVA',
  ONA: 'ONA',
  SPECIAL: 'Özel',
};

const STATUS_LABEL: Record<string, string> = {
  FINISHED: 'Tamamlandı',
  RELEASING: 'Devam Ediyor',
  NOT_YET_RELEASED: 'Yakında',
  CANCELLED: 'İptal',
};

function openAnimeInAppOrDownload(animeId: number | string) {
  const downloadUrl = `${window.location.origin}/api/download-apk`;
  const ua = navigator.userAgent || '';
  const isAndroid = /Android/i.test(ua);
  const isChrome = /Chrome/i.test(ua) && !/Edge|OPR|SamsungBrowser|Firefox/i.test(ua);

  if (isAndroid && isChrome) {
    // Native Android Chrome Intent: opens Clofthel directly on this anime, or falls back to APK download if not installed
    const intentUrl = `intent://anime/${animeId}#Intent;scheme=clofthel;package=com.bedirhan.clofthel;S.browser_fallback_url=${encodeURIComponent(downloadUrl)};end`;
    window.location.href = intentUrl;
    return;
  }

  if (isAndroid) {
    // Other Android browsers: attempt custom scheme and fall back to APK download if app didn't open
    let appOpened = false;
    const onVisibility = () => {
      if (document.hidden) {
        appOpened = true;
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.location.href = `clofthel://anime/${animeId}`;
    setTimeout(() => {
      document.removeEventListener('visibilitychange', onVisibility);
      if (!appOpened && !document.hidden) {
        window.location.href = downloadUrl;
      }
    }, 1500);
    return;
  }

  // Desktop / non-Android: start APK download directly
  window.location.href = downloadUrl;
}

export default function AniListDetailPage() {
  const { id } = useParams();
  const [anime, setAnime] = useState<AniListAnime | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!id) return;
    async function load() {
      try {
        const res = await fetch('https://graphql.anilist.co', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({ query: QUERY, variables: { id: Number(id) } }),
        });

        if (!res.ok) throw new Error('AniList bağlantısı başarısız.');
        const json = await res.json();
        if (json?.data?.Media) {
          setAnime(json.data.Media);
        } else {
          setError('Anime bulunamadı.');
        }
      } catch {
        setError('Anime bilgileri alınamadı.');
      } finally {
        setLoading(false);
      }
    }
    load();
  }, [id]);

  if (loading) {
    return (
      <div className="min-h-screen bg-[#0a0a0c] flex items-center justify-center">
        <div className="w-9 h-9 border-2 border-white/15 border-t-[#f43f5e] rounded-full animate-spin" />
      </div>
    );
  }

  if (error || !anime) {
    return (
      <div className="min-h-screen bg-[#0a0a0c] text-[#f5f5f7] flex flex-col items-center justify-center gap-4 p-6">
        <p className="text-sm text-[#a1a1aa]">{error || 'Anime bulunamadı.'}</p>
        <Link
          href="/"
          className="px-5 py-2.5 rounded-full bg-[#121216] border border-white/10 text-sm font-semibold hover:bg-[#17171c] transition-colors"
        >
          Ana Sayfaya Dön
        </Link>
      </div>
    );
  }

  const title = anime.title.english || anime.title.romaji || anime.title.native || 'Bilinmeyen';
  const score = anime.averageScore ? (anime.averageScore / 10).toFixed(1) : null;
  const studio = anime.studios?.nodes?.[0]?.name;
  const description = anime.description?.replace(/<[^>]*>/g, '').trim() || '';

  return (
    <div className="min-h-screen bg-[#0a0a0c] text-[#f5f5f7] selection:bg-[#f43f5e] selection:text-white flex flex-col">
      {/* ── HEADER ──────────────────────────────────────── */}
      <header className="sticky top-0 z-50 w-full bg-[#0a0a0c]/85 backdrop-blur-xl border-b border-white/[0.06]">
        <div className="max-w-6xl mx-auto px-5 h-16 flex items-center justify-between">
          <Link href="/" className="flex items-center">
            <img
              src="/clofthel-wordmark-brush.png"
              alt="Clofthel"
              className="h-8 w-auto object-contain"
            />
          </Link>
          <a
            href="/api/download-apk"
            className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-[#f5f5f7] hover:bg-white text-[#0a0a0c] text-xs sm:text-sm font-semibold transition-colors"
          >
            <FaDownload className="w-3 h-3" />
            APK İndir
          </a>
        </div>
      </header>

      {/* ── HERO BANNER ─────────────────────────────────── */}
      {anime.bannerImage && (
        <div className="relative w-full h-56 sm:h-72 md:h-80 overflow-hidden bg-[#121216]">
          <img
            src={anime.bannerImage}
            alt={title}
            className="w-full h-full object-cover opacity-55"
          />
          <div className="absolute inset-0 bg-gradient-to-b from-[#0a0a0c]/20 via-[#0a0a0c]/55 to-[#0a0a0c]" />
        </div>
      )}

      {/* ── MAIN CONTENT ────────────────────────────────── */}
      <main
        className={`relative z-10 max-w-5xl w-full mx-auto px-5 pb-20 flex-1 ${
          anime.bannerImage ? '-mt-24 sm:-mt-28' : 'pt-10'
        }`}
      >
        <Link
          href="/"
          className="inline-flex items-center gap-2 text-xs font-medium text-[#a1a1aa] hover:text-white mb-6 transition-colors"
        >
          <FaArrowLeft className="w-3 h-3" />
          Kataloğa Dön
        </Link>

        <div className="bg-[#121216] border border-white/[0.08] rounded-2xl p-6 sm:p-8 flex flex-col md:flex-row gap-7 sm:gap-9">
          {/* Poster */}
          <div className="w-44 sm:w-56 shrink-0 mx-auto md:mx-0">
            <div className="aspect-[2/3] rounded-xl overflow-hidden bg-[#17171c] border border-white/10">
              <img
                src={anime.coverImage.extraLarge || anime.coverImage.large}
                alt={title}
                className="w-full h-full object-cover"
              />
            </div>
          </div>

          {/* Info & CTA */}
          <div className="flex-1 flex flex-col justify-between gap-5 text-center md:text-left">
            <div className="flex flex-col gap-3.5">
              <div className="flex flex-wrap items-center justify-center md:justify-start gap-2 text-xs font-semibold">
                <span className="px-2.5 py-1 rounded-md bg-[#f43f5e]/15 border border-[#f43f5e]/30 text-[#fb7185]">
                  {FORMAT_LABEL[anime.format] || anime.format}
                </span>
                {score && (
                  <span className="px-2.5 py-1 rounded-md bg-white/[0.05] border border-white/[0.08] text-[#f5f5f7] inline-flex items-center gap-1">
                    <FaStar className="w-3 h-3 text-[#f43f5e]" />
                    {score}
                  </span>
                )}
                {anime.episodes && (
                  <span className="px-2.5 py-1 rounded-md bg-white/[0.05] border border-white/[0.08] text-[#a1a1aa]">
                    {anime.episodes} Bölüm
                  </span>
                )}
                <span className="px-2.5 py-1 rounded-md bg-white/[0.05] border border-white/[0.08] text-[#a1a1aa]">
                  {STATUS_LABEL[anime.status] || anime.status}
                </span>
              </div>

              <h1 className="text-2xl sm:text-4xl font-extrabold tracking-tight leading-tight text-[#f5f5f7]">
                {title}
              </h1>

              {anime.title.romaji && anime.title.romaji !== title && (
                <p className="text-xs sm:text-sm text-[#63636e] -mt-1.5">{anime.title.romaji}</p>
              )}

              {anime.genres?.length > 0 && (
                <div className="flex flex-wrap justify-center md:justify-start gap-1.5">
                  {anime.genres.slice(0, 5).map((g) => (
                    <span
                      key={g}
                      className="text-[11px] font-medium px-2.5 py-1 rounded-full bg-[#17171c] border border-white/[0.06] text-[#a1a1aa]"
                    >
                      {g}
                    </span>
                  ))}
                </div>
              )}

              {description && (
                <p className="text-sm text-[#a1a1aa] leading-relaxed line-clamp-5">{description}</p>
              )}

              {(studio || anime.startDate?.year) && (
                <p className="text-xs text-[#63636e]">
                  {studio}
                  {studio && anime.startDate?.year ? ' · ' : ''}
                  {anime.startDate?.year}
                </p>
              )}
            </div>

            {/* Action Buttons */}
            <div className="flex flex-col sm:flex-row items-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => openAnimeInAppOrDownload(anime.id)}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2.5 px-7 py-3.5 rounded-full bg-[#f5f5f7] hover:bg-white text-[#0a0a0c] font-bold text-sm transition-transform active:scale-[0.98] cursor-pointer"
              >
                <FaPlay className="w-3.5 h-3.5" />
                Şimdi İzle
              </button>

              <a
                href="/api/download-apk"
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-full bg-[#17171c] hover:bg-[#202026] border border-white/[0.08] text-[#f5f5f7] font-semibold text-sm transition-colors"
              >
                <FaAndroid className="w-4 h-4 text-[#a1a1aa]" />
                Android APK İndir
              </a>
            </div>
          </div>
        </div>
      </main>

      {/* ── FOOTER ────────────────────────────────────────── */}
      <footer className="border-t border-white/[0.06] bg-[#0a0a0c] py-8 px-5">
        <div className="max-w-6xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-[#63636e]">
          <div className="flex items-center gap-2.5">
            <img
              src="/clofthel-wordmark-brush.png"
              alt="Clofthel"
              className="h-6 w-auto object-contain opacity-85"
            />
            <span>© 2026</span>
          </div>
          <div className="flex items-center gap-5">
            <Link href="/terms-of-service" className="hover:text-[#a1a1aa] transition-colors">
              Hizmet Şartları
            </Link>
            <Link href="/privacy-policy" className="hover:text-[#a1a1aa] transition-colors">
              Gizlilik Politikası
            </Link>
            <Link href="/security-policy" className="hover:text-[#a1a1aa] transition-colors">
              Güvenlik Politikası
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
