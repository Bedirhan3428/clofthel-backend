import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { API_BASE_URL } from '../constants/config';
import { apiFetch, sendTestNotificationApi } from './api';

let Constants = null;
try {
  Constants = require('expo-constants').default;
} catch {}

if (Platform.OS !== 'web') {
  try {
    Notifications.setNotificationHandler({
      handleNotification: async () => ({
        shouldShowAlert: true,
        shouldShowBanner: true,
        shouldShowList: true,
        shouldPlaySound: true,
        shouldSetBadge: true,
      }),
    });
  } catch {}
}

export async function ensureNotificationChannelAsync() {
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('default', {
      name: 'Clofthel Bildirimleri',
      importance: Notifications.AndroidImportance.MAX,
      vibrationPattern: [0, 220, 160, 220],
      lightColor: '#F43F5E',
      sound: 'default',
    });
  }
}

export async function ensureNotificationPermissionAsync() {
  if (Platform.OS === 'web') return false;
  await ensureNotificationChannelAsync();

  const { status: existingStatus } = await Notifications.getPermissionsAsync();
  let finalStatus = existingStatus;
  if (existingStatus !== 'granted') {
    const { status } = await Notifications.requestPermissionsAsync();
    finalStatus = status;
  }
  return finalStatus === 'granted';
}

export async function registerForPushNotificationsAsync() {
  if (Platform.OS === 'web') return null;

  const granted = await ensureNotificationPermissionAsync();
  if (!granted) {
    console.log('[Push] Bildirim izni verilmedi.');
    return null;
  }

  if (!Device.isDevice) {
    console.log('[Push] Uzak push token yalnızca fiziksel cihazlarda alınabilir.');
    return null;
  }

  try {
    const projectId =
      Constants?.expoConfig?.extra?.eas?.projectId ||
      Constants?.easConfig?.projectId ||
      undefined;

    const tokenRes = projectId
      ? await Notifications.getExpoPushTokenAsync({ projectId })
      : await Notifications.getExpoPushTokenAsync();

    const token = tokenRes?.data || null;
    if (token) {
      console.log('[Push] Expo Push Token:', token);
    }
    return token;
  } catch (error) {
    // Expo Go (Android SDK 53+) remote push token kısıtlamasında sessizce yerel moda düş
    console.log('[Push] Uzak token alınamadı (Expo Go veya proje yapılandırması):', error?.message || error);
    return null;
  }
}

export async function sendPushTokenToBackend(token) {
  try {
    if (!token) return;
    const userToken = await AsyncStorage.getItem('userToken');
    if (!userToken) return;

    await apiFetch(`${API_BASE_URL}/profile/push-token`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${userToken}`,
      },
      body: JSON.stringify({ token }),
    });
    console.log('[Push] Token sunucuya kaydedildi.');
  } catch (err) {
    console.log('[Push] Token kaydetme hatası:', err.message);
  }
}

/**
 * Triggers a test notification immediately:
 * 1. Requests OS permission & configures Android MAX-importance channel.
 * 2. Registers push token & calls backend /api/notifications/test (creates DB record + sends remote push).
 * 3. If no remote push was dispatched (e.g. Expo Go, guest, or no push token yet), fires an instant local OS notification.
 */
export async function triggerTestNotificationAsync(
  title = 'Clofthel',
  body = 'Bildirim sistemi aktif ve sorunsuz çalışıyor.'
) {
  try {
    const granted = await ensureNotificationPermissionAsync();
    if (!granted) {
      return { success: false, reason: 'permission_denied' };
    }

    // Try ensuring push token is registered first
    const token = await registerForPushNotificationsAsync();
    if (token) {
      await sendPushTokenToBackend(token);
    }

    // Call backend to store in DB and attempt real remote push
    const serverRes = await sendTestNotificationApi(title, body).catch(() => null);
    const remotePushed = Boolean(serverRes?.success && serverRes?.pushedCount > 0);

    if (!remotePushed) {
      await Notifications.scheduleNotificationAsync({
        content: {
          title,
          body,
          sound: 'default',
          data: { screen: 'Notifications', type: 'TEST' },
          ...(Platform.OS === 'android' ? { channelId: 'default' } : {}),
        },
        trigger: null,
      });
    }

    return {
      success: true,
      mode: remotePushed ? 'remote_push' : 'local',
      savedToServer: Boolean(serverRes?.success),
    };
  } catch (err) {
    console.warn('[Push] Test notification error:', err?.message || err);
    return { success: false, error: err?.message || 'Bildirim gönderilemedi.' };
  }
}
