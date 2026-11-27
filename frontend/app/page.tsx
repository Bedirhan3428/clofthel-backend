'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  FaAndroid,
  FaStar,
  FaTimes,
  FaSearch,
  FaHeart,
  FaEdit,
  FaCheck,
  FaTrash,
  FaDownload,
  FaArrowRight,
} from 'react-icons/fa';

interface Anime {
  id: number;
  _id?: string;
  title: string;
  titleRomaji: string;
  cover: string;
  score: string;
  episodes: number | null;
  format: string;
  genres: string[];
}

interface Comment {
  _id: string;
  authorName: string;
  content: string;
  createdAt: string;
  likeCount: number;
  isEdited?: boolean;
  editedAt?: string;
  isMine?: boolean;
}

const APP_VERSION = '1.8.0';

const PATCH_NOTES = [
  {
    version: 'v1.8.0',
    date: 'GÃ¼ncel SÃ¼rÃ¼m',
    text: 'Yeni Obsidian Minimal arayÃ¼z, Ä°zlemeye Devam Et ve ayarlar iÃ§in tam sunucu senkronizasyonu, 4 adÄ±mlÄ± yeni kayÄ±t akÄ±ÅŸÄ±, anlÄ±k bildirimler ve uzaktan OTA gÃ¼ncelleme desteÄŸi.',
  },
  {
    version: 'v1.7.0',
    date: 'Ã–nceki SÃ¼rÃ¼m',
    text: 'Resmi anime baÅŸlÄ±k logolarÄ±, yenilenen detay ekranÄ±, tek dokunuÅŸlu sezon seÃ§ici ve sinematik video oynatÄ±cÄ± arayÃ¼zÃ¼.',
  },
  {
    version: 'v1.3.01',
    date: '12 Temmuz 2026',
    text: 'ARM32 ve ARM64 mimarileri tek kararlÄ± APK paketinde birleÅŸtirildi, oynatÄ±cÄ± kararlÄ±lÄ±ÄŸÄ± artÄ±rÄ±ldÄ±.',
  },
  {
    version: 'v1.2.0',
    date: '14 Haziran 2026',
    text: 'AkÄ±llÄ± oynatÄ±cÄ± altyapÄ±sÄ±, fansub Ã¶nceliÄŸi ve AniList senkronizasyonu eklendi.',
  },
];

const FANSUBS = [
  'TRanimeizle',
  'Seisubs / Seicode',
  'BabaPro Fansub',
  'TAÃ‡E',
  'Anisekai',
  'PuzzleSub',
  'Aoi Fansub',
  'Tempest Fansub',
];

