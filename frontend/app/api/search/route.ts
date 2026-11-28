import { NextRequest, NextResponse } from 'next/server';

const ANILIST_SEARCH_QUERY = `
  query ($search: String) {
    Page(page: 1, perPage: 24) {
      media(
        search: $search
        type: ANIME
        format_in: [TV, MOVIE, ONA]
        status_not: NOT_YET_RELEASED
        sort: [SEARCH_MATCH, POPULARITY_DESC]
      ) {
        id
        title { romaji english native }
        coverImage { large extraLarge }
        bannerImage
        averageScore
        episodes
        format
        status
        genres
      }
    }
  }
`;

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const q = (searchParams.get('q') || '').trim();

  if (!q || q.length < 2) {
    return NextResponse.json({ success: true, data: [] });
  }

  try {
    const res = await fetch('https://graphql.anilist.co', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        query: ANILIST_SEARCH_QUERY,
        variables: { search: q },
      }),
    });

    if (!res.ok) {
      throw new Error(`AniList HTTP ${res.status}`);
    }

    const json = await res.json();
    const media = json?.data?.Page?.media ?? [];

    const data = media.map((m: any) => ({
      id: m.id,
      title: m.title?.english || m.title?.romaji || m.title?.native || 'Bilinmeyen',
      titleRomaji: m.title?.romaji || '',
      cover: m.coverImage?.extraLarge || m.coverImage?.large || '',
      banner: m.bannerImage || null,
      score: m.averageScore ? (m.averageScore / 10).toFixed(1) : '—',
      episodes: m.episodes || null,
      format: m.format || 'TV',
      status: m.status || 'UNKNOWN',
      genres: Array.isArray(m.genres) ? m.genres.slice(0, 3) : [],
    }));

    return NextResponse.json(
      { success: true, data },
      {
        headers: {
          'Cache-Control': 'public, max-age=300, s-maxage=600',
        },
      }
    );
  } catch (err: any) {
    console.error('[/api/search] AniList error:', err?.message || err);
    return NextResponse.json(
      { success: false, error: 'Arama şu anda yapılamadı.' },
      { status: 500 }
    );
  }
}
