const { app, BrowserWindow, session, shell, Menu, ipcMain } = require('electron');
const path = require('path');
const http = require('http');
const fs = require('fs');
const {
  CHROME_UA,
  BASE_URL,
} = require('./scraper');
const mobileResolver = require('./mobileResolver.cjs');

const WEB_DIST_DIR = path.join(__dirname, 'web-dist');
let currentLocalOrigin = '';

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.m3u8': 'application/vnd.apple.mpegurl',
};

let mainWindow = null;
let staticServer = null;

function extractCookieHeader(fetchRes, prevCookie = '') {
  const map = new Map();
  if (prevCookie) {
    for (const part of prevCookie.split(';')) {
      const idx = part.indexOf('=');
      if (idx > 0) map.set(part.slice(0, idx).trim(), part.slice(idx + 1).trim());
    }
  }
  const setCookies =
    typeof fetchRes.headers.getSetCookie === 'function'
      ? fetchRes.headers.getSetCookie()
      : (fetchRes.headers.get('set-cookie') ? [fetchRes.headers.get('set-cookie')] : []);
  for (const sc of setCookies) {
    const first = String(sc || '').split(';')[0];
    const idx = first.indexOf('=');
    if (idx > 0) map.set(first.slice(0, idx).trim(), first.slice(idx + 1).trim());
  }
  return Array.from(map.entries())
    .map(([k, v]) => `${k}=${v}`)
    .join('; ');
}

async function handleHlsProxy(req, res, targetUrl, localOrigin, incomingCookie = '') {
  try {
    let activeCookie = incomingCookie || '';
    const buildHeaders = (cookieStr) => {
      const h = {
        'User-Agent': CHROME_UA,
        'Referer': `${BASE_URL}/`,
        'Origin': BASE_URL,
        'Accept': '*/*',
      };
      if (cookieStr) h['Cookie'] = cookieStr;
      if (req.headers.range) h['Range'] = req.headers.range;
      return h;
    };

    let activeRes = await fetch(targetUrl, {
      method: 'GET',
      headers: buildHeaders(activeCookie),
      redirect: 'follow',
    });
    activeCookie = extractCookieHeader(activeRes, activeCookie);
    let finalUrl = activeRes.url || targetUrl;
    let contentType = activeRes.headers.get('content-type') || 'application/octet-stream';

    // Automatically resolve /api/watch/{id} -> /w/{token} carrying its Set-Cookie (wid=...)!
    if (targetUrl.includes('/api/watch/')) {
      const watchText = (await activeRes.text()).trim();
      if (watchText.startsWith('/w/') || watchText.startsWith('http')) {
        const nextUrl = watchText.startsWith('/w/') ? `${BASE_URL}${watchText}` : watchText;
        activeRes = await fetch(nextUrl, {
          method: 'GET',
          headers: buildHeaders(activeCookie),
          redirect: 'follow',
        });
        activeCookie = extractCookieHeader(activeRes, activeCookie);
        finalUrl = activeRes.url || nextUrl;
        contentType = activeRes.headers.get('content-type') || 'application/vnd.apple.mpegurl';
      } else {
        res.writeHead(activeRes.status, { 'Content-Type': contentType, 'Access-Control-Allow-Origin': '*' });
        res.end(watchText);
        return;
      }
    }

    const buf = Buffer.from(await activeRes.arrayBuffer());
    const headStr = buf.slice(0, 16).toString('utf8').trimStart();
    const isM3u8 = headStr.startsWith('#EXTM3U');

    if (isM3u8) {
      const bodyText = buf.toString('utf8');
      const resolveUrl = (raw) => {
        try {
          return new URL(raw.trim(), finalUrl).toString();
        } catch {
          return raw.trim();
        }
      };
      const ckParam = activeCookie ? `&ck=${encodeURIComponent(activeCookie)}` : '';
      const makeProxyUrl = (abs) => `${localOrigin}/__hls__?url=${encodeURIComponent(abs)}${ckParam}`;

      const rewritten = bodyText
        .split(/\r?\n/)
        .map((line) => {
          const trimmed = line.trim();
          if (!trimmed) return line;
          if (trimmed.startsWith('#')) {
            return line.replace(/URI="([^"]+)"/gi, (_, uri) => `URI="${makeProxyUrl(resolveUrl(uri))}"`);
          }
          return makeProxyUrl(resolveUrl(trimmed));
        })
        .join('\n');

      res.writeHead(activeRes.status, {
        'Content-Type': 'application/vnd.apple.mpegurl; charset=utf-8',
        'Access-Control-Allow-Origin': '*',
        'Cache-Control': 'no-cache',
      });
      res.end(rewritten);
      return;
    }

    const outHeaders = {
      'Content-Type': contentType,
      'Content-Length': buf.length,
      'Access-Control-Allow-Origin': '*',
      'Accept-Ranges': activeRes.headers.get('accept-ranges') || 'bytes',
    };
    const cr = activeRes.headers.get('content-range');
    if (cr) outHeaders['Content-Range'] = cr;
    res.writeHead(activeRes.status, outHeaders);
    res.end(buf);
  } catch (err) {
    res.writeHead(502, { 'Access-Control-Allow-Origin': '*' });
    res.end(`Proxy Error: ${err.message}`);
  }
}