function CommentsSection({ targetId }: { targetId: string }) {
  const [comments, setComments] = useState<Comment[]>([]);
  const [authorName, setAuthorName] = useState('');
  const [content, setContent] = useState('');
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [authorKey, setAuthorKey] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editContent, setEditContent] = useState('');

  useEffect(() => {
    let key = localStorage.getItem('clofthel_user_key');
    if (!key) {
      key =
        'key_' +
        Math.random().toString(36).substring(2, 15) +
        Math.random().toString(36).substring(2, 15);
      localStorage.setItem('clofthel_user_key', key);
    }
    setAuthorKey(key);
    fetchComments(key);
  }, [targetId]);

  const fetchComments = async (key: string) => {
    try {
      const apiUrl = process.env.NEXT_PUBLIC_API_URL || 'https://api.clofthel.com.tr';
      const res = await fetch(`${apiUrl}/api/comments/${targetId}?authorKey=${key}`);
      const data = await res.json();
      if (data.success) {
        setComments(data.comments);
      }
    } catch {
      // ignore network error
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!authorName.trim() || !content.trim()) return;
    setSubmitting(true);
    setError('');

    try {
      const apiUrl = process.env.NEXT_PUBLIC_API_URL || 'https://api.clofthel.com.tr';
      const res = await fetch(`${apiUrl}/api/comments`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ targetId, authorName, content, authorKey }),
      });
      const data = await res.json();
      if (data.success) {
        setComments([{ ...data.comment, isMine: true }, ...comments]);
        setAuthorName('');
        setContent('');
      } else {
        setError(data.error || 'Yorum gÃ¶nderilemedi.');
      }
    } catch {
      setError('BaÄŸlantÄ± hatasÄ±.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleLike = async (id: string) => {
    try {
      const apiUrl = process.env.NEXT_PUBLIC_API_URL || 'https://api.clofthel.com.tr';
      const res = await fetch(`${apiUrl}/api/comments/${id}/like`, { method: 'POST' });
      const data = await res.json();
      if (data.success) {
        setComments(comments.map((c) => (c._id === id ? { ...c, likeCount: data.likeCount } : c)));
      }
    } catch {
      // ignore
    }
  };

  const handleEdit = async (id: string) => {
    try {
      const apiUrl = process.env.NEXT_PUBLIC_API_URL || 'https://api.clofthel.com.tr';
      const res = await fetch(`${apiUrl}/api/comments/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content: editContent, authorKey }),
      });
      const data = await res.json();
      if (data.success) {
        setComments(
          comments.map((c) => (c._id === id ? { ...c, content: editContent, isEdited: true } : c))
        );
        setEditingId(null);
      }
    } catch {
      // ignore
    }
  };

  const handleDelete = async (id: string) => {
    if (!window.confirm('Bu yorum silinsin mi?')) return;
    try {
      const apiUrl = process.env.NEXT_PUBLIC_API_URL || 'https://api.clofthel.com.tr';
      const res = await fetch(`${apiUrl}/api/comments/${id}`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ authorKey }),
      });
      const data = await res.json();
      if (data.success) {
        setComments(comments.filter((c) => c._id !== id));
      }
    } catch {
      // ignore
    }
  };

  return (
    <div className="flex flex-col gap-8 w-full max-w-4xl mx-auto">
      <form
        onSubmit={handleSubmit}
        className="bg-[#121216] border border-white/[0.08] p-6 rounded-2xl flex flex-col gap-3.5"
      >
        {error && (
          <div className="text-red-400 text-xs bg-red-500/10 px-3.5 py-2.5 rounded-xl border border-red-500/20 font-medium">
            {error}
          </div>
        )}
        <input
          type="text"
          placeholder="KullanÄ±cÄ± adÄ±n"
          value={authorName}
          onChange={(e) => setAuthorName(e.target.value)}
          className="bg-[#0a0a0c] border border-white/[0.08] rounded-xl px-4 py-3 text-sm text-[#f5f5f7] placeholder:text-[#63636e] outline-none focus:border-white/30 transition-colors"
          required
        />
        <textarea
          placeholder="Yorumun veya eklenmesini istediÄŸin anime..."
          value={content}
          onChange={(e) => setContent(e.target.value)}
          className="bg-[#0a0a0c] border border-white/[0.08] rounded-xl px-4 py-3 text-sm text-[#f5f5f7] placeholder:text-[#63636e] outline-none focus:border-white/30 transition-colors min-h-[104px] resize-y"
          required
        />
        <div className="flex justify-end pt-1">
          <button
            type="submit"
            disabled={submitting}
            className="bg-[#f5f5f7] hover:bg-white text-[#0a0a0c] font-semibold text-sm px-6 py-2.5 rounded-full transition-opacity disabled:opacity-40 cursor-pointer"
          >
            {submitting ? 'GÃ¶nderiliyor...' : 'GÃ¶nder'}
          </button>
        </div>
      </form>

      {loading ? (
        <div className="text-center py-8 text-[#63636e] text-sm">YÃ¼kleniyor...</div>
      ) : comments.length === 0 ? (
        <div className="text-center py-12 bg-[#121216] border border-white/[0.06] rounded-2xl text-[#63636e] text-sm">
          HenÃ¼z yorum yok.
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 max-h-[540px] overflow-y-auto pr-1 custom-scrollbar">
          {comments.map((c) => (
            <div
              key={c._id}
              className="bg-[#121216] border border-white/[0.07] p-4 rounded-2xl flex flex-col justify-between gap-3"
            >
              <div>
                <div className="flex items-center justify-between gap-2 mb-2">
                  <span className="font-semibold text-sm text-[#f5f5f7] truncate">
                    {c.authorName}
                  </span>
                  <span className="text-[11px] text-[#63636e] shrink-0">
                    {new Date(c.createdAt).toLocaleDateString('tr-TR', {
                      day: 'numeric',
                      month: 'short',
                    })}
                    {c.isEdited ? ' Â· dÃ¼z.' : ''}
                  </span>
                </div>

                {editingId === c._id ? (
                  <div className="flex flex-col gap-2">
                    <textarea
                      className="w-full bg-[#0a0a0c] border border-white/15 rounded-lg p-2.5 text-xs text-white outline-none min-h-[72px]"
                      value={editContent}
                      onChange={(e) => setEditContent(e.target.value)}
                    />
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setEditingId(null)}
                        className="text-xs text-[#a1a1aa] hover:text-white px-2 py-1"
                      >
                        Ä°ptal
                      </button>
                      <button
                        type="button"
                        onClick={() => handleEdit(c._id)}
                        className="text-xs bg-[#f5f5f7] text-[#0a0a0c] font-semibold px-3 py-1 rounded-full flex items-center gap-1"
                      >
                        <FaCheck className="w-2.5 h-2.5" /> Kaydet
                      </button>
                    </div>
                  </div>
                ) : (
                  <p className="text-[#a1a1aa] text-sm leading-relaxed whitespace-pre-wrap">
                    {c.content}
                  </p>
                )}
              </div>

              <div className="flex items-center justify-end gap-2 pt-2.5 border-t border-white/[0.06]">
                {!editingId && c.isMine && (
                  <>
                    <button
                      onClick={() => handleDelete(c._id)}
                      className="text-[11px] text-red-400/80 hover:text-red-400 flex items-center gap-1 px-2 py-1 cursor-pointer"
                    >
                      <FaTrash className="w-2.5 h-2.5" /> Sil
                    </button>
                    <button
                      onClick={() => {
                        setEditingId(c._id);
                        setEditContent(c.content);
                      }}
                      className="text-[11px] text-[#a1a1aa] hover:text-white flex items-center gap-1 px-2 py-1 cursor-pointer"
                    >
                      <FaEdit className="w-2.5 h-2.5" /> DÃ¼zenle
                    </button>
                  </>
                )}
                <button
                  onClick={() => handleLike(c._id)}
                  className="text-[11px] text-[#fb7185] hover:text-white bg-[#f43f5e]/10 hover:bg-[#f43f5e]/20 flex items-center gap-1.5 font-semibold px-2.5 py-1 rounded-full transition-colors cursor-pointer"
                >
                  <FaHeart className="w-2.5 h-2.5" /> {c.likeCount || 0}
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export default function Home() {
  const [animes, setAnimes] = useState<Anime[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [isSearching, setIsSearching] = useState(false);

  async function loadPopularAnimes() {
    setLoading(true);
    setError(null);
    setIsSearching(false);
    try {
      const res = await fetch('/api/trending');
      if (!res.ok) throw new Error('BaÄŸlantÄ± hatasÄ±');
      const json = await res.json();
      if (json.success && Array.isArray(json.data)) {
        setAnimes(json.data);
      } else {
        setError('Veriler alÄ±namadÄ±.');
      }
    } catch {
      setError('Trend animeler yÃ¼klenemedi.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadPopularAnimes();
  }, []);

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const query = searchQuery.trim();
    if (!query) {
      loadPopularAnimes();
      return;
    }
    if (query.toLowerCase() === 'localapp') {
      window.location.href = 'http://192.168.1.13:23504';
      return;
    }
    setIsSearching(true);
    setLoading(true);
    setError(null);

    try {
      const res = await fetch(`/api/proxy/animes/search?q=${encodeURIComponent(query)}`);
      if (!res.ok) throw new Error('Arama baÅŸarÄ±sÄ±z');
      const json = await res.json();
      if (json.success && Array.isArray(json.data)) {
        const mappedAnimes: Anime[] = json.data.map((item: any) => ({
          id: item.anilist_id || 0,
          _id: item._id,
          title: item.anime_title || item.orijinal_ad || 'Bilinmeyen',
          titleRomaji: item.anime_title || '',
          cover: item.cover_image || '',
          score: item.average_score ? (item.average_score / 10).toFixed(1) : 'â€”',
          episodes: item.total_episodes || null,
          format: item.format || 'TV',
          genres: item.genres || [],
        }));
        setAnimes(mappedAnimes);
      } else {
        setAnimes([]);
      }
    } catch {
      setError('Arama sÄ±rasÄ±nda bir hata oluÅŸtu.');
    } finally {
      setLoading(false);
    }
  };

  const clearSearch = () => {
    setSearchQuery('');
    loadPopularAnimes();
  };

  return (
    <div className="min-h-screen bg-[#0a0a0c] text-[#f5f5f7] selection:bg-[#f43f5e] selection:text-white">
      {/* â”€â”€ HEADER â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ */}
      <header className="sticky top-0 z-50 w-full bg-[#0a0a0c]/85 backdrop-blur-xl border-b border-white/[0.06]">
        <div className="max-w-6xl mx-auto px-5 h-16 flex items-center justify-between">
          <Link href="/" className="flex items-center gap-2.5">
            <img src="/mainLogo.png" alt="Clofthel" className="h-8 w-8 object-contain" />
            <span className="font-bold text-lg tracking-tight text-[#f5f5f7]">
              Clof<span className="text-[#f43f5e]">thel</span>
            </span>
          </Link>

          <nav className="hidden md:flex items-center gap-7 text-sm text-[#a1a1aa] font-medium">
            <a href="#anime-database" className="hover:text-white transition-colors">
              Katalog
            </a>
            <a href="#changelog" className="hover:text-white transition-colors">
              SÃ¼rÃ¼mler
            </a>
            <a href="#community" className="hover:text-white transition-colors">
              Topluluk
            </a>
          </nav>

          <a
            href="/api/download-apk"
            className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-[#f5f5f7] hover:bg-white text-[#0a0a0c] text-xs sm:text-sm font-semibold transition-colors"
          >
            <FaDownload className="w-3 h-3" />
            APK Ä°ndir
          </a>
        </div>
      </header>

      <main>
        {/* â”€â”€ HERO â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ */}
        <section className="relative px-5 pt-24 pb-20 md:pt-32 md:pb-28 overflow-hidden">
          <div className="pointer-events-none absolute top-0 left-1/2 -translate-x-1/2 w-[620px] h-[340px] bg-[#f43f5e]/[0.11] blur-[130px] rounded-full" />

          <div className="relative z-10 max-w-3xl mx-auto text-center flex flex-col items-center animate-fade-in">
            <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-[#121216] border border-white/[0.08] text-xs font-medium text-[#a1a1aa] mb-7">
              <span className="w-1.5 h-1.5 rounded-full bg-[#f43f5e]" />
              <span>Clofthel v{APP_VERSION} Â· Android</span>
            </div>

            <h1 className="text-4xl sm:text-6xl md:text-7xl font-extrabold tracking-tight leading-[1.06] text-[#f5f5f7]">
              Anime izlemenin
              <br />
              <span className="text-[#f43f5e]">en sade hali.</span>
            </h1>

            <p className="text-[#a1a1aa] text-base sm:text-lg max-w-xl mt-6 leading-relaxed">
              ReklamsÄ±z akÄ±ÅŸ, bulut senkronizasyonu ve akÄ±llÄ± oynatÄ±cÄ± tek bir minimalist Android uygulamasÄ±nda.
            </p>

            <div
              id="download-section"
              className="flex flex-col sm:flex-row items-center justify-center gap-3.5 mt-10 w-full sm:w-auto"
            >
              <a
                href="/api/download-apk"
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2.5 px-7 py-3.5 rounded-full bg-[#f5f5f7] hover:bg-white text-[#0a0a0c] font-bold text-sm sm:text-base transition-transform active:scale-[0.98]"
              >
                <FaAndroid className="w-5 h-5 text-[#0a0a0c]" />
                Android Ä°ndir (v{APP_VERSION})
              </a>

              <a
                href="#anime-database"
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-full bg-[#121216] hover:bg-[#17171c] border border-white/[0.08] text-[#f5f5f7] font-semibold text-sm sm:text-base transition-colors"
              >
                KataloÄŸu KeÅŸfet
                <FaArrowRight className="w-3.5 h-3.5 text-[#a1a1aa]" />
              </a>
            </div>

            <div className="flex flex-wrap items-center justify-center gap-2.5 mt-12">
              {['ReklamsÄ±z', 'Bulut Senkronizasyon', 'Otomatik OTA', 'Ã–zel Listeler'].map(
                (tag) => (
                  <span
                    key={tag}
                    className="px-3.5 py-1.5 rounded-full bg-[#121216] border border-white/[0.06] text-xs font-medium text-[#a1a1aa]"
                  >
                    {tag}
                  </span>
                )
              )}
            </div>
          </div>
        </section>

        {/* â”€â”€ CATALOG â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ */}
        <section
          id="anime-database"
          className="px-5 py-20 border-t border-white/[0.06] bg-[#0a0a0c]"
        >
          <div className="max-w-6xl mx-auto flex flex-col gap-8">
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-5">
              <div>
                <h2 className="text-2xl sm:text-3xl font-bold tracking-tight">
                  {isSearching ? 'Arama SonuÃ§larÄ±' : 'Trend Katalog'}
                </h2>
              </div>

              <form onSubmit={handleSearch} className="w-full md:w-88 relative">
                <FaSearch className="w-3.5 h-3.5 text-[#63636e] absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  placeholder="Anime ara..."
                  value={searchQuery}
                  onChange={(e) => {
                    const val = e.target.value;
                    setSearchQuery(val);
                    if (val.trim().toLowerCase() === 'localapp') {
                      window.location.href = 'http://192.168.1.13:23504';
                    }
                  }}
                  className="w-full bg-[#121216] border border-white/[0.08] text-sm text-[#f5f5f7] placeholder:text-[#63636e] rounded-full pl-10 pr-20 py-3 outline-none focus:border-white/30 transition-colors"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={clearSearch}
                    className="absolute right-16 top-1/2 -translate-y-1/2 text-[#63636e] hover:text-white p-1 cursor-pointer"
                    aria-label="Temizle"
                  >
                    <FaTimes className="w-3.5 h-3.5" />
                  </button>
                )}
                <button
                  type="submit"
                  className="absolute right-1.5 top-1.5 bottom-1.5 px-4 rounded-full bg-[#f5f5f7] hover:bg-white text-[#0a0a0c] text-xs font-semibold cursor-pointer"
                >
                  Ara
                </button>
              </form>
            </div>

            {error && (
              <div className="bg-red-500/10 border border-red-500/20 text-red-400 px-4 py-3 rounded-xl text-sm">
                {error}
              </div>
            )}

            {loading ? (
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4 sm:gap-5">
                {[...Array(10)].map((_, i) => (
                  <div
                    key={i}
                    className="aspect-[2/3] bg-[#121216] animate-pulse rounded-xl border border-white/[0.06]"
                  />
                ))}
              </div>
            ) : animes.length > 0 ? (
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4 sm:gap-5">
                {animes.map((anime, idx) => (
                  <Link
                    key={`${anime.id || anime._id || idx}`}
                    href={isSearching && anime._id ? `/anime/${anime._id}` : `/anime/al/${anime.id}`}
                    className="group flex flex-col gap-2.5"
                  >
                    <div className="aspect-[2/3] rounded-xl overflow-hidden bg-[#121216] relative border border-white/[0.07] group-hover:border-white/25 transition-colors">
                      {anime.cover ? (
                        <img
                          src={anime.cover}
                          alt={anime.title}
                          loading="lazy"
                          className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center text-[#63636e] text-xs">
                          GÃ¶rsel yok
                        </div>
                      )}
                      {anime.score && anime.score !== 'N/A' && anime.score !== 'â€”' && (
                        <div className="absolute top-2 right-2 bg-[#0a0a0c]/80 backdrop-blur-md px-2 py-0.5 rounded-md text-[11px] font-semibold border border-white/10 flex items-center gap-1">
                          <FaStar className="w-2.5 h-2.5 text-[#f43f5e]" />
                          <span>{anime.score}</span>
                        </div>
                      )}
                    </div>
                    <div className="px-0.5">
                      <h3
                        className="font-semibold text-sm text-[#f5f5f7] line-clamp-2 leading-snug group-hover:text-white transition-colors"
                        title={anime.title}
                      >
                        {anime.title}
                      </h3>
                      <div className="flex items-center gap-2 mt-1 text-xs text-[#63636e]">
                        <span>{anime.format || 'TV'}</span>
                        <span>Â·</span>
                        <span>{anime.episodes ? `${anime.episodes} BÃ¶lÃ¼m` : 'Devam ediyor'}</span>
                      </div>
                    </div>
                  </Link>
                ))}
              </div>
            ) : (
              <div className="text-center py-16 bg-[#121216] rounded-2xl border border-white/[0.06] text-[#63636e] text-sm">
                SonuÃ§ bulunamadÄ±.
              </div>
            )}
          </div>
        </section>

        {/* â”€â”€ CHANGELOG â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ */}
        <section
          id="changelog"
          className="px-5 py-20 border-t border-white/[0.06] bg-[#0e0e12]"
        >
          <div className="max-w-4xl mx-auto flex flex-col gap-8">
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight">SÃ¼rÃ¼m NotlarÄ±</h2>
            <div className="flex flex-col divide-y divide-white/[0.06] bg-[#121216] border border-white/[0.07] rounded-2xl overflow-hidden">
              {PATCH_NOTES.map((note, idx) => (
                <div key={idx} className="p-5 sm:p-6 flex flex-col sm:flex-row gap-2 sm:gap-8">
                  <div className="sm:w-36 shrink-0 flex sm:flex-col items-center sm:items-start gap-2 sm:gap-0.5">
                    <span className="font-bold text-sm text-[#f5f5f7] flex items-center gap-2">
                      {idx === 0 && <span className="w-1.5 h-1.5 rounded-full bg-[#f43f5e]" />}
                      {note.version}
                    </span>
                    <span className="text-xs text-[#63636e]">{note.date}</span>
                  </div>
                  <p className="text-sm text-[#a1a1aa] leading-relaxed">{note.text}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* â”€â”€ COMMUNITY â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ */}
        <section id="community" className="px-5 py-20 border-t border-white/[0.06]">
          <div className="max-w-4xl mx-auto flex flex-col gap-8">
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight">Ä°stek & Yorumlar</h2>
            <CommentsSection targetId="homepage" />
          </div>
        </section>

        {/* â”€â”€ FANSUBS â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ */}
        <section className="px-5 py-16 border-t border-white/[0.06] bg-[#0e0e12]">
          <div className="max-w-5xl mx-auto flex flex-col items-center gap-6 text-center">
            <h2 className="text-lg font-semibold text-[#a1a1aa]">EmeÄŸi GeÃ§en Fansub Ekipleri</h2>
            <div className="flex flex-wrap justify-center gap-2.5">
              {FANSUBS.map((name) => (
                <span
                  key={name}
                  className="px-4 py-2 rounded-full bg-[#121216] border border-white/[0.07] text-xs sm:text-sm font-medium text-[#f5f5f7]"
                >
                  {name}
                </span>
              ))}
            </div>
          </div>
        </section>
      </main>

      {/* â”€â”€ FOOTER â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ */}
      <footer className="border-t border-white/[0.06] bg-[#0a0a0c] py-10 px-5">
        <div className="max-w-6xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-[#63636e]">
          <div className="flex items-center gap-2">
            <img src="/mainLogo.png" alt="Clofthel" className="h-5 w-5 object-contain opacity-80" />
            <span>Â© 2026 Clofthel</span>
          </div>
          <div className="flex items-center gap-5">
            <Link href="/terms-of-service" className="hover:text-[#a1a1aa] transition-colors">
              Hizmet ÅartlarÄ±
            </Link>
            <Link href="/privacy-policy" className="hover:text-[#a1a1aa] transition-colors">
              Gizlilik PolitikasÄ±
            </Link>
            <Link href="/security-policy" className="hover:text-[#a1a1aa] transition-colors">
              GÃ¼venlik PolitikasÄ±
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
