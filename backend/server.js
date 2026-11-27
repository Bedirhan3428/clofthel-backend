/**
 * Clofthel Backend â€” Express.js + MongoDB
 * Ana sunucu dosyasÄ± (GÃ¼venlik SertleÅŸtirilmiÅŸ)
 */
require('dotenv').config();
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const mongoose = require('mongoose');
const mongoSanitize = require('express-mongo-sanitize');
const xss = require('xss-clean');
const hpp = require('hpp');

const animesRouter = require('./routes/animes');
const secureRouter = require('./routes/secure');
const authRouter = require('./routes/auth');
const profileRouter = require('./routes/profile');
const aiRouter = require('./routes/ai');
const notificationsRouter = require('./routes/notifications');
const internalRouter = require('./routes/internal');
const commentsRouter = require('./routes/comments');
const challengeRouter = require('./routes/challengeRoutes');
const fansubRouter = require('./routes/fansubRoutes');
const { verifyRequestSignature } = require('./middleware/authMiddleware');

const app = express();
// Cloudflare veya Nginx gibi ters proxy'lerin (reverse proxy) arkasÄ±ndayken doÄŸru IP'yi almak iÃ§in:
app.set('trust proxy', 1);

const PORT = process.env.PORT || 5000;
const MONGO_URI = process.env.MONGO_URI || 'mongodb://localhost:27017/clofthel';

// â”€â”€ GÃ¼venlik Middleware'leri â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

// 1. Helmet â€” HTTP gÃ¼venlik baÅŸlÄ±klarÄ± (XSS, Clickjacking, MIME Sniffing korumasÄ±)
app.use(helmet({
  crossOriginResourcePolicy: { policy: 'cross-origin' }, // Mobil app iÃ§in gerekli
  contentSecurityPolicy: false // Mobil API sunucusu iÃ§in CSP devre dÄ±ÅŸÄ±
}));

// 2. CORS â€” Sadece izin verilen originlerden istek kabul et
const allowedOrigins = [
  'http://localhost:3000',
  'http://localhost:5000',
  'http://localhost:8081',
  'http://localhost:19006',
  'http://192.168.1.10:5000',
  'http://192.168.1.10:8081',
  'https://clofthel.com.tr',
  'https://www.clofthel.com.tr',
  'https://api.clofthel.com.tr',
  'https://scraper.clofthel.com.tr',
  // Expo Go ve React Native bundler'lar tÃ¼m yerel IP'lerden gelebilir
];

app.use(cors({
  origin: function (origin, callback) {
    // Mobil uygulamalar (React Native) origin gÃ¶ndermez â€” izin ver
    if (!origin) return callback(null, true);
    // Ä°zin verilen origin listesinde mi kontrol et
    if (allowedOrigins.includes(origin) || origin.startsWith('http://192.168.') || origin.startsWith('http://10.')) {
      return callback(null, true);
    }
    callback(new Error('CORS policy: Bu origin\'den eriÅŸime izin verilmiyor.'));
  },
  credentials: true
}));

// 3. Body Parser â€” Boyut limiti ile (1MB Ã¼zeri payload'larÄ± reddet â†’ DoS korumasÄ±)
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: false, limit: '1mb' }));

// 3.1 Data Sanitization against NoSQL query injection
app.use(mongoSanitize());

// 3.2 Data Sanitization against XSS
app.use(xss());

// 3.3 Prevent HTTP Parameter Pollution
app.use(hpp());

// 4. Genel Rate Limiter â€” TÃ¼m API istekleri iÃ§in (100 istek / 15 dk)
const globalLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 dakika
  max: 300, // IP baÅŸÄ±na 300 istek
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    error: 'Ã‡ok fazla istek gÃ¶nderildi. LÃ¼tfen 15 dakika sonra tekrar deneyin.'
  }
});
app.use('/api/', globalLimiter);

