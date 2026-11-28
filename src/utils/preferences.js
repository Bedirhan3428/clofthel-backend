import AsyncStorage from '@react-native-async-storage/async-storage';
import { getPlayerPreferencesApi, savePlayerPreferencesApi } from '../services/api';

const PREFERENCES_KEY = '@clofthel_player_preferences';

export const DEFAULT_PREFERENCES = {
  doubleTapEnabled: true,
  swipeSeekEnabled: true,
  skipInterval: 10,
  buttonSize: 'medium',
  defaultSpeed: 1.0,
  clarityMode: 'off',
  autoSkipIntro: false,
  autoNextEpisode: true,
  defaultAspectMode: 'contain', // 'contain' | 'cover'
  fansubPriority: ['TRanimeizle', 'seicode', 'BabaPro Fansub'],
};

function normalizePreferences(raw) {
  const merged = { ...DEFAULT_PREFERENCES, ...(raw || {}) };
  if (merged.clarityMode === '2k-ai') {
    merged.clarityMode = 'ai-native';
  }
  return merged;
}

export const getPlayerPreferences = async () => {
  try {
    const value = await AsyncStorage.getItem(PREFERENCES_KEY);
    if (value !== null) {
      return normalizePreferences(JSON.parse(value));
    }
  } catch (error) {
    console.warn('Error reading player preferences:', error);
  }
  return DEFAULT_PREFERENCES;
};

export const savePlayerPreferences = async (preferences, { syncServer = true } = {}) => {
  try {
    const merged = normalizePreferences(preferences);
    await AsyncStorage.setItem(PREFERENCES_KEY, JSON.stringify(merged));
    if (syncServer) {
      savePlayerPreferencesApi(merged).catch(() => {});
    }
  } catch (error) {
    console.warn('Error saving player preferences:', error);
  }
};

/**
 * Syncs player preferences with backend on login/app startup.
 * Pulls server settings if available; otherwise uploads existing local settings to server.
 */
export const syncPlayerPreferencesFromServer = async () => {
  try {
    const [localPrefs, serverPrefs] = await Promise.all([
      getPlayerPreferences(),
      getPlayerPreferencesApi(),
    ]);

    if (serverPrefs && typeof serverPrefs === 'object') {
      const merged = normalizePreferences(serverPrefs);
      await AsyncStorage.setItem(PREFERENCES_KEY, JSON.stringify(merged));
      return merged;
    }

    // No server prefs yet — back up current local preferences to server
    if (localPrefs) {
      savePlayerPreferencesApi(localPrefs).catch(() => {});
    }
    return localPrefs;
  } catch (error) {
    console.warn('Error syncing player preferences:', error);
    return getPlayerPreferences();
  }
};