function startStaticServer() {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      try {
        if (req.url && req.url.startsWith('/__hls__')) {
          const u = new URL(req.url, 'http://127.0.0.1');
          const target = u.searchParams.get('url');
          const ck = u.searchParams.get('ck') || '';
          if (!target) {
            res.writeHead(400);
            res.end('Missing url');
            return;
          }
          handleHlsProxy(req, res, target, currentLocalOrigin, ck);
          return;
        }

        const cleanUrl = decodeURIComponent((req.url || '/').split('?')[0]);
        let filePath = path.join(WEB_DIST_DIR, cleanUrl === '/' ? 'index.html' : cleanUrl);

        // Security: prevent directory traversal outside web-dist
        if (!filePath.startsWith(WEB_DIST_DIR)) {
          res.writeHead(403);
          res.end('Forbidden');
          return;
        }

        if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
          filePath = path.join(WEB_DIST_DIR, 'index.html');
        }

        const ext = path.extname(filePath).toLowerCase();
        const contentType = MIME_TYPES[ext] || 'application/octet-stream';

        // Support Range requests (for local intro MP4 playback)
        const stat = fs.statSync(filePath);
        const range = req.headers.range;
        if (range) {
          const parts = range.replace(/bytes=/, '').split('-');
          const start = parseInt(parts[0], 10);
          const end = parts[1] ? parseInt(parts[1], 10) : stat.size - 1;
          const chunkSize = end - start + 1;
          res.writeHead(206, {
            'Content-Range': `bytes ${start}-${end}/${stat.size}`,
            'Accept-Ranges': 'bytes',
            'Content-Length': chunkSize,
            'Content-Type': contentType,
          });
          fs.createReadStream(filePath, { start, end }).pipe(res);
          return;
        }

        res.writeHead(200, {
          'Content-Type': contentType,
          'Content-Length': stat.size,
          'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=31536000',
        });
        fs.createReadStream(filePath).pipe(res);
      } catch (err) {
        res.writeHead(500);
        res.end('Internal Server Error');
      }
    });

    const FIXED_PORTS = [45821, 45822, 45823, 0];
    let portIdx = 0;

    const tryListen = () => {
      const port = FIXED_PORTS[portIdx] ?? 0;
      server.listen(port, '127.0.0.1');
    };

    server.on('error', (err) => {
      if (err && err.code === 'EADDRINUSE' && portIdx < FIXED_PORTS.length - 1) {
        portIdx++;
        tryListen();
      } else {
        reject(err);
      }
    });

    server.on('listening', () => {
      const addr = server.address();
      staticServer = server;
      currentLocalOrigin = `http://127.0.0.1:${addr.port}`;
      resolve(currentLocalOrigin);
    });

    tryListen();
  });
}

function setupNetworkBridge(localOrigin) {
  const CHROME_UA =
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/133.0.0.0 Safari/537.36';

  const mediaUrls = [
    '*://*.tranimeizle.live/*',
    '*://tranimeizle.live/*',
    '*://*.aitrvip.com/*',
    '*://*.optraco.top/*',
    '*://*.sibnet.ru/*',
  ];

  // Track original renderer Origin per requestId so we can echo it back with Allow-Credentials
  const requestOriginMap = new Map();

  session.defaultSession.webRequest.onBeforeSendHeaders({ urls: ['*://*/*'] }, (details, callback) => {
    if (details.url.startsWith('http://127.0.0.1') || details.url.startsWith('http://localhost')) {
      callback({ requestHeaders: details.requestHeaders });
      return;
    }

    const headers = { ...details.requestHeaders };
    const origOrigin = headers['Origin'] || headers['origin'] || localOrigin;
    requestOriginMap.set(details.id, origOrigin === 'null' ? localOrigin : origOrigin);
    if (requestOriginMap.size > 500) {
      const firstKey = requestOriginMap.keys().next().value;
      requestOriginMap.delete(firstKey);
    }

    const isMediaHost =
      details.url.includes('tranimeizle.live') ||
      details.url.includes('aitrvip.com') ||
      details.url.includes('optraco.top') ||
      details.url.includes('sibnet.ru');

    if (isMediaHost) {
      headers['User-Agent'] = CHROME_UA;
      if (details.url.includes('sibnet.ru')) {
        headers['Referer'] = 'https://video.sibnet.ru/';
        delete headers['Origin'];
        delete headers['origin'];
      } else {
        headers['Referer'] = 'https://www.tranimeizle.live/';
        headers['Origin'] = 'https://www.tranimeizle.live';
        delete headers['origin'];
      }
    }

    callback({ requestHeaders: headers });
  });

  // Bypass restrictive CORS / framing headers for ALL external API & HLS CDN hosts
  session.defaultSession.webRequest.onHeadersReceived({ urls: ['*://*/*'] }, (details, callback) => {
    if (details.url.startsWith('http://127.0.0.1') || details.url.startsWith('http://localhost')) {
      callback({ responseHeaders: details.responseHeaders });
      return;
    }

    const reqOrigin = requestOriginMap.get(details.id) || localOrigin;
    requestOriginMap.delete(details.id);

    const headers = { ...details.responseHeaders };
    for (const key of Object.keys(headers)) {
      const lower = key.toLowerCase();
      if (
        lower === 'access-control-allow-origin' ||
        lower === 'access-control-allow-credentials' ||
        lower === 'access-control-allow-headers' ||
        lower === 'access-control-allow-methods' ||
        lower === 'x-frame-options' ||
        lower === 'content-security-policy' ||
        lower === 'cross-origin-resource-policy'
      ) {
        delete headers[key];
      }
    }

    headers['Access-Control-Allow-Origin'] = [reqOrigin];
    headers['Access-Control-Allow-Credentials'] = ['true'];
    headers['Access-Control-Allow-Methods'] = ['GET, POST, PUT, PATCH, DELETE, OPTIONS, HEAD'];
    headers['Access-Control-Allow-Headers'] = ['*'];

    const result = { responseHeaders: headers };
    if (details.method === 'OPTIONS' && details.statusCode >= 400) {
      result.statusLine = 'HTTP/1.1 204 No Content';
    }
    callback(result);
  });
}