// 5. Ä°stek Loglama (hassas bilgileri loglamadan)
app.use((req, res, next) => {
  console.log(`[${new Date().toISOString()}] ${req.method} ${req.path}`);
  next();
});

// â”€â”€ Routes â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
// Dinamik Ä°stek Ä°mzasÄ± gerektiren rotalar
app.use('/api/animes', verifyRequestSignature, animesRouter);
app.use('/api/secure', verifyRequestSignature, secureRouter);
app.use('/api/auth', verifyRequestSignature, authRouter);
app.use('/api/profile', verifyRequestSignature, profileRouter);
app.use('/api/ai', verifyRequestSignature, aiRouter);
app.use('/api/notifications', verifyRequestSignature, notificationsRouter);

// Internal ve public rotalar
app.use('/api/internal', internalRouter);
app.use('/api/comments', commentsRouter);
app.use('/api/v1/challenge', challengeRouter);
app.use('/api/v1/fansub-offsets', fansubRouter);

// Health check
app.get('/api/health', (req, res) => {
  res.json({
    status: 'ok',
    uptime: process.uptime(),
    mongodb: mongoose.connection.readyState === 1 ? 'connected' : 'disconnected',
  });
});

// App Version Check Endpoint
app.get('/api/version', (req, res) => {
  res.json({
    success: true,
    latestVersion: process.env.APP_LATEST_VERSION || '1.8.0',
    minRequiredVersion: process.env.APP_MIN_VERSION || '1.7.0',
    updateUrl: process.env.APP_UPDATE_URL || 'https://clofthel.com.tr/download',
    releaseNotes: process.env.APP_RELEASE_NOTES || 'Yeni arayÃ¼z, sunucu senkronizasyonu, bildirimler ve uzaktan OTA gÃ¼ncelleme desteÄŸi eklendi.',
    forceUpdate: process.env.APP_FORCE_UPDATE === 'true'
  });
});

// Localapp Redirect
app.get('/localapp', (req, res) => {
  res.redirect('http://192.168.1.13:23504');
});

// 404 handler
app.use((req, res) => {
  res.status(404).json({ success: false, error: 'Endpoint bulunamadÄ±.' });
});

// Global Error Handler â€” Hata detaylarÄ±nÄ± client'a sÄ±zdÄ±rmaz
app.use((err, req, res, next) => {
  console.error(`[ERROR] ${req.method} ${req.path}:`, err.message);
  
  // CORS hatasÄ±
  if (err.message && err.message.includes('CORS')) {
    return res.status(403).json({ success: false, error: 'Bu kaynaÄŸa eriÅŸim izniniz yok.' });
  }
  
  res.status(err.status || 500).json({
    success: false,
    error: process.env.NODE_ENV === 'production'
      ? 'Sunucu hatasÄ± oluÅŸtu.'
      : err.message || 'Sunucu hatasÄ± oluÅŸtu.'
  });
});

// â”€â”€ MongoDB Connection + Server Start â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
mongoose
  .connect(MONGO_URI, {
    // IPv4 zorla â€” Windows'ta Atlas SRV DNS Ã§Ã¶zÃ¼mleme hatasÄ±nÄ± Ã¶nler
    family: 4,
  })
  .then(async () => {
    console.log('âœ… MongoDB baÄŸlantÄ±sÄ± baÅŸarÄ±lÄ±');
    if (animesRouter.loadOrchestratorMap) {
      await animesRouter.loadOrchestratorMap();
    }
    app.listen(PORT, '0.0.0.0', () => {
      console.log(`ğŸš€ Clofthel API Ã§alÄ±ÅŸÄ±yor: http://0.0.0.0:${PORT}`);
      console.log(`ğŸ”’ GÃ¼venlik: Helmet, CORS, Rate Limiter aktif`);
    });
  })
  .catch((err) => {
    console.error('âŒ MongoDB baÄŸlantÄ± hatasÄ±:', err.message);
    process.exit(1);
  });
