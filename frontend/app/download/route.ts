import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const url = new URL('/api/download-apk', request.url);
  const response = NextResponse.redirect(url, { status: 307 });
  response.headers.set('Cache-Control', 'no-store, max-age=0');
  return response;
}
