import React, { useEffect, useRef } from 'react';
import { Animated, StyleSheet, Platform } from 'react-native';

let useVideoPlayer = null;
let VideoView = null;
let useEventListener = null;

if (Platform.OS !== 'web') {
  try {
    const expoVideo = require('expo-video');
    const expoCore = require('expo');
    useVideoPlayer = expoVideo.useVideoPlayer;
    VideoView = expoVideo.VideoView;
    useEventListener = expoCore.useEventListener;
  } catch (err) {
    console.warn('[IntroOverlay] expo-video unavailable:', err?.message);
  }
}

const INTRO_SOURCE = require('../../assets/clofthel-intro.mp4');

function NativeIntroPlayer({ onReleaseMain, onComplete }) {
  const fadeAnim = useRef(new Animated.Value(1)).current;
  const finishedRef = useRef(false);

  const finishIntro = () => {
    if (finishedRef.current) return;
    finishedRef.current = true;
    try {
      player.pause();
    } catch {}
    // Start the already-buffered anime immediately underneath before cross-fading out
    onReleaseMain?.();
    Animated.timing(fadeAnim, {
      toValue: 0,
      duration: 240,
      useNativeDriver: true,
    }).start(() => {
      onComplete?.();
    });
  };

  const player = useVideoPlayer(INTRO_SOURCE, (p) => {
    p.loop = false;
    p.muted = false;
    p.play();
  });

  useEventListener(player, 'playToEnd', () => {
    finishIntro();
  });

  useEventListener(player, 'statusChange', ({ status }) => {
    if (status === 'error') {
      finishIntro();
    }
  });

  // Safety fallback in case playToEnd is missed on a device codec
  useEffect(() => {
    const fallbackTimer = setTimeout(() => {
      finishIntro();
    }, 10000);
    return () => clearTimeout(fallbackTimer);
  }, []);

  return (
    <Animated.View
      pointerEvents="none"
      style={[StyleSheet.absoluteFill, styles.overlay, { opacity: fadeAnim }]}
    >
      <VideoView
        player={player}
        style={StyleSheet.absoluteFill}
        nativeControls={false}
        allowsFullscreen={false}
        allowsPictureInPicture={false}
        contentFit="cover"
      />
    </Animated.View>
  );
}

export default function IntroOverlay({ visible, onReleaseMain, onComplete }) {
  useEffect(() => {
    if (visible && (!useVideoPlayer || !VideoView || !useEventListener)) {
      onReleaseMain?.();
      onComplete?.();
    }
  }, [visible]);

  if (!visible || !useVideoPlayer || !VideoView || !useEventListener) {
    return null;
  }

  return (
    <NativeIntroPlayer
      onReleaseMain={onReleaseMain}
      onComplete={onComplete}
    />
  );
}

const styles = StyleSheet.create({
  overlay: {
    backgroundColor: '#000',
    zIndex: 45,
  },
});