async function createWindow() {
  Menu.setApplicationMenu(null);
  const localUrl = await startStaticServer();
  setupNetworkBridge(localUrl);

  // Register 100% identical Mobile lightweightResolver IPC handlers running in Node.js (zero CORS)
  ipcMain.removeHandler('clofthel:search-episodes');
  ipcMain.handle('clofthel:search-episodes', async (_ev, animeInput, seasonNum) => {
    return mobileResolver.searchAndExtractEpisodes(animeInput, seasonNum);
  });

  ipcMain.removeHandler('clofthel:resolve-stream');
  ipcMain.handle('clofthel:resolve-stream', async (_ev, episodeUrl, fansubPriority) => {
    const res = await mobileResolver.resolveEpisodeStream(episodeUrl, fansubPriority);
    if (res && res.streamUrl && res.format === 'hls' && res.streamUrl.includes('tranimeizle.') && currentLocalOrigin) {
      return {
        ...res,
        rawStreamUrl: res.streamUrl,
        streamUrl: `${currentLocalOrigin}/__hls__?url=${encodeURIComponent(res.streamUrl)}`,
      };
    }
    return res;
  });

  ipcMain.removeHandler('clofthel:fetch-episodes');
  ipcMain.handle('clofthel:fetch-episodes', async (_ev, overviewUrl) => {
    const eps = await mobileResolver.fetchEpisodesForAnime(overviewUrl, 0, '', '', 3000);
    return Array.isArray(eps?.allEpisodes) ? eps.allEpisodes : (Array.isArray(eps) ? eps : []);
  });

  ipcMain.removeHandler('clofthel:open-external');
  ipcMain.handle('clofthel:open-external', async (_ev, url) => {
    if (url && typeof url === 'string' && /^https?:\/\//i.test(url)) {
      await shell.openExternal(url);
      return true;
    }
    return false;
  });

  mainWindow = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 960,
    minHeight: 620,
    title: 'Clofthel',
    backgroundColor: '#0A0A0C',
    autoHideMenuBar: true,
    show: false,
    icon: path.join(__dirname, 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: false,
      allowRunningInsecureContent: true,
      autoplayPolicy: 'no-user-gesture-required',
    },
  });

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('http://127.0.0.1') || url.startsWith('http://localhost')) {
      return { action: 'allow' };
    }
    shell.openExternal(url);
    return { action: 'deny' };
  });

  // Keyboard shortcuts: F11 fullscreen, F12 DevTools, Ctrl+R / F5 reload
  mainWindow.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return;
    if (input.key === 'F11') {
      event.preventDefault();
      mainWindow.setFullScreen(!mainWindow.isFullScreen());
    } else if (input.key === 'F12') {
      event.preventDefault();
      mainWindow.webContents.toggleDevTools();
    } else if (input.key === 'F5' || (input.control && input.key.toLowerCase() === 'r')) {
      event.preventDefault();
      mainWindow.reload();
    }
  });

  await mainWindow.loadURL(localUrl);

  // Inject sleek dark Windows desktop scrollbars and clean pointer defaults
  mainWindow.webContents.insertCSS(`
    ::-webkit-scrollbar { width: 8px; height: 8px; }
    ::-webkit-scrollbar-track { background: #0A0A0C; }
    ::-webkit-scrollbar-thumb { background: rgba(255,255,255,0.16); border-radius: 4px; }
    ::-webkit-scrollbar-thumb:hover { background: rgba(255,255,255,0.32); }
    html, body { background-color: #0A0A0C !important; user-select: none; }
    input, textarea { user-select: text; }
  `).catch(() => {});

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

// Single instance lock
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(createWindow);

  app.on('window-all-closed', () => {
    if (staticServer) {
      try { staticServer.close(); } catch (e) {}
    }
    if (process.platform !== 'darwin') {
      app.quit();
    }
  });

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
}
