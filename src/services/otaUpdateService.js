import { Platform } from 'react-native';

let Updates = null;
try {
  Updates = require('expo-updates');
} catch {
  Updates = null;
}

/**
 * Returns true when running in a standalone/release native build with expo-updates enabled.
 * In Expo Go, Web, or __DEV__ Metro builds, expo-updates remote checks are disabled.
 */
export function isOtaSupported() {
  if (Platform.OS === 'web') return false;
  if (typeof __DEV__ !== 'undefined' && __DEV__) return false;
  return Boolean(Updates && Updates.isEnabled);
}

/**
 * Returns minimal runtime metadata about the currently running OTA bundle.
 */
export function getOtaMeta() {
  if (!Updates) {
    return {
      isEnabled: false,
      channel: null,
      runtimeVersion: null,
      updateId: null,
      isEmbeddedLaunch: true,
    };
  }
  return {
    isEnabled: Boolean(Updates.isEnabled),
    channel: Updates.channel || null,
    runtimeVersion: Updates.runtimeVersion || null,
    updateId: Updates.updateId || null,
    isEmbeddedLaunch: Updates.isEmbeddedLaunch !== false,
  };
}

/**
 * Checks the configured Expo Updates server for a new JS/asset bundle and downloads it.
 */
export async function checkAndFetchOtaUpdate() {
  if (!isOtaSupported()) {
    return { supported: false, available: false, downloaded: false };
  }

  try {
    const check = await Updates.checkForUpdateAsync();
    if (!check?.isAvailable) {
      return { supported: true, available: false, downloaded: false };
    }

    const fetched = await Updates.fetchUpdateAsync();
    return {
      supported: true,
      available: true,
      downloaded: Boolean(fetched?.isNew),
      manifest: fetched?.manifest || check.manifest || null,
    };
  } catch (error) {
    console.warn('[OTA] Update check/fetch error:', error?.message || error);
    return {
      supported: true,
      available: false,
      downloaded: false,
      error: error?.message || 'Güncelleme kontrol edilemedi.',
    };
  }
}

/**
 * Reloads the app immediately to apply a downloaded OTA update.
 */
export async function applyDownloadedOtaUpdate() {
  if (!Updates || typeof Updates.reloadAsync !== 'function') return false;
  try {
    await Updates.reloadAsync();
    return true;
  } catch (error) {
    console.warn('[OTA] Reload error:', error?.message || error);
    return false;
  }
}
