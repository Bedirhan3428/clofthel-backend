import { NextRequest, NextResponse } from 'next/server';

const GITHUB_RELEASE_SETUP_URL =
  process.env.EXE_SETUP_DOWNLOAD_URL ||
  'https://github.com/Bedirhan3428/clofthel-backend/releases/download/latest-desktop/Clofthel-Setup-1.9.0.exe';

const GITHUB_RELEASE_PORTABLE_URL =
  process.env.EXE_PORTABLE_DOWNLOAD_URL ||
  'https://github.com/Bedirhan3428/clofthel-backend/releases/download/latest-desktop/Clofthel-Portable-1.9.0.exe';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const type = request.nextUrl.searchParams.get('type');
  const target = type === 'portable' ? GITHUB_RELEASE_PORTABLE_URL : GITHUB_RELEASE_SETUP_URL;
  const response = NextResponse.redirect(target, { status: 307 });
  response.headers.set('Cache-Control', 'no-store, max-age=0');
  return response;
}
