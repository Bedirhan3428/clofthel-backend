/**
 * Clofthel Challenge Heartbeat & Universal Bot Protection Solver
 * 
 * Specifically designed to run continuously inside React Native WebView via injectJavaScript.
 * Solves:
 * 1. Cloudflare Turnstile & Question Challenge (/_aitr/network-challenge)
 * 2. IconCaptcha v2.5 (Bot Kontrol / /api/CaptchaChallenge)
 * 3. Mobile Touch Unblocker (Fixes IconCaptcha hoverDetection rejecting touchscreen taps)
 * 4. Automatic Byte-Size Outlier Solver
 * 5. Anime Episode Extractor & Navigation Bridge
 */

import { clientResourceBlockerJs } from './ResourceFilter';

const coreChallengeHeartbeatJs = `
(function() {
  try {
    function postMsg(obj) {
      try {
        if (window.ReactNativeWebView && window.ReactNativeWebView.postMessage) {
          window.ReactNativeWebView.postMessage(JSON.stringify(obj));
        }
      } catch(e) {}
    }

    function log(msg, type) {
      postMsg({ type: type || 'log', message: msg });
    }

    function normText(s) {
      return (s || '')
        .replace(/İ/g, 'i').replace(/I/g, 'i')
        .toLowerCase()
        .replace(/ğ/g, 'g').replace(/ü/g, 'u').replace(/ş/g, 's')
        .replace(/ı/g, 'i').replace(/ö/g, 'o').replace(/ç/g, 'c')
        .replace(/[^a-z0-9]/g, ' ')
        .replace(/\\s+/g, ' ')
        .trim();
    }

    var href = window.location.href || '';
    var path = window.location.pathname || '';
    var title = document.title || '';

    // =========================================================================
    // 🛡️ BÖLÜM 1: TURNSTILE & QUESTION CHALLENGE (/_aitr/network-challenge)
    // =========================================================================
    var questionImg = document.querySelector('img.question');
    var answerInput = document.querySelector('input[name="answer"], input#answer, input.answer');
    var isTurnstilePage = !!(questionImg || answerInput || path.indexOf('/_aitr/network-challenge') !== -1 || document.querySelector('.cf-turnstile'));

    if (isTurnstilePage) {
      var qText = questionImg ? (questionImg.getAttribute('alt') || '') : '';
      if (!window.__turnstile_pinged) {
        window.__turnstile_pinged = true;
        log('🛡️ Cloudflare Güvenlik Kontrolü: ' + (qText || title || 'Turnstile'), 'warn');
      }

      // Otomatik Soru Cevaplayıcı
      if (answerInput && (!answerInput.value || !answerInput.value.trim())) {
        var fullQ = (qText + ' ' + (document.body ? document.body.innerText : '')).toLowerCase();
        var ans = '';
        if (fullQ.indexOf('yoğun nüfus') !== -1 || fullQ.indexOf('en kalabalık il') !== -1 || fullQ.indexOf('nüfusa sahip') !== -1) ans = 'İstanbul';
        else if (fullQ.indexOf('başkent') !== -1) ans = 'Ankara';
        else if (fullQ.indexOf('yüzölçüm') !== -1 || fullQ.indexOf('en geniş') !== -1) ans = 'Konya';
        else if (fullQ.indexOf('en kalabalık ikinci') !== -1) ans = 'Ankara';
        else if (fullQ.indexOf('en kalabalık üçüncü') !== -1) ans = 'İzmir';
        else if (fullQ.indexOf('34 plaka') !== -1 || fullQ.indexOf('plaka kodu 34') !== -1) ans = 'İstanbul';
        else if (fullQ.indexOf('06 plaka') !== -1 || fullQ.indexOf('plaka kodu 06') !== -1) ans = 'Ankara';
        else if (fullQ.indexOf('35 plaka') !== -1 || fullQ.indexOf('plaka kodu 35') !== -1) ans = 'İzmir';
        else if (fullQ.indexOf('01 plaka') !== -1 || fullQ.indexOf('plaka kodu 01') !== -1) ans = 'Adana';

        if (ans) {
          answerInput.value = ans;
          answerInput.dispatchEvent(new Event('input', { bubbles: true }));
          answerInput.dispatchEvent(new Event('change', { bubbles: true }));
          log('🤖 Güvenlik sorusu otomatik cevaplandı: ' + ans, 'info');
        }
      }

      // Turnstile Token Kontrolü & Form Gönderimi
      var tsResp = document.querySelector('input[name="cf-turnstile-response"]') || document.querySelector('input[id*="cf-chl-widget"]');
      if (tsResp && tsResp.value && (!answerInput || answerInput.value.trim())) {
        if (!window.__turnstile_submitted) {
          window.__turnstile_submitted = true;
          log('✅ Turnstile onaylandı! Form otomatik gönderiliyor...', 'success');
          var btn = document.querySelector('button[type="submit"]') || document.querySelector('form button');
          if (btn) {
            setTimeout(function() { btn.click(); }, 300);
          }
        }
      }
      return;
    }

    // =========================================================================
    // 🧩 BÖLÜM 2: ICONCAPTCHA v2.5 (Bot Kontrol / /api/CaptchaChallenge)
    // =========================================================================
    var holder = document.querySelector('.captcha-holder');
    var isIconCaptchaPage = !!(holder || path.indexOf('/api/CaptchaChallenge') !== -1 || title.indexOf('Bot Kontrol') !== -1);

    if (isIconCaptchaPage) {
      // 1. DOKUNMATİK EKRAN KİLİDİNİ KALDIRMA:
      // IconCaptcha 'hoverDetection: true' sebebiyle touch ekranlarda 'q = false' kalır ve dokunuşları yutar.
      // Her kalp atışında 'mouseenter' tetikleyerek q = true olmasını sağlıyoruz!
      if (holder) {
        try {
          holder.dispatchEvent(new MouseEvent('mouseenter', { bubbles: false }));
          if (window.jQuery) window.jQuery(holder).trigger('mouseenter');
        } catch(e) {}
      }

      // 2. IconCaptcha'nın opacity ve loader engelini kaldırma
      var iconsCont = holder ? holder.querySelector('.captcha-modal__icons') : document.querySelector('.captcha-modal__icons');
      if (iconsCont) {
        iconsCont.classList.remove('captcha-opacity');
        var ldr = iconsCont.querySelector('.captcha-loader');
        if (ldr) ldr.remove();
      }
      if (window.jQuery && iconsCont) {
        window.jQuery(iconsCont).removeClass('captcha-opacity');
        window.jQuery(iconsCont).find('.captcha-loader').remove();
      }

      // 3. Kullanıcı Elle Dokunursa Anında API Onayı Gönderen Dinleyici (Capturing Touch Hook)
      if (!window.__manual_touch_hooked) {
        window.__manual_touch_hooked = true;
        function onManualTap(ev) {
          var target = ev.target;
          var imgEl = (target && target.classList && target.classList.contains('captcha-image')) ? target : (target && target.closest ? target.closest('.captcha-image') : null);
          if (imgEl) {
            var h = holder || imgEl.closest('.captcha-holder');
            if (h) {
              try {
                h.dispatchEvent(new MouseEvent('mouseenter', { bubbles: false }));
                if (window.jQuery) window.jQuery(h).trigger('mouseenter');
              } catch(e) {}
            }
            var hash = imgEl.getAttribute('icon-hash');
            var cid = h ? (h.getAttribute('data-captcha-id') || '0') : '0';
            if (hash) {
              log('👆 Kullanıcı görsele dokundu! Hash: ' + hash.substring(0, 8) + '... Doğrulanıyor...', 'info');
              submitCaptchaDirect(hash, cid);
            }
          }
        }
        document.addEventListener('touchstart', onManualTap, true);
        document.addEventListener('pointerdown', onManualTap, true);
        document.addEventListener('click', onManualTap, true);
      }

      // 4. Görsellerin yüklenme durumunu kontrol et
      var imgs = Array.from(document.querySelectorAll('.captcha-image'));
      var validImgs = imgs.filter(function(im) {
        var h = im.getAttribute('icon-hash');
        return h && h.length > 5;
      });

      if (validImgs.length < 5) {
        var nowTime = Date.now();
        if (!window.__last_waiting_log || (nowTime - window.__last_waiting_log > 3500)) {
          window.__last_waiting_log = nowTime;
          log('⏳ Bot Kontrolü: 5 ikonun yüklenmesi bekleniyor (' + validImgs.length + '/5)...', 'info');
        }
        return;
      }

      // 5. 5 GÖRSEL HAZIR: OTOMATİK BOYUT ANALİZİ & ÇÖZÜM
      if (!window.__icon_solving_now && !window.__captcha_solved_success) {
        window.__icon_solving_now = true;
        var cid = holder ? (holder.getAttribute('data-captcha-id') || '0') : '0';
        log('🛡️ 5 görsel hazır! Farklı olan görsel analiz ediliyor...', 'info');

        var iconItems = validImgs.map(function(el, idx) {
          var hash = el.getAttribute('icon-hash') || '';
          var bg = el.style.backgroundImage || window.getComputedStyle(el).backgroundImage || '';
          var src = '';
          if (bg && bg.indexOf('url(') !== -1) {
            src = bg.split('url(')[1].split(')')[0].replace(/['"]/g, '').trim();
          }
          if (!src && hash) {
            src = '/api/Captcha/?cid=' + cid + '&hash=' + hash;
          }
          if (src && src.indexOf('http') !== 0) {
            src = window.location.origin + (src.indexOf('/') === 0 ? '' : '/') + src;
          }
          return { element: el, hash: hash, src: src, index: idx };
        });

        Promise.all(iconItems.map(function(item) {
          return fetch(item.src, { credentials: 'include', cache: 'force-cache' })
            .then(function(r) { return r.arrayBuffer(); })
            .then(function(buf) {
              return { element: item.element, hash: item.hash, size: buf.byteLength, buffer: new Uint8Array(buf), index: item.index };
            })
            .catch(function(e) {
              return { element: item.element, hash: item.hash, size: 0, buffer: null, index: item.index };
            });
        })).then(function(results) {
          log('📊 Boyutlar: ' + results.map(function(r) { return '#' + (r.index + 1) + ': ' + r.size + 'B'; }).join(' | '), 'info');

          // Frekans Analizi (Tekil olanı bul)
          var sizeFreq = {};
          results.forEach(function(r) { if (r.size > 0) sizeFreq[r.size] = (sizeFreq[r.size] || 0) + 1; });
          var outlier = results.find(function(r) { return r.size > 0 && sizeFreq[r.size] === 1; });

          // Bayt Fark Matrisi (Eğer boyutlar eşitse piksel/bayt farkından bul)
          if (!outlier && results.some(function(r) { return r.buffer; })) {
            var maxDiff = -1;
            var outlierIdx = 0;
            for (var i = 0; i < results.length; i++) {
              var totalDiff = 0;
              for (var j = 0; j < results.length; j++) {
                if (i !== j && results[i].buffer && results[j].buffer) {
                  var len = Math.min(results[i].buffer.length, results[j].buffer.length);
                  for (var k = 0; k < len; k += 8) {
                    totalDiff += Math.abs(results[i].buffer[k] - results[j].buffer[k]);
                  }
                }
              }
              if (totalDiff > maxDiff) { maxDiff = totalDiff; outlierIdx = i; }
            }
            outlier = results[outlierIdx];
            log('🔬 Bayt fark matrisi ile farklı görsel bulundu: #' + (outlierIdx + 1), 'info');
          }

          if (!outlier) outlier = results[0];

          log('🎯 Farklı olan seçildi: #' + (outlier.index + 1) + ' (Hash: ' + (outlier.hash ? outlier.hash.substring(0, 8) : '') + '...)', 'success');

          // 1. Doğrudan HTTP API İle Doğrula
          submitCaptchaDirect(outlier.hash, cid);

          // 2. jQuery & DOM Tıklamasını Simüle Et
          if (holder) {
            try {
              holder.dispatchEvent(new MouseEvent('mouseenter', { bubbles: false }));
              if (window.jQuery) window.jQuery(holder).trigger('mouseenter');
            } catch(e) {}
          }
          if (window.jQuery) {
            try {
              var $el = window.jQuery(outlier.element);
              var off = $el.offset() || { left: 10, top: 10 };
              var fakeEv = window.jQuery.Event('click', {
                target: outlier.element,
                pageX: off.left + 22,
                pageY: off.top + 22,
                which: 1,
                bubbles: true
              });
              $el.trigger(fakeEv);
            } catch(jqErr) {}
          }
          try {
            outlier.element.click();
          } catch(cErr) {}

          // 5 saniye sonra hala geçilmediyse tekrar denenebilsin
          setTimeout(function() {
            if (!window.__captcha_solved_success) {
              window.__icon_solving_now = false;
            }
          }, 5000);

        }).catch(function(err) {
          log('Görsel analiz hatası: ' + err.message, 'error');
          window.__icon_solving_now = false;
        });
      }
      return;
    }

    // =========================================================================
    // ⚡ DOĞRUDAN API İLE CAPTCHA GÖNDERİCİ
    // =========================================================================
    function submitCaptchaDirect(hash, cid) {
      if (window.__captcha_solved_success) return;
      cid = cid || '0';
      var validationUrl = '/api/Captcha/';
      var fd = new URLSearchParams();
      fd.append('cID', cid);
      fd.append('pC', hash);
      fd.append('rT', '2');

      fetch(validationUrl, {
        method: 'POST',
        body: fd,
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
          'X-Requested-With': 'XMLHttpRequest'
        }
      }).then(function(res) {
        log('📡 Doğrulama API yanıtı: HTTP ' + res.status, res.ok ? 'success' : 'warn');
        if (res.ok || res.status === 200) {
          window.__captcha_solved_success = true;
          log('🎉 Bot koruması BAŞARIYLA GEÇİLDİ! Yönlendiriliyor...', 'success');

          var h = document.querySelector('.captcha-holder');
          if (h) {
            h.classList.add('captcha-success');
            if (window.jQuery) {
              try {
                window.jQuery(h).trigger('success', [{ captcha_id: cid }]);
                window.jQuery(h).trigger('success.iconCaptcha', [cid]);
              } catch(e) {}
            }
          }

          // Hedef Anime Sayfası URL'sini Belirle
          var targetDest = '';
          if (path.indexOf('/api/CaptchaChallenge/') !== -1) {
            try {
              targetDest = decodeURIComponent(path.replace('/api/CaptchaChallenge/', ''));
            } catch(e) {
              targetDest = path.replace('/api/CaptchaChallenge/', '');
            }
          }
          if (targetDest) {
            if (targetDest.indexOf('/') !== 0 && targetDest.indexOf('http') !== 0) {
              targetDest = '/' + targetDest;
            }
            log('🚀 Anime sayfasına gidiliyor: ' + targetDest, 'info');
            setTimeout(function() {
              window.location.replace(targetDest);
            }, 400);
          }
        }
      }).catch(function(err) {
        log('Doğrulama istek hatası: ' + err.message, 'error');
      });
    }

    // =========================================================================
    // 🔍 BÖLÜM 2.5: 404 KONTROLÜ & ARAMA SAYFASI ADAY ÇIKARICI
    // =========================================================================
    var pageTitle = (document.title || '').toLowerCase();
    var bodyText = document.body ? (document.body.innerText || '').substring(0, 500).toLowerCase() : '';
    var is404 = (pageTitle.indexOf('sayfa bulunamad') !== -1 || pageTitle.indexOf('not found') !== -1 || pageTitle.indexOf('404') !== -1 ||
                 bodyText.indexOf('sayfa bulunamad') !== -1 || bodyText.indexOf('aradığınız sayfa') !== -1);

    if (is404 && path.indexOf('/arama') === -1 && path.indexOf('/katalog') === -1 && !window.__404_redirected) {
      window.__404_redirected = true;
      var q = window.__TARGET_TITLE_ROMAJI || window.__TARGET_TITLE_EN || window.__TARGET_TITLE || '';
      if (q) {
        log('⚠️ [404] Sayfa bulunamadı! Katalog aramasına yönlendiriliyor: ' + q, 'warn');
        window.location.replace(window.location.origin + '/katalog?q=' + encodeURIComponent(q));
        return;
      }
    }

    // Arama / Katalog Sayfası (/katalog?q=... veya /arama/...)
    if (path.indexOf('/katalog') !== -1 || href.indexOf('/katalog') !== -1 || path.indexOf('/arama') !== -1 || href.indexOf('/arama') !== -1) {
      var allCards = document.querySelectorAll(
        'a[href*="/anime/"], .flx-block[data-href*="/anime/"], .flx-block a[href*="/anime/"], .anime-card a[href*="/anime/"]'
      );

      var candidates = [];
      var seenCandUrls = {};

      for (var ci = 0; ci < allCards.length; ci++) {
        var cEl = allCards[ci];
        var rawUrl = cEl.getAttribute('data-href') || cEl.getAttribute('href') || '';
        if (!rawUrl || rawUrl.indexOf('#') === 0 || rawUrl.indexOf('javascript:') === 0) continue;
        if (rawUrl.indexOf('/arama') !== -1 || rawUrl.indexOf('/katalog') !== -1 || rawUrl.indexOf('/kategori') !== -1 || rawUrl.indexOf('/takvim') !== -1 || rawUrl.indexOf('/haber') !== -1 || rawUrl === '/') continue;
        if (rawUrl.indexOf('/iletisim') !== -1 || rawUrl.indexOf('/dmca') !== -1 || rawUrl.indexOf('/login') !== -1 || rawUrl.indexOf('/kayit') !== -1) continue;
        if (rawUrl.indexOf('-bolum') !== -1 || rawUrl.indexOf('/bolum/') !== -1) continue;

        var fullUrl = rawUrl.indexOf('http') === 0 ? rawUrl : (window.location.origin || 'https://www.tranimeizle.live') + (rawUrl.indexOf('/') === 0 ? '' : '/') + rawUrl;
        // SADECE tranimeizle /anime/ linklerini kabul et — dış reklamları (smokstore vb.) ve /takvim linklerini KESİNLİKLE ele!
        if (!/^https?:\\/\\/[^\\/]*tranimeizle[^\\/]*\\/anime\\/[^\\/?#]+/i.test(fullUrl)) continue;
        if (seenCandUrls[fullUrl]) continue;

        // Nuxt AnimeFlipListCard puts <a> on poster AND <a> on title inside div.group
        var cardParent = cEl.closest ? cEl.closest('.group, .flx-block, .film-item, .video-block, .anime-card, .movie-item, .search-result') : null;
        var titleNode = cEl.querySelector('h1, h2, h3, h4, .title, p.title, .etitle, span.title');
        if (!titleNode && cardParent) {
          titleNode = cardParent.querySelector('h1, h2, h3, h4, .title, p.title, .etitle, span.title');
        }
        var candTitle = titleNode ? (titleNode.textContent || '').trim() : '';
        var cardMetaText = '';
        if (cardParent) {
          var metaEls = cardParent.querySelectorAll('a[href*="/anime/"] p, a[href*="/anime/"] span, a[href*="/anime/"] div');
          var metaParts = [];
          for (var mi = 0; mi < metaEls.length; mi++) {
            var mt = (metaEls[mi].textContent || '').trim();
            if (mt && mt.length >= 2 && mt.length < 160 && mt !== candTitle && metaParts.indexOf(mt) === -1) {
              metaParts.push(mt);
            }
          }
          if (metaParts.length > 0) cardMetaText = metaParts.join(' ');
        }
        if (!candTitle || candTitle.length < 2) {
          var imgEl = cEl.querySelector('img') || (cardParent ? cardParent.querySelector('img') : null);
          var imgAlt = imgEl ? (imgEl.getAttribute('alt') || '') : '';
          candTitle = (cEl.getAttribute('title') || imgAlt || cEl.textContent || '').trim();
        }
        var lines = candTitle.split('\\n').map(function(s) { return s.trim(); }).filter(function(s) {
          return s.length >= 2 && !/^(tv|film|movie|ova|ona|sp|bitti|devam ediyor)$/i.test(s);
        });
        candTitle = lines[0] || candTitle;
        if (!candTitle || candTitle.length < 2) continue;

        seenCandUrls[fullUrl] = true;
        var candCombinedForCheck = candTitle + ' ' + cardMetaText + ' ' + fullUrl;
        var candLower = normText(candCombinedForCheck);

        // Explicit Special / OVA markers that ALWAYS qualify as SPECIAL
        var isExplicitSpecial = (
          /\\bozel\\s*bolum\\b/i.test(candLower) ||
          /\\bspecial\\s*episode\\b/i.test(candLower) ||
          /\\b(?:ova|oad)\\b/i.test(candLower) ||
          /[-_](?:ova|oad|recap|offline|chibi|omake)[-_]/i.test(candLower) ||
          candLower.indexOf('offline') !== -1 ||
          candLower.indexOf('omake') !== -1 ||
          candLower.indexOf('chibi') !== -1 ||
          candLower.indexOf('picture drama') !== -1 ||
          candLower.indexOf('audio drama') !== -1 ||
          candLower.indexOf('drama cd') !== -1 ||
          candLower.indexOf('recap') !== -1 ||
          candLower.indexOf('ozet') !== -1 ||
          candLower.indexOf('soushuuhen') !== -1 ||
          candLower.indexOf('parody') !== -1 ||
          candLower.indexOf('parodi') !== -1 ||
          candLower.indexOf('extra edition') !== -1
        );

        // If candidate has an explicit season marker, it is a regular TV season, not a special
        var hasExplicitSeason = /\\b(\\d+)\\s*\\.?\\s*(?:st|nd|rd|th)?\\s*(?:sezon|season)\\b/i.test(candLower) ||
                                /\\b(?:season|sezon)\\s*\\d+\\b/i.test(candLower) ||
                                /\\bs\\d{1,2}\\b/i.test(candLower);

        var isSpecialContextOnly = /\\bozel\\s*(?:sinav|ders|guc|kuvvet|harekat|tim|operasyon)\\b/i.test(candLower) ||
                                   /\\bspecial\\s*(?:exam|ops|operations|forces|force|power|powers|lesson|class|assignment)\\b/i.test(candLower);

        var isSpecialCand = false;
        if (isExplicitSpecial) {
          isSpecialCand = true;
        } else if (hasExplicitSeason) {
          isSpecialCand = false;
        } else if (!isSpecialContextOnly) {
          isSpecialCand = (
            candLower.indexOf('special') !== -1 ||
            candLower.indexOf('specials') !== -1 ||
            candLower.indexOf('ozel') !== -1 ||
            candLower.indexOf('side story') !== -1 ||
            candLower.indexOf('tokubetsu') !== -1 ||
            candLower.indexOf('petit') !== -1 ||
            candLower.indexOf('puchi') !== -1 ||
            candLower.indexOf('bonus') !== -1 ||
            candLower.indexOf('extras') !== -1 ||
            candLower.indexOf('short anime') !== -1 ||
            candLower.indexOf('kisa anime') !== -1 ||
            /\\bsp\\b/i.test(candLower) ||
            /[-_](?:sp|special|ozel)[-_]/i.test(candLower)
          );
        }

        candidates.push({
          url: fullUrl,
          title: candTitle,
          meta: cardMetaText,
          element: cEl,
          isSpecial: isSpecialCand
        });
      }

      if (candidates.length > 0) {
        // Pinpoint AniList ID verification via in-session /api/anime/{slug} (runs once per catalog page)
        var targetAniId = parseInt(window.__TARGET_ANILIST_ID || 0, 10) || 0;
        var targetMalId = parseInt(window.__TARGET_MAL_ID || 0, 10) || 0;
        if ((targetAniId > 0 || targetMalId > 0) && !window.__catalog_id_verify_started) {
          window.__catalog_id_verify_started = true;
          var topVerifyCands = candidates.filter(function(c) { return !c.isSpecial; }).slice(0, 6);
          Promise.all(topVerifyCands.map(function(c) {
            var slugM = c.url.match(/\\/anime\\/([^\\/?#]+)/i);
            if (!slugM) return Promise.resolve(null);
            return fetch((window.location.origin || 'https://www.tranimeizle.live') + '/api/anime/' + encodeURIComponent(slugM[1]), { credentials: 'include' })
              .then(function(r) { return r.ok ? r.json() : null; })
              .then(function(d) {
                if (!d || !Array.isArray(d.externalLinks)) return null;
                for (var li = 0; li < d.externalLinks.length; li++) {
                  var lnk = d.externalLinks[li];
                  if (!lnk || !lnk.url) continue;
                  var alM = String(lnk.url).match(/anilist\\.co\\/anime\\/(\\d+)/i);
                  if (alM && targetAniId > 0 && parseInt(alM[1], 10) === targetAniId) return c;
                  var malM = String(lnk.url).match(/myanimelist\\.net\\/anime\\/(\\d+)/i);
                  if (malM && targetMalId > 0 && parseInt(malM[1], 10) === targetMalId) return c;
                }
                return null;
              })
              .catch(function() { return null; });
          })).then(function(hits) {
            var exactHit = hits.find(function(x) { return !!x; });
            if (exactHit && !window.__pinpoint_navigated) {
              window.__pinpoint_navigated = true;
              log('🎯 [NOKTA ATIŞI ANILIST ID] Eşleşme doğrulandı: ' + exactHit.title + ' ➔ ' + exactHit.url, 'success');
              postMsg({
                type: 'candidates_extracted',
                candidates: topVerifyCands.map(function(c) { return { url: c.url, title: c.title }; }),
                chosen: { url: exactHit.url, title: exactHit.title },
                targetSeason: window.__TARGET_SEASON || 1,
                targetPart: window.__TARGET_PART || 1,
                verifiedById: true
              });
              try {
                window.location.replace(exactHit.url);
              } catch(e) {
                window.location.href = exactHit.url;
              }
            }
          }).catch(function() {});
        }
        var targetFormat = window.__TARGET_FORMAT || 'TV';
        var nonSpecials = candidates.filter(function(c) { return !c.isSpecial; });
        var pool = (targetFormat === 'TV' || targetFormat === 'MOVIE')
          ? (nonSpecials.length > 0 ? nonSpecials : [])
          : (nonSpecials.length > 0 ? nonSpecials : candidates);

        var targetSeason = window.__TARGET_SEASON || 1;
        var targetPart = window.__TARGET_PART || 1;
        var targetIsFinal = Boolean(window.__TARGET_IS_FINAL || (window.__TARGET_SEASON_TITLE && window.__TARGET_SEASON_TITLE.toLowerCase().indexOf('final') !== -1) || (window.__TARGET_TITLE && window.__TARGET_TITLE.toLowerCase().indexOf('final') !== -1));
        var targetFormat = window.__TARGET_FORMAT || 'TV';
        var franchiseTitle = (window.__TARGET_TITLE || '').toLowerCase();
        var targetSeasonTitle = (window.__TARGET_SEASON_TITLE || '').toLowerCase();
        var targetSynonyms = Array.isArray(window.__TARGET_SYNONYMS) ? window.__TARGET_SYNONYMS : [];

        var franNorm = normText(franchiseTitle);

        // 1. Collect all base franchise tokens from all title variants (English, Romaji, etc.)
        var baseFranchiseTokenSet = {};
        var baseTitleVariants = [
          window.__TARGET_TITLE,
          window.__TARGET_TITLE_ROMAJI,
          window.__TARGET_TITLE_EN
        ].filter(Boolean);

        for (var bvi = 0; bvi < baseTitleVariants.length; bvi++) {
          var bNorm = normText(baseTitleVariants[bvi]);
          var bParts = bNorm.split(' ');
          for (var bpi = 0; bpi < bParts.length; bpi++) {
            var bt = bParts[bpi];
            if (bt.length > 1) {
              baseFranchiseTokenSet[bt] = true;
            }
          }
        }

        // Multi-Language franchise token pools (Romaji, English, Synonyms)
        var allTitleVariants = [
          window.__TARGET_TITLE,
          window.__TARGET_SEASON_TITLE,
          window.__TARGET_TITLE_ROMAJI,
          window.__TARGET_TITLE_EN
        ].concat(targetSynonyms).filter(Boolean);

        var allFranTokenLists = [];
        for (var vi = 0; vi < allTitleVariants.length; vi++) {
          var vNorm = normText(allTitleVariants[vi]);
          var vTokens = vNorm.split(' ').filter(function(t) { return t.length >= 3; });
          if (vTokens.length > 0) {
            allFranTokenLists.push(vTokens);
          }
        }

        // AniList target title variants for similarity ranking
        var normTargetVariants = allTitleVariants.map(function(v) { return normText(v); }).filter(Boolean);

        function extractSeasonNumber(title, url, tgtSeason, tgtIsFinal) {
          var full = normText((title || '') + ' ' + (url || ''));

          // Classroom of the Elite franchise handling: "2-nensei" / "2. Sınıf" / "2nd Year" is Season 4!
          if (/youkoso|classroom\\s*of\\s*the\\s*elite/i.test(full) || /youkoso|classroom\\s*of\\s*the\\s*elite/i.test(normTargetVariants.join(' '))) {
            if (/4th\\s*season|4\\s*sezon|\\bseason\\s*4\\b|\\bsezon\\s*4\\b/i.test(full)) return 4;
            if (/2\\s*nensei|2\\s*sinif|2nd\\s*year|second\\s*year/i.test(full)) return 4;
            if (/3rd\\s*season|3\\s*sezon|\\bseason\\s*3\\b|\\bsezon\\s*3\\b/i.test(full)) return 3;
            if (/2nd\\s*season|2\\s*sezon|\\bseason\\s*2\\b|\\bsezon\\s*2\\b/i.test(full)) return 2;
            if (/1st\\s*season|1\\s*sezon|\\bseason\\s*1\\b|\\bsezon\\s*1\\b/i.test(full)) return 1;
          }

          // 1. Explicit prefix season markers
          var mPref = full.match(/\\b(\\d+)(?:st|nd|rd|th)?\\s*(?:sezon|season)\\b/) || full.match(/\\bs(\\d{1,2})\\b/);
          if (mPref) return parseInt(mPref[1], 10);

          // 2. Explicit suffix season markers
          var mSuff = full.match(/\\b(?:season|sezon)\\s*(\\d+)(?!\\s*(?:sinif|nensei|grade|year|part|cour|kisim|gakki))\\b/);
          if (mSuff) return parseInt(mSuff[1], 10);

          // 3. Ordinals and Roman Numerals
          var notFollowedBySubUnit = '(?!\\\\s*(?:part|cour|kisim|sinif|nensei|grade|year|semester|gakki|stage|round|half))';

          if (new RegExp('\\\\b(?:x|10th)\\\\b' + notFollowedBySubUnit, 'i').test(full)) return 10;
          if (new RegExp('\\\\b(?:ix|9th)\\\\b' + notFollowedBySubUnit, 'i').test(full)) return 9;
          if (new RegExp('\\\\b(?:viii|8th)\\\\b' + notFollowedBySubUnit, 'i').test(full)) return 8;
          if (new RegExp('\\\\b(?:vii|7th)\\\\b' + notFollowedBySubUnit, 'i').test(full)) return 7;
          if (new RegExp('\\\\b(?:vi|6th)\\\\b' + notFollowedBySubUnit, 'i').test(full)) return 6;
          if (new RegExp('\\\\b(?:v|5th)\\\\b' + notFollowedBySubUnit, 'i').test(full)) return 5;
          if (new RegExp('\\\\b(?:iv|4th)\\\\b' + notFollowedBySubUnit, 'i').test(full)) return 4;
          if (new RegExp('\\\\b(?:iii|3rd)\\\\b' + notFollowedBySubUnit, 'i').test(full)) return 3;
          if (new RegExp('\\\\b(?:ii|2nd)\\\\b' + notFollowedBySubUnit, 'i').test(full)) return 2;

          if (tgtIsFinal && (full.indexOf('final season') !== -1 || full.indexOf('the final') !== -1 || full.indexOf('final sezon') !== -1 || full.indexOf('son sezon') !== -1)) {
            return tgtSeason;
          }

          // Named Season Check (Dragon Ball Z, Dragon Ball Super, Naruto Shippuuden, etc.)
          var tDistinct = window.__TARGET_DISTINCT_TOKENS || [];
          if ((window.__IS_NAMED_SEASON || tgtSeason > 1) && tDistinct && tDistinct.length > 0) {
            var candToks = full.split(' ');
            var matchesAll = tDistinct.every(function(dt) { return candToks.indexOf(dt) !== -1 || (dt.length > 1 && full.indexOf(dt) !== -1); });
            if (matchesAll) {
              return tgtSeason;
            }
          }

          return 1;
        }

        function extractPartNumber(title, url) {
          var tNorm = normText(title || '');
          if (tNorm.indexOf('kanketsu hen') !== -1 || tNorm.indexOf('final chapters') !== -1) return 3;
          if (/\b(?:2nd|second)\s*(?:part|cour|kisim)\b/.test(tNorm)) return 2;
          if (/\b(?:3rd|third)\s*(?:part|cour|kisim)\b/.test(tNorm)) return 3;
          if (/\b(?:4th|fourth)\s*(?:part|cour|kisim)\b/.test(tNorm)) return 4;
          var m = tNorm.match(/\b(?:part|cour|kisim)\s*(\d+)\b/) || tNorm.match(/\b(\d+)\s*(?:kisim|part|cour)\b/);
          if (m) return parseInt(m[1], 10);

          // If title explicitly specifies a season (e.g. 2. Sezon) without a part, it is Part 1!
          if (/\b\d+\s*sezon\b/.test(tNorm) || /\bseason\s*\d+\b/.test(tNorm) || /\bs\d{1,2}\b/.test(tNorm)) {
            return 1;
          }

          var uNorm = normText(url || '');
          if (uNorm.indexOf('kanketsu hen') !== -1 || uNorm.indexOf('final chapters') !== -1) return 3;
          if (/\b(?:2nd|second)\s*(?:part|cour|kisim)\b/.test(uNorm)) return 2;
          if (/\b(?:3rd|third)\s*(?:part|cour|kisim)\b/.test(uNorm)) return 3;
          if (/\b(?:4th|fourth)\s*(?:part|cour|kisim)\b/.test(uNorm)) return 4;
          var mU = uNorm.match(/\b(?:part|cour|kisim)\s*(\d+)\b/) || uNorm.match(/\b(\d+)\s*(?:kisim|part|cour)\b/);
          if (mU) return parseInt(mU[1], 10);

          return 1;
        }

        function calcCandSimilarity(candText, targetVariants) {
          var candTokens = candText.split(' ').filter(function(w) { return w.length >= 2; });
          var bestSim = 0;
          for (var ti = 0; ti < targetVariants.length; ti++) {
            var tgt = targetVariants[ti];
            var tgtTokens = tgt.split(' ').filter(function(w) { return w.length >= 2; });
            if (tgtTokens.length === 0) continue;
            var overlap = 0;
            var usedTokens = {};
            for (var oi = 0; oi < candTokens.length; oi++) {
              var ct = candTokens[oi];
              if (tgtTokens.indexOf(ct) !== -1 && !usedTokens[ct]) {
                usedTokens[ct] = true;
                overlap++;
              }
            }
            var f1 = (candTokens.length + tgtTokens.length > 0) ? (2 * overlap) / (candTokens.length + tgtTokens.length) : 0;
            var subBonus = 0;
            if (candText === tgt) {
              subBonus += 0.8; // Exact title match massive bonus
            } else if (candText.indexOf(tgt) !== -1 || tgt.indexOf(candText) !== -1) {
              subBonus += 0.3;
            }
            var extraPenalty = (candTokens.length > tgtTokens.length) ? (candTokens.length - tgtTokens.length) * 0.05 : 0;
            var sim = f1 + subBonus - extraPenalty;
            if (sim > bestSim) bestSim = sim;
          }
          return bestSim;
        }

        var chosenCand = null;
        var bestScore = -999999;

        for (var si = 0; si < pool.length; si++) {
          var cand = pool[si];
          var candTitleNorm = normText(cand.title);
          var candMetaNorm = normText(cand.meta || '');
          var candUrlNorm = normText(cand.url);
          var candFull = candTitleNorm + ' ' + candMetaNorm + ' ' + candUrlNorm;

          // 1. Format filter
          if (cand.isSpecial) continue;
          var isMovieCand = (candFull.indexOf('film') !== -1 || candFull.indexOf('movie') !== -1 || candFull.indexOf('tek parca') !== -1 || candFull.indexOf('sinema') !== -1);
          var hasExplicitOtherSeasonInCand = /(\d+)\s*\.?\s*(?:sezon|season)/i.test(candFull) ||
                                            /(?:sezon|season)\s*(\d+)/i.test(candFull) ||
                                            /\b(?:2nd|3rd|4th|5th|6th|7th|8th)\s*season\b/i.test(candFull);

          if (targetFormat === 'TV' && isMovieCand) continue;
          if (targetFormat === 'MOVIE' && hasExplicitOtherSeasonInCand) continue;

          // Exact Romaji/English/Title Pinpoint Match check (bypasses brittle season heuristics!)
          var isExactPinpoint = false;
          for (var evi = 0; evi < normTargetVariants.length; evi++) {
            var ntVar = normTargetVariants[evi];
            if (ntVar && ntVar.length >= 2 && (candTitleNorm === ntVar || (candMetaNorm && candMetaNorm.indexOf(ntVar) === 0))) {
              isExactPinpoint = true;
              break;
            }
          }

          if (isExactPinpoint) {
            var exactScore = 10000;
            if (window.__TARGET_YEAR && candFull.indexOf(String(window.__TARGET_YEAR)) !== -1) {
              exactScore += 1500;
            }
            if (exactScore > bestScore) {
              bestScore = exactScore;
              chosenCand = cand;
            }
            continue;
          }

          // 2. Multi-Language Franchise title check
          if (allFranTokenLists.length > 0) {
            var hasFran = false;
            for (var fti = 0; fti < allFranTokenLists.length; fti++) {
              var tokens = allFranTokenLists[fti];
              if (tokens.some(function(t) { return candTitleNorm.indexOf(t) !== -1 || candUrlNorm.indexOf(t) !== -1; })) {
                hasFran = true;
                break;
              }
            }
            if (!hasFran) continue;
          }

          // 3. ZERO-TOLERANCE SEASON & PART FILTER
          var cSeason = extractSeasonNumber(cand.title, cand.url, targetSeason, targetIsFinal);
          if (targetFormat === 'TV') {
            if (cSeason !== targetSeason) {
              continue; // STRICT ZERO TOLERANCE: Any other season is completely disqualified!
            }

            // If target is Season 1 (not named, no distinct tokens), reject candidates with known sequel tokens (z, super, gt, daima, shippuuden)
            if (!window.__IS_NAMED_SEASON && targetSeason === 1) {
              var candToks = candFull.split(' ');
              var sequelTokens = ['z', 'gt', 'super', 'daima', 'kai', 'heroes', 'shippuuden', 'boruto', 'brotherhood', 'alicization'];
              var hasSequel = false;
              for (var sqi = 0; sqi < sequelTokens.length; sqi++) {
                if (candToks.indexOf(sequelTokens[sqi]) !== -1) {
                  hasSequel = true;
                  break;
                }
              }
              if (hasSequel) continue;
            }

            var cPart = extractPartNumber(cand.title, cand.url);
            if (targetPart > 1 && cPart !== targetPart) {
              continue; // STRICT ZERO TOLERANCE: Target is Part 2+, candidate is not!
            }
            if (targetPart === 1 && cPart > 1) {
              continue; // STRICT ZERO TOLERANCE: Target is Part 1, candidate is Part 2+!
            }
          }

          // 4. AniList Similarity Ranking + Final Season Bonus
          var isCandFinal = (candFull.indexOf('final') !== -1);
          var finalBonus = 0;
          if (targetIsFinal && isCandFinal) finalBonus = 500;
          else if (!targetIsFinal && isCandFinal) finalBonus = -300;

          var simScore = calcCandSimilarity(candTitleNorm, normTargetVariants);
          var currentCandScore = 2500 + Math.round(simScore * 1000) + finalBonus;

          if (currentCandScore > bestScore) {
            bestScore = currentCandScore;
            chosenCand = cand;
          }
        }

        // Otomatik İkinci Arama (Eğer Sezon/Kısım kartı genel aramada çıkmadıysa doğrudan hedefe özel arama yap)
        if (!chosenCand && (targetSeason > 1 || targetPart > 1 || targetIsFinal) && !window.__has_retried_season_search) {
          window.__has_retried_season_search = true;
          var retryBaseTitle = window.__TARGET_TITLE || window.__TARGET_TITLE_ROMAJI || window.__TARGET_TITLE_EN || '';
          var retryQuery = '';
          if (window.__IS_NAMED_SEASON) {
            retryQuery = window.__TARGET_FRANCHISE || retryBaseTitle;
          } else if (targetIsFinal && targetPart > 1) {
            retryQuery = retryBaseTitle + ' Final Sezon ' + targetPart + '. Kısım';
          } else if (targetPart > 1) {
            retryQuery = retryBaseTitle + ' ' + targetSeason + '. Sezon ' + targetPart + '. Kısım';
          } else if (targetIsFinal) {
            retryQuery = retryBaseTitle + ' Final Sezon';
          } else {
            retryQuery = retryBaseTitle + ' ' + targetSeason + '. Sezon';
          }
          log('🔄 [ARAMA YENİLENİYOR] Hedef sezon/kısım ilk sayfada çıkmadı, doğrudan aranıyor: ' + retryQuery, 'info');
          try {
            var origin = window.location.origin || 'https://www.tranimeizle.live';
            var retryUrl = origin + '/katalog?q=' + encodeURIComponent(retryQuery);
            window.location.replace(retryUrl);
            return;
          } catch(e) {}
        }

        var nowSearchTime = Date.now();
        if (!window.__last_candidates_sent || (nowSearchTime - window.__last_candidates_sent > 2500)) {
          window.__last_candidates_sent = nowSearchTime;
          if (chosenCand) {
            log('🔍 Arama sayfasında ' + pool.length + ' aday arasından Sezon ' + targetSeason + (targetPart > 1 ? ' (' + targetPart + '. Kısım)' : '') + ' için "' + chosenCand.title + '" seçildi!', 'info');
          } else if (!window.__season_not_found_logged) {
            window.__season_not_found_logged = true;
            log('⚠️ Arama sayfasında ' + pool.length + ' aday bulundu ancak Sezon ' + targetSeason + ' ile tam eşleşen aday yok!', 'warn');
          }
          if (!window.__candidates_sent_once || chosenCand) {
            window.__candidates_sent_once = true;
            postMsg({
              type: 'candidates_extracted',
              candidates: pool.map(function(c) { return { url: c.url, title: c.title }; }),
              chosen: chosenCand ? { url: chosenCand.url, title: chosenCand.title } : null,
              targetSeason: targetSeason,
              targetPart: targetPart
            });
          }
        }

        // DOĞRUDAN ANİME DETAY SAYFASINA GİT (YALNIZCA VE YALNIZCA DOĞRU SEZON BULUNDUYSA!)
        if (chosenCand) {
          var nowNav = Date.now();
          if (!window.__last_candidate_nav_time || (nowNav - window.__last_candidate_nav_time > 2000)) {
            window.__last_candidate_nav_time = nowNav;
            log('🎯 [OTOMATİK SEÇİM] Doğru Sezon ' + targetSeason + ' sayfasına gidiliyor: ' + chosenCand.title + ' ➔ ' + chosenCand.url, 'success');
            if (chosenCand.element) {
              try {
                chosenCand.element.click();
                var innerA = chosenCand.element.tagName === 'A' ? chosenCand.element : chosenCand.element.querySelector('a');
                if (innerA) innerA.click();
              } catch(e) {}
            }
            try {
              window.location.replace(chosenCand.url);
            } catch(e) {
              window.location.href = chosenCand.url;
            }
          }
        }
      }
      return;
    }

    // =========================================================================
    // 🎬 BÖLÜM 4: BÖLÜM İZLEME SAYFASI & VİDEO AKIŞI ÇÖZÜCÜ
    // (Yeni Nuxt tranimeizle.live API + Eski .youtube-wrapper, #sourceList, .fansubSelector)
    // =========================================================================
    var isEpisodeWatchPage = (
      path.indexOf('/anime/') === -1 &&
      path.indexOf('/katalog') === -1 &&
      path.indexOf('/arama') === -1 &&
      (
        path.indexOf('-bolum') !== -1 ||
        path.indexOf('/bolum/') !== -1 ||
        path.indexOf('bolum-izle') !== -1 ||
        !!document.querySelector('button[aria-label*="oynatıcısına geç"], button[aria-label*="çeviri grubuna geç"], .videoSource, #sourceList, .fansubSelector, #videoPlayer, .sourceBtn')
      )
    );

    if (isEpisodeWatchPage) {
      // 0. Yeni tranimeizle.live API Hızlı Akış Çözücü (/api/episode/{slug} -> /api/watch/{videoId})
      if (!window.__live_episode_api_tried && !window.__stream_resolved) {
        var epSlugClean = path.replace(/^\\/+|\\/+$/g, '');
        if (epSlugClean && epSlugClean.indexOf('/') === -1) {
          window.__live_episode_api_tried = true;
          fetch((window.location.origin || 'https://www.tranimeizle.live') + '/api/episode/' + encodeURIComponent(epSlugClean), { credentials: 'include' })
            .then(function(r) { return r.ok ? r.json() : null; })
            .then(function(epData) {
              if (!epData || !Array.isArray(epData.videos) || epData.videos.length === 0 || window.__stream_resolved) return;
              var prios = window.__FANSUB_PRIORITY || ['TRanimeizle', 'seicode', 'BabaPro Fansub'];
              var pickVideo = function(pred) {
                for (var pi = 0; pi < prios.length; pi++) {
                  var pN = normText(prios[pi]);
                  for (var vi = 0; vi < epData.videos.length; vi++) {
                    var v = epData.videos[vi];
                    var fN = normText(v.fansubName || '');
                    if (pred(v) && fN && (fN === pN || fN.indexOf(pN) !== -1 || pN.indexOf(fN) !== -1)) return v;
                  }
                }
                for (var vi2 = 0; vi2 < epData.videos.length; vi2++) {
                  if (pred(epData.videos[vi2])) return epData.videos[vi2];
                }
                return null;
              };
              var hlsVid = pickVideo(function(v) { return v && v.hls === true; }) ||
                           pickVideo(function(v) { return v && /aitr/i.test(v.providerName || ''); });
              if (hlsVid && hlsVid.id) {
                var allFs = [];
                for (var afi = 0; afi < epData.videos.length; afi++) {
                  var fn = epData.videos[afi] && epData.videos[afi].fansubName;
                  if (fn && allFs.indexOf(fn) === -1) allFs.push(fn);
                }
                window.__selectedFansubName = hlsVid.fansubName || null;
                var watchUrl = (window.location.origin || 'https://www.tranimeizle.live') + '/api/watch/' + hlsVid.id;
                log('🎯 [AitrVip API] Seçilen Fansub: "' + (hlsVid.fansubName || 'Bilinmiyor') + '" | Mevcut: [' + allFs.join(', ') + ']', 'success');
                window.__stream_resolved = true;
                postMsg({
                  type: 'resolved',
                  videoUrl: watchUrl,
                  fansub: hlsVid.fansubName || null,
                  sourceType: 'tranimeizle_live_hls'
                });
              }
            })
            .catch(function() {});
        }
      }

      // 1. Ağ İsteklerini (Fetch & XHR) Dinleme Kancası (Sayfa Ömründe 1 Kez Kurulur)
      if (!window.__network_stream_hooked) {
        window.__network_stream_hooked = true;

        function checkUrlForStream(rawUrl) {
          if (window.__stream_resolved) return;
          if (!rawUrl || typeof rawUrl !== 'string') return;

          // 1.0. Yeni tranimeizle.live /api/watch/{uuid} veya /w/{token}
          var watchApiMatch = rawUrl.match(/(https?:\\/\\/[^\\/"'\\s]+)?\\/api\\/watch\\/([a-zA-Z0-9_-]+)/i);
          if (watchApiMatch) {
            var wOrigin = watchApiMatch[1] || window.location.origin || 'https://www.tranimeizle.live';
            var wApiUrl = wOrigin + '/api/watch/' + watchApiMatch[2];
            log('🎯 [AitrVip] Watch API yakalandı: ' + wApiUrl, 'success');
            triggerResolvedStream(wApiUrl, 'tranimeizle_live_hls');
            return;
          }
          var wPathMatch = rawUrl.match(/(https?:\\/\\/[^\\/"'\\s]+)?(\\/w\\/[a-zA-Z0-9_-]{20,})(?:\\/v\\d)?/i);
          if (wPathMatch) {
            var wOrig = wPathMatch[1] || window.location.origin || 'https://www.tranimeizle.live';
            var fullWUrl = wOrig + wPathMatch[2];
            log('🎯 [AitrVip] HLS akışı yakalandı: ' + fullWUrl, 'success');
            triggerResolvedStream(fullWUrl, 'tranimeizle_live_hls');
            return;
          }

          // 1.1. AitrVip / Optraco Explorer URL: /explorer/UUID/HASH
          var expMatch = rawUrl.match(/(https?:\\/\\/[^\\/"'\\s]+)?\\/explorer\\/([a-zA-Z0-9_-]+)\\/([a-zA-Z0-9_-]+)[^\\s"']*/i);
          if (expMatch) {
            var origin = expMatch[1] || 'https://optraco.top';
            var uuid = expMatch[2];
            var hash = expMatch[3];
            var m3u8Url = origin + '/plateau/' + uuid + '/' + hash + '.m3u8';
            log('🎯 [AitrVip] Explorer akışı yakalandı! M3U8: ' + m3u8Url, 'success');
            triggerResolvedStream(m3u8Url, 'aitrvip');
            return;
          }

          // 1.2. Doğrudan M3U8 URL
          if (rawUrl.indexOf('.m3u8') !== -1 && rawUrl.indexOf('blob:') !== 0) {
            var m3u8Clean = rawUrl.split('"')[0].split("'")[0].split(' ')[0].trim();
            if (m3u8Clean.indexOf('http') === 0) {
              log('🎯 Doğrudan M3U8 yakalandı: ' + m3u8Clean, 'success');
              triggerResolvedStream(m3u8Clean, 'm3u8_direct');
              return;
            }
          }

          // 1.3. Sibnet MP4 URL: dv*.sibnet.ru/*/*.mp4
          if ((rawUrl.indexOf('sibnet.ru') !== -1 && rawUrl.indexOf('.mp4') !== -1) ||
              (rawUrl.indexOf('.mp4') !== -1 && (rawUrl.indexOf('dv') !== -1 || rawUrl.indexOf('sibnet') !== -1))) {
            var mp4Clean = rawUrl.split('"')[0].split("'")[0].split(' ')[0].trim();
            if (mp4Clean.indexOf('http') === 0) {
              log('🎯 [Sibnet] MP4 akışı yakalandı: ' + mp4Clean, 'success');
              triggerResolvedStream(mp4Clean, 'sibnet');
              return;
            }
          }
        }

        window.__checkUrlForStream = checkUrlForStream;

        // Monkeypatch window.fetch
        try {
          var _origFetch = window.fetch;
          window.fetch = function() {
            var arg0 = arguments[0];
            var reqUrl = (typeof arg0 === 'string') ? arg0 : (arg0 && arg0.url ? arg0.url : '');
            if (reqUrl) checkUrlForStream(reqUrl);

            return _origFetch.apply(this, arguments).then(function(response) {
              try {
                if (response && response.url) checkUrlForStream(response.url);
                if (response && !window.__stream_resolved && (reqUrl.indexOf('tranimeizle') !== -1 || reqUrl.indexOf('ajax') !== -1 || reqUrl.indexOf('source') !== -1 || reqUrl.indexOf('player') !== -1 || reqUrl.indexOf('explorer') !== -1)) {
                  response.clone().text().then(function(bodyText) {
                    if (bodyText) checkUrlForStream(bodyText);
                  }).catch(function() {});
                }
              } catch(e) {}
              return response;
            });
          };
        } catch(e) {}

        // Monkeypatch XMLHttpRequest
        try {
          var _origXhrOpen = XMLHttpRequest.prototype.open;
          var _origXhrSend = XMLHttpRequest.prototype.send;
          XMLHttpRequest.prototype.open = function(method, url) {
            this.__reqUrl = url;
            if (typeof url === 'string') checkUrlForStream(url);
            return _origXhrOpen.apply(this, arguments);
          };
          XMLHttpRequest.prototype.send = function() {
            var self = this;
            this.addEventListener('load', function() {
              try {
                if (self.responseURL) checkUrlForStream(self.responseURL);
                if (typeof self.responseText === 'string' && (self.responseText.indexOf('explorer') !== -1 || self.responseText.indexOf('.m3u8') !== -1 || self.responseText.indexOf('.mp4') !== -1)) {
                  checkUrlForStream(self.responseText);
                }
              } catch(e) {}
            });
            return _origXhrSend.apply(this, arguments);
          };
        } catch(e) {}
      }

      function triggerResolvedStream(videoUrl, sourceType) {
        if (window.__stream_resolved) return;
        window.__stream_resolved = true;

        var finalFansub = window.__selectedFansubName || null;
        if (!finalFansub) {
          var activeFansubEl = document.querySelector('.fansubSelector.active, .btn-default.fansubSelector[style*="background"], .playlist-title [data-fad]');
          if (activeFansubEl) {
            finalFansub = activeFansubEl.getAttribute('data-fad') || activeFansubEl.textContent.trim();
          }
        }

        log('🎉 Video akışı hazır: ' + (finalFansub ? ('Fansub: ' + finalFansub + ' | ') : '') + sourceType, 'success');
        postMsg({
          type: 'resolved',
          videoUrl: videoUrl,
          fansub: finalFansub,
          sourceType: sourceType || 'unknown'
        });
      }

      // 2. Reklam Perdesini & Engelleri Temizle
      try {
        var adOverlays = document.querySelectorAll('.df-ovrly-lnk-p1, [class*="ovrly"], .video-ad-container');
        for (var oi = 0; oi < adOverlays.length; oi++) {
          var oEl = adOverlays[oi];
          if (oEl && oEl.parentNode) {
            oEl.parentNode.removeChild(oEl);
          }
        }
      } catch(e) {}

      // 3. Mevcut DOM İçeriğini Tara (Iframe\\'ler, VideoPlayer, Scriptler)
      if (window.__checkUrlForStream) {
        var iframes = document.querySelectorAll('iframe');
        for (var ifi = 0; ifi < iframes.length; ifi++) {
          var ifr = iframes[ifi];
          var src = ifr.getAttribute('src') || ifr.src || ifr.getAttribute('data-src') || '';
          if (src) window.__checkUrlForStream(src);
        }

        var vpEl = document.getElementById('videoPlayer') || document.querySelector('.videoSource-video-player');
        if (vpEl && vpEl.innerHTML) {
          if (vpEl.innerHTML.indexOf('/explorer/') !== -1 || vpEl.innerHTML.indexOf('.m3u8') !== -1 || vpEl.innerHTML.indexOf('.mp4') !== -1) {
            window.__checkUrlForStream(vpEl.innerHTML);
          }
        }

        var vids = document.querySelectorAll('video');
        for (var vi = 0; vi < vids.length; vi++) {
          var vid = vids[vi];
          var vSrc = vid.currentSrc || vid.src || vid.getAttribute('src') || '';
          if (vSrc) window.__checkUrlForStream(vSrc);
        }
      }

      if (window.__stream_resolved) return;

      // 4. Fansub Seçimi (Ayarlardaki 3 Öncelik Sırasına Göre)
      var fansubSelectors = document.querySelectorAll('.fansubSelector, [data-fad]');
      if (fansubSelectors && fansubSelectors.length > 0 && !window.__fansub_clicked) {
        var priorities = window.__FANSUB_PRIORITY || ['TRanimeizle', 'seicode', 'BabaPro Fansub'];
        var targetFansubBtn = null;
        var chosenFsName = '';

        for (var p = 0; p < priorities.length; p++) {
          var pName = normText(priorities[p]);
          for (var f = 0; f < fansubSelectors.length; f++) {
            var fEl = fansubSelectors[f];
            var fName = normText(fEl.getAttribute('data-fad') || fEl.textContent || '');
            if (fName && (fName === pName || fName.indexOf(pName) !== -1 || pName.indexOf(fName) !== -1)) {
              targetFansubBtn = fEl;
              chosenFsName = fEl.getAttribute('data-fad') || fEl.textContent.trim();
              log('🎯 Fansub #' + (p + 1) + ' önceliği bulundu: ' + chosenFsName, 'info');
              break;
            }
          }
          if (targetFansubBtn) break;
        }

        if (!targetFansubBtn) {
          targetFansubBtn = document.querySelector('.fansubSelector.active') || fansubSelectors[0];
          chosenFsName = targetFansubBtn ? (targetFansubBtn.getAttribute('data-fad') || targetFansubBtn.textContent.trim()) : '';
          log('ℹ️ Öncelikli fansub bulunamadı, sitedeki varsayılan seçildi: ' + (chosenFsName || 'TRanimeizle'), 'info');
        }

        window.__selectedFansubName = chosenFsName;

        if (targetFansubBtn) {
          var hasActiveBg = targetFansubBtn.classList.contains('active') || (targetFansubBtn.getAttribute('style') || '').indexOf('#eb0254') !== -1;
          if (!hasActiveBg && !window.__fansub_clicked) {
            window.__fansub_clicked = true;
            log('👆 Fansub tıklanıyor: ' + chosenFsName, 'info');
            try {
              targetFansubBtn.click();
              if (window.jQuery) window.jQuery(targetFansubBtn).trigger('click');
            } catch(e) {}
          }
        }
      }

      // 5. Kaynak Seçimi (#sourceList .sourceBtn: AitrVip Öncelikli -> Sibnet Yedek)
      var sourceBtns = document.querySelectorAll('#sourceList li.sourceBtn, #sourceList li, .videoSource-items li');
      if (sourceBtns && sourceBtns.length > 0) {
        var aitrBtn = null;
        var sibnetBtn = null;

        for (var si = 0; si < sourceBtns.length; si++) {
          var sEl = sourceBtns[si];
          var sText = normText(sEl.textContent || sEl.innerText || '');
          if (sText.indexOf('aitrvip') !== -1 || sText.indexOf('aitr') !== -1) {
            if (!aitrBtn) aitrBtn = sEl;
          } else if (sText.indexOf('sibnet') !== -1) {
            if (!sibnetBtn) sibnetBtn = sEl;
          }
        }

        var targetSourceBtn = aitrBtn || sibnetBtn;
        var targetSourceName = aitrBtn ? 'AitrVip' : (sibnetBtn ? 'Sibnet' : '');

        if (targetSourceBtn && !window.__source_clicked) {
          window.__source_clicked = true;
          window.__active_source_type = aitrBtn ? 'aitrvip' : 'sibnet';
          log('🎬 Öncelikli kaynak seçiliyor: ' + targetSourceName, 'info');
          try {
            targetSourceBtn.click();
            if (window.jQuery) window.jQuery(targetSourceBtn).trigger('click');
          } catch(e) {}
        }
      }

      // 6. Sibnet Oynatıcı Play Tetikleyicisi
      if (window.__active_source_type === 'sibnet' || document.querySelector('iframe[src*="sibnet"]')) {
        var playBtn = document.querySelector('.vjs-big-play-button, .vjs-play-control, .vjs-poster, #videoPlayer video, video');
        if (playBtn && !window.__sibnet_play_clicked) {
          window.__sibnet_play_clicked = true;
          log('▶️ Sibnet oynatıcı başlatılıyor...', 'info');
          try {
            playBtn.click();
            if (playBtn.play) playBtn.play();
          } catch(e) {}
        }
      }

      return;
    }

    // =========================================================================
    // 📺 BÖLÜM 3: ANİME DETAY SAYFASI & ÇOKLU SAYFALAMA / BÖLÜM ÇIKARICI
    // =========================================================================
    var isAnimeDetailPage = (
      path.indexOf('/katalog') === -1 &&
      path.indexOf('/arama') === -1 &&
      (
        path.indexOf('/anime/') !== -1 ||
        path.indexOf('-izle') !== -1 ||
        !!document.querySelector('a.ep-tile[data-slug], a.ep-card[data-slug], a[data-slug], .animeDetail-items, .episode-li, .playlist-title, #episodes, .flx-block[data-href*="bolum"], a[href*="-bolum"]')
      )
    );

    if (isAnimeDetailPage && !isEpisodeWatchPage) {
      window.__all_extracted_episodes = window.__all_extracted_episodes || {};
      var targetFormat = window.__TARGET_FORMAT || 'TV';

      // 0. Yeni tranimeizle.live JSON API: /api/anime/{slug}/episodes?limit=3000 (Tek seferde 100% gerçek slug listesi!)
      var detailSlugMatch = path.match(/\\/anime\\/([^\\/?#]+)/i);
      if (detailSlugMatch && detailSlugMatch[1] && !window.__api_episodes_fetched) {
        window.__api_episodes_fetched = true;
        var animeSlug = detailSlugMatch[1];
        fetch((window.location.origin || 'https://www.tranimeizle.live') + '/api/anime/' + encodeURIComponent(animeSlug) + '/episodes?limit=3000', { credentials: 'include' })
          .then(function(r) { return r.ok ? r.json() : null; })
          .then(function(json) {
            var apiItems = (json && Array.isArray(json.items)) ? json.items : (Array.isArray(json) ? json : []);
            if (apiItems.length > 0) {
              window.__api_episodes_loaded = true;
              var orig = window.location.origin || 'https://www.tranimeizle.live';
              var parsedApiEps = [];
              for (var ai = 0; ai < apiItems.length; ai++) {
                var it = apiItems[ai];
                if (!it || !it.slug) continue;
                var n = parseInt(it.number, 10);
                if (isNaN(n) || n <= 0) continue;
                var lSlug = String(it.slug).toLowerCase();
                if (lSlug.indexOf('ozel-bolum') !== -1 || /[-_](?:ova|oad|ona|sp)[-_]/i.test(lSlug)) continue;
                var epUrl = orig + '/' + String(it.slug).replace(/^\\/+/, '');
                var epThumb = it.thumbnailUrl ? (it.thumbnailUrl.indexOf('http') === 0 ? it.thumbnailUrl : orig + (it.thumbnailUrl.indexOf('/') === 0 ? '' : '/') + it.thumbnailUrl) : '';
                var epTitle = (it.naming && (it.naming.titleEn || it.naming.titleRomaji)) || it.title || (n + '. Bölüm');
                var epItem = {
                  number: n,
                  title: epTitle,
                  url: epUrl,
                  slug: it.slug,
                  thumbnail: epThumb,
                  release_date: '',
                  fromApi: true
                };
                window.__all_extracted_episodes[n] = epItem;
                parsedApiEps.push(epItem);
              }
              parsedApiEps.sort(function(x, y) { return x.number - y.number; });
              if (parsedApiEps.length > 0) {
                window.__episodes_sent_url = window.location.href;
                window.__episodes_sent_count = parsedApiEps.length;
                window.__episodes_sent = true;
                log('🎉 API üzerinden ' + parsedApiEps.length + ' adet gerçek bölüm çıkarıldı!', 'success');
                postMsg({
                  type: 'episodes_extracted',
                  episodes: parsedApiEps.slice(0, window.__SCRAPE_BATCH_LIMIT || 50),
                  allEpisodes: parsedApiEps,
                  count: Math.min(parsedApiEps.length, window.__SCRAPE_BATCH_LIMIT || 50),
                  total: parsedApiEps.length,
                  url: window.location.href,
                  fromApi: true
                });
              }
            }
          })
          .catch(function() {});
      }

      if (window.__api_episodes_loaded) return;

      // 1. DOM Üzerindeki Görünür Bölümleri Çıkar (Yeni Nuxt .ep-tile / .ep-card + eski .animeDetail-items)
      var items = document.querySelectorAll(
        'a.ep-tile[data-slug], a.ep-card[data-slug], a[data-slug], ' +
        '.animeDetail-items li, .episode-li, li.episodeBtn, li[data-slug], ' +
        '.flx-block[data-href], .flx-block a, a[href*="-bolum"], a[href*="/bolum/"], ' +
        '.episodes li, .episodes a, #episodes li, #episodes a, .playlist li, .playlist a'
      );
      if (!items || items.length === 0) {
        var detailContainer = document.querySelector('.animeDetail-items, #episodes, .episodes, .playlist');
        if (detailContainer) {
          items = detailContainer.querySelectorAll('ol li, ul li, li, a');
        }
      }

      for (var i = 0; i < items.length; i++) {
        var el = items[i];
        var a = el.tagName === 'A' ? el : el.querySelector('a');
        var rawHref = '';
        var dataSlugAttr = el.getAttribute('data-slug') || (a ? a.getAttribute('data-slug') : '');
        if (dataSlugAttr) {
          rawHref = dataSlugAttr.indexOf('/') === 0 ? dataSlugAttr : ('/' + dataSlugAttr);
        } else if (a) {
          rawHref = a.getAttribute('href') || a.href || '';
        } else {
          var slug = el.getAttribute('data-href');
          if (slug) {
            rawHref = slug.indexOf('/') === 0 ? slug : ('/' + slug);
          }
        }

        if (!rawHref) continue;
        var fullHref = rawHref.indexOf('http') === 0 ? rawHref : (window.location.origin || 'https://www.tranimeizle.live') + (rawHref.indexOf('/') === 0 ? '' : '/') + rawHref;
        if (fullHref.indexOf('/kategori') !== -1 || fullHref.indexOf('/arama') !== -1 || fullHref.indexOf('/katalog') !== -1 || fullHref.indexOf('/tag') !== -1) continue;

        var isMovieLink = fullHref.indexOf('filmi-izle') !== -1 ||
                          fullHref.indexOf('film-izle') !== -1 ||
                          fullHref.indexOf('movie-izle') !== -1 ||
                          fullHref.indexOf('tek-parca') !== -1 ||
                          fullHref.indexOf('-filmi') !== -1;
        var isBolumLink = Boolean(dataSlugAttr) || fullHref.indexOf('-bolum') !== -1 || fullHref.indexOf('/bolum/') !== -1 || fullHref.indexOf('bolum') !== -1;
        if (!isBolumLink && !isMovieLink) continue;

        var titleEl = el.querySelector('.ep-title, .etitle span, p.title span, .title span, .etitle, p.title, .title, h4, span') || (a ? a.querySelector('.ep-title, .etitle span, p.title span, .title span, .etitle, p.title, .title, h4, span') : null);
        var imgEl = el.querySelector('.ep-thumb img, .imgContainer img, img.thumb, img') || (a ? a.querySelector('.ep-thumb img, .imgContainer img, img.thumb, img') : null);
        var dateEl = el.querySelector('.ep-aired, .etitle small.author, p.title small.author, small.author, .author') || (a ? a.querySelector('.ep-aired, .etitle small.author, p.title small.author, small.author, .author') : null);

        var epTitle = (el.getAttribute('title') || (titleEl ? (titleEl.textContent || '').trim() : (a ? (a.textContent || '').trim() : (el.textContent || '').trim()))).trim();
        var epThumb = imgEl ? (imgEl.getAttribute('src') || imgEl.src || '') : '';
        var epDate = dateEl ? (dateEl.textContent || '').replace(/\\s+/g, ' ').trim() : '';

        // SADECE NOKTA (.), BOŞLUK, VEYA GEÇERSİZ / BUTON METİNLERİNİ KESİNLİKLE FİLTRELE
        if (!epTitle || epTitle === '.' || /^[.\\s,;:!?•·…\\-_]+$/.test(epTitle) || epTitle.length < 2) {
          epTitle = '';
        }

        var lowerTitle = epTitle.toLowerCase();
        var lowerFullHref = fullHref.toLowerCase();
        if (
          lowerTitle === 'hemen izle' ||
          lowerTitle === 'ilk bölüm' ||
          lowerTitle === 'ilk bolum' ||
          lowerTitle === 'fragman' ||
          lowerTitle === 'tanıtım' ||
          lowerTitle.indexOf('özel') !== -1 ||
          lowerTitle.indexOf('ozel') !== -1 ||
          lowerTitle.indexOf('özet') !== -1 ||
          /\\b(?:ova|oad|ona|sp|special|specials|recap)\\b/i.test(lowerTitle) ||
          lowerFullHref.indexOf('ozel-bolum') !== -1 ||
          lowerFullHref.indexOf('special') !== -1 ||
          /[-_](?:ova|oad|ona|sp|recap)[-_]/i.test(lowerFullHref)
        ) {
          continue;
        }

        var epNumEl = el.querySelector('.ep-num, span');
        var epNumText = epNumEl ? (epNumEl.textContent || '').trim() : '';
        var epMatch = fullHref.match(/[-_](\\d+)[-_]bolum/i) ||
                      fullHref.match(/bolum[-_](\\d+)/i) ||
                      fullHref.match(/[-_](\\d+)-bolum-izle/i) ||
                      epTitle.match(/(\\d+)\\.\\s*Bölüm/i) ||
                      epTitle.match(/Bölüm\\s*(\\d+)/i) ||
                      (/^\\d+$/.test(epNumText) ? [epNumText, epNumText] : null);
        var epNum = epMatch ? parseInt(epMatch[1], 10) : (isMovieLink || targetFormat === 'MOVIE' ? 1 : null);
        if (!epNum || isNaN(epNum) || epNum <= 0) continue;

        if (!epTitle && epNum === 1 && (isMovieLink || targetFormat === 'MOVIE')) {
          epTitle = 'Film';
        }

        var epObj = {
          number: epNum,
          title: epTitle || (epNum + '. Bölüm'),
          url: fullHref,
          thumbnail: epThumb,
          release_date: epDate
        };

        if (window.__all_extracted_episodes[epNum]) {
          var existing = window.__all_extracted_episodes[epNum];
          var newHasThumb = Boolean(epThumb);
          var oldHasThumb = Boolean(existing.thumbnail);
          var newTitleLen = (epObj.title || '').length;
          var oldTitleLen = (existing.title || '').length;
          if ((!oldHasThumb && newHasThumb) || (newTitleLen > oldTitleLen)) {
            window.__all_extracted_episodes[epNum] = epObj;
          }
        } else {
          window.__all_extracted_episodes[epNum] = epObj;
        }
      }

      // 1.5. Tek Bölümlük Film Fallback: Eğer hiç bölüm bulunamadıysa ve video player veya film formatı varsa (Özel bölümler kesinlikle hariç!)
      var extractedCount = Object.keys(window.__all_extracted_episodes).length;
      var curTitleLow = (document.title || '').toLowerCase();
      var isPageSpecial = curTitleLow.indexOf('özel') !== -1 ||
                          curTitleLow.indexOf('ozel') !== -1 ||
                          curTitleLow.indexOf('special') !== -1 ||
                          curTitleLow.indexOf('özet') !== -1 ||
                          /\\b(?:ova|oad|ona|sp)\\b/i.test(curTitleLow) ||
                          href.indexOf('special') !== -1 ||
                          href.indexOf('ozel') !== -1;
      if (!isPageSpecial && extractedCount === 0 && (targetFormat === 'MOVIE' || (window.__TARGET_TOTAL_EPISODES === 1) || href.indexOf('film') !== -1)) {
        var playerEl = document.querySelector('.animeDetail-video-player, #video-player, iframe[src*="explorer"], iframe[src*="sibnet"], iframe');
        var pageTitleEl = document.querySelector('.playlist-title h1, h1, .anime-title');
        if (playerEl || targetFormat === 'MOVIE') {
          var fTitle = pageTitleEl ? (pageTitleEl.textContent || '').trim() : (window.__TARGET_TITLE || 'Film');
          var posterEl = document.querySelector('.poster img, img.poster');
          var fThumb = posterEl ? (posterEl.getAttribute('src') || posterEl.src || '') : '';
          window.__all_extracted_episodes[1] = {
            number: 1,
            title: fTitle || 'Film',
            url: window.location.href,
            thumbnail: fThumb,
            release_date: ''
          };
        }
      }

      // 2. Toplam Beklenen Bölüm Sayısını Belirle
      var totalEl = document.querySelector('.animeDetail-desc span, .animeDetail-desc, .playlist-title p');
      var totalMatch = totalEl ? (totalEl.textContent || '').match(/(\\d+)/) : null;
      var pageTotal = totalMatch ? parseInt(totalMatch[1], 10) : 0;
      var targetTotal = Math.max(pageTotal, window.__TARGET_TOTAL_EPISODES || 0);

      // 3. Aralık / Sekme Butonlarını Sırayla Tıkla (1-12, 13-24, 11-20, 21-25 vb.)
      window.__clicked_range_tabs = window.__clicked_range_tabs || {};
      var tabBtns = document.querySelectorAll(
        '.episode-range button, .episode-range a, [data-range], [data-part], ' +
        '.range-btn, .episode-tabs button, .episode-tabs a, .nav-tabs li a, ' +
        'ul.pagination li a, .pagination a, .page-link, button[data-page], .tab-btn'
      );
      for (var ti = 0; ti < tabBtns.length; ti++) {
        var tBtn = tabBtns[ti];
        var tText = (tBtn.textContent || '').trim();
        var tKey = tText + '_' + (tBtn.getAttribute('data-range') || tBtn.getAttribute('data-page') || tBtn.getAttribute('href') || ti);
        if ((/^\\d+[\\s\\-_]+\\d+$/.test(tText) || /^\\d+$/.test(tText)) && !window.__clicked_range_tabs[tKey]) {
          window.__clicked_range_tabs[tKey] = true;
          try {
            tBtn.click();
            if (window.jQuery) window.jQuery(tBtn).trigger('click');
          } catch(e) {}
        }
      }

      // 4. Sayfalama Linklerini Oturum İçi fetch() ile Çek (.pagination, ?sayfa=2 vb.)
      window.__fetched_pagination_urls = window.__fetched_pagination_urls || {};
      var batchLimit = window.__SCRAPE_BATCH_LIMIT || 50;
      var pageAnchors = document.querySelectorAll('ul.pagination li a, .pagination a, .page-link, a[href*="sayfa="], a[href*="page="]');
      for (var pi = 0; pi < pageAnchors.length; pi++) {
        if (Object.keys(window.__all_extracted_episodes).length >= batchLimit) break;
        var pA = pageAnchors[pi];
        var pHref = pA.getAttribute('href') || pA.href || '';
        if (pHref && pHref.indexOf('http') !== 0) {
          pHref = (window.location.origin || '') + (pHref.indexOf('/') === 0 ? '' : '/') + pHref;
        }
        if (pHref && !window.__fetched_pagination_urls[pHref] && pHref !== window.location.href) {
          window.__fetched_pagination_urls[pHref] = true;
          fetch(pHref, { credentials: 'include' })
            .then(function(r) { return r.text(); })
            .then(function(pgHtml) {
              var liRe = /<li([^>]*)>([\\s\\S]*?)<\\/li>/gi;
              var m;
              while ((m = liRe.exec(pgHtml)) !== null) {
                var lAttrs = m[1];
                var lContent = m[2];
                var sM = lAttrs.match(/data-slug=["']([^"']+)["']/i) || lContent.match(/data-slug=["']([^"']+)["']/i);
                var aM = lContent.match(/<a[^>]+href=["']([^"']+)["']/i);
                var h = aM ? aM[1].trim() : (sM ? sM[1].trim() : '');
                if (!h) continue;
                if (h.indexOf('/') === 0) h = (window.location.origin || '') + h;
                var numM = h.match(/[-_](\\d+)[-_]bolum/i) || lContent.match(/(\\d+)\\.\\s*Bölüm/i);
                if (!numM) continue;
                var n = parseInt(numM[1], 10);
                if (isNaN(n) || n <= 0) continue;
                var tM = lContent.match(/<span>([^<]+)<\\/span>/i) || lContent.match(/alt=["']([^"']+)["']/i);
                var imM = lContent.match(/<img[^>]+src=["']([^"']+)["']/i);
                var t = tM ? tM[1].trim() : (n + '. Bölüm');
                var th = imM ? imM[1].trim() : '';
                if (!window.__all_extracted_episodes[n]) {
                  window.__all_extracted_episodes[n] = {
                    number: n,
                    title: t,
                    url: h,
                    thumbnail: th,
                    release_date: ''
                  };
                }
              }
            })
            .catch(function() {});
        }
      }

      // 5. Akıllı Örüntü Tamamlama (batchLimit veya targetTotal'a kadar olan yayınlanmış bölümleri tamamla)
      var currentCount = Object.keys(window.__all_extracted_episodes).length;
      var effectiveMax = targetTotal > 0 ? Math.min(targetTotal, batchLimit) : batchLimit;
      if (effectiveMax > currentCount && currentCount > 0) {
        var sampleEp = null;
        for (var k in window.__all_extracted_episodes) {
          var candEp = window.__all_extracted_episodes[k];
          if (candEp && candEp.url && candEp.url.match(/[-_](\\d+)[-_]bolum/i)) {
            sampleEp = candEp;
            break;
          }
        }
        if (sampleEp) {
          var uMatch = sampleEp.url.match(/^(https?:\\/\\/[^\\/]+.*\\/|.*?)([a-zA-Z0-9_-]+[-_])(\\d+)([-_]bolum(?:-izle)?.*)$/i) ||
                       sampleEp.url.match(/^(.*\\/)([a-zA-Z0-9_-]+[-_])(\\d+)([-_]bolum.*)$/i) ||
                       sampleEp.url.match(/^(.*[-_])(\\d+)([-_]bolum.*)$/i);
          if (uMatch) {
            var fullPfx = uMatch[1] + (uMatch[2] || '');
            var sfx = uMatch[4] || uMatch[3];
            var tPfx = window.__TARGET_TITLE ? (window.__TARGET_TITLE + ' ') : '';
            var tSfx = '. Bölüm';
            if (sampleEp.title) {
              var tMat = sampleEp.title.match(/^(.*?)(\\d+)(\\.?\\s*Bölüm.*)$/i);
              if (tMat) { tPfx = tMat[1]; tSfx = tMat[3]; }
            }
            var smpThumb = sampleEp.thumbnail || '';
            for (var fillN = 1; fillN <= effectiveMax; fillN++) {
              if (!window.__all_extracted_episodes[fillN]) {
                window.__all_extracted_episodes[fillN] = {
                  number: fillN,
                  title: tPfx ? (tPfx + fillN + tSfx) : (fillN + '. Bölüm'),
                  url: fullPfx + fillN + sfx,
                  thumbnail: smpThumb,
                  release_date: ''
                };
              }
            }
          }
        }
      }

      // 6. Bölüm Listesini Topla ve Sırala
      var eps = [];
      for (var numKey in window.__all_extracted_episodes) {
        if (window.__all_extracted_episodes.hasOwnProperty(numKey)) {
          var itemEp = window.__all_extracted_episodes[numKey];
          eps.push(itemEp);
        }
      }

      var pageHref = window.location.href || href || '';
      if (eps.length > 0 && (!window.__episodes_sent_url || window.__episodes_sent_url !== pageHref || window.__episodes_sent_count !== eps.length)) {
        window.__episodes_sent_url = pageHref;
        window.__episodes_sent_count = eps.length;
        window.__episodes_sent = true;
        eps.sort(function(x, y) { return x.number - y.number; });
        var batchEps = eps.slice(0, batchLimit);
        log('🎉 Sayfadan ' + batchEps.length + ' adet bölüm başarıyla çıkarıldı!', 'success');
        postMsg({
          type: 'episodes_extracted',
          episodes: batchEps,
          count: batchEps.length,
          total: targetTotal || eps.length,
          url: pageHref
        });
      }
    }

  } catch(outerErr) {
    try {
      if (window.ReactNativeWebView && window.ReactNativeWebView.postMessage) {
        window.ReactNativeWebView.postMessage(JSON.stringify({
          type: 'log',
          message: 'Heartbeat Hatası: ' + outerErr.message
        }));
      }
    } catch(e) {}
  }
})();
true;
`;

export const challengeHeartbeatJs = `${clientResourceBlockerJs}\n${coreChallengeHeartbeatJs}`;
