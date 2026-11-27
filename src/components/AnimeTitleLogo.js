import React, { useState, useEffect } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Image } from 'expo-image';
import { fetchAnimeArtwork, getCachedAnimeArtwork } from '../services/animeLogoService';
import { COLORS, FONT_WEIGHTS } from '../constants/theme';

// Persist measured natural aspect ratios in memory so recycled cards render at exact size immediately
const naturalSizeCache = new Map();

/**
 * Renders the anime's official transparent title logo PNG when available,
 * dynamically boosting small/thin logos to fill the visual frame cleanly,
 * and seamlessly falling back to crisp minimalist typography otherwise.
 */
export default function AnimeTitleLogo({
  anilistId,
  title,
  maxWidth = 260,
  maxHeight = 84,
  minVisualHeight = 0,
  align = 'left',
  verticalAlign = 'bottom',
  textStyle,
  containerStyle,
  numberOfLines = 2,
}) {
  const cachedInitial = getCachedAnimeArtwork(anilistId);
  const [logoUrl, setLogoUrl] = useState(() => cachedInitial?.logoUrl || null);
  const [logoFailed, setLogoFailed] = useState(false);
  const [naturalSize, setNaturalSize] = useState(() =>
    cachedInitial?.logoUrl ? naturalSizeCache.get(cachedInitial.logoUrl) || null : null
  );

  useEffect(() => {
    let active = true;
    setLogoFailed(false);

    if (!anilistId) {
      setLogoUrl(null);
      setNaturalSize(null);
      return;
    }

    const syncCached = getCachedAnimeArtwork(anilistId);
    if (syncCached) {
      const nextUrl = syncCached.logoUrl || null;
      setLogoUrl(nextUrl);
      setNaturalSize(nextUrl ? naturalSizeCache.get(nextUrl) || null : null);
      return;
    }

    setLogoUrl(null);
    setNaturalSize(null);

    fetchAnimeArtwork(anilistId)
      .then((art) => {
        if (!active) return;
        const nextUrl = art?.logoUrl || null;
        if (nextUrl) {
          setLogoUrl(nextUrl);
          setNaturalSize(naturalSizeCache.get(nextUrl) || null);
        }
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, [anilistId]);

  const showLogo = Boolean(logoUrl && !logoFailed);

  if (showLogo) {
    let renderWidth = maxWidth;
    let renderHeight = maxHeight;

    if (naturalSize && naturalSize.width > 0 && naturalSize.height > 0) {
      const ratio = naturalSize.width / naturalSize.height;
      if (maxWidth / maxHeight > ratio) {
        renderHeight = maxHeight;
        renderWidth = Math.min(maxWidth, renderHeight * ratio);
      } else {
        renderWidth = maxWidth;
        renderHeight = renderWidth / ratio;
      }

      if (minVisualHeight > 0 && renderHeight < minVisualHeight) {
        const boostedHeight = Math.min(maxHeight, minVisualHeight);
        const boostedWidth = Math.min(maxWidth * 1.12, boostedHeight * ratio);
        renderWidth = boostedWidth;
        renderHeight = boostedWidth / ratio;
      }
    }

    renderWidth = Math.max(24, Math.round(renderWidth));
    renderHeight = Math.max(18, Math.round(renderHeight));

    const justifyContent =
      verticalAlign === 'center'
        ? 'center'
        : verticalAlign === 'top'
          ? 'flex-start'
          : 'flex-end';

    const contentPos =
      align === 'center'
        ? verticalAlign === 'center'
          ? 'center'
          : 'center bottom'
        : verticalAlign === 'center'
          ? 'left center'
          : 'left bottom';

    const boxHeight =
      verticalAlign === 'center'
        ? maxHeight
        : Math.max(renderHeight, Math.min(maxHeight, minVisualHeight || renderHeight));

    return (
      <View
        collapsable={false}
        style={[
          styles.logoWrapper,
          {
            alignItems: align === 'center' ? 'center' : 'flex-start',
            justifyContent,
            height: boxHeight,
            width: '100%',
          },
          containerStyle,
        ]}
      >
        <Image
          source={{ uri: logoUrl }}
          recyclingKey={logoUrl}
          cachePolicy="memory-disk"
          style={{
            width: renderWidth,
            height: renderHeight,
          }}
          contentFit="contain"
          contentPosition={contentPos}
          transition={0}
          onLoad={(e) => {
            const w = e?.source?.width || 0;
            const h = e?.source?.height || 0;
            if (w > 0 && h > 0) {
              const sizeObj = { width: w, height: h };
              naturalSizeCache.set(logoUrl, sizeObj);
              setNaturalSize((prev) =>
                prev && prev.width === w && prev.height === h ? prev : sizeObj
              );
            }
          }}
          onError={() => setLogoFailed(true)}
        />
      </View>
    );
  }

  return (
    <View
      collapsable={false}
      style={[
        styles.fallbackWrapper,
        {
          alignItems: align === 'center' ? 'center' : 'flex-start',
          justifyContent: verticalAlign === 'center' ? 'center' : 'flex-end',
          width: '100%',
        },
        containerStyle,
      ]}
    >
      <Text
        style={[
          styles.fallbackTitle,
          align === 'center' && { textAlign: 'center' },
          textStyle,
        ]}
        numberOfLines={numberOfLines}
      >
        {title || ''}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  logoWrapper: {
    marginBottom: 6,
  },
  fallbackWrapper: {
    marginBottom: 4,
  },
  fallbackTitle: {
    color: COLORS.textPrimary,
    fontSize: 28,
    fontWeight: FONT_WEIGHTS.heavy,
    letterSpacing: -0.6,
    lineHeight: 33,
  },
});
