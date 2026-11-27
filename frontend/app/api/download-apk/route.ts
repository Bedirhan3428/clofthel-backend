import { NextResponse } from 'next/server';

const GITHUB_RELEASE_APK_URL =
  process.env.APK_DOWNLOAD_URL ||
  'https://github.com/Bedirhan3428/clofthel-backend/releases/download/latest-build/app-release.apk';

export const dynamic = 'force-dynamic';

export async function GET() {
  const response = NextResponse.redirect(GITHUB_RELEASE_APK_URL, { status: 307 });
  response.headers.set('Cache-Control', 'no-store, max-age=0');
  return response;
}
