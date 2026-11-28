import React, { useState, useEffect, useContext } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  Switch,
  ActivityIndicator,
  Modal,
  Linking,
  Platform,
  BackHandler,
  StatusBar,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Image } from 'expo-image';
import Ionicons from '@expo/vector-icons/Ionicons';
import { COLORS, SPACING, FONT_WEIGHTS, BORDER_RADIUS } from '../constants/theme';
import { APP_VERSION } from '../constants/config';
import { checkAppUpdate } from '../services/api';
import { checkAndFetchOtaUpdate, applyDownloadedOtaUpdate, getOtaMeta } from '../services/otaUpdateService';
import { AuthContext } from '../context/AuthContext';
import { useAlert } from '../context/AlertContext';
import { getPlayerPreferences, savePlayerPreferences, DEFAULT_PREFERENCES } from '../utils/preferences';
import { get2KModelStatus, download2KModel, delete2KModel } from '../services/aiUpscaleModelService';
import AsyncStorage from '@react-native-async-storage/async-storage';

const POLICY_DATA = {
  terms: {
    title: 'Hizmet Şartları',
    tag: 'Kullanım Koşulları',
    url: 'https://clofthel.com.tr/terms-of-service',
    sections: [
      {
        number: '01',
        title: 'Hizmetin Kapsamı',
        content: 'Clofthel, kullanıcıların anime keşfetmesini, özel listeler oluşturmasını, izleme geçmişini takip etmesini ve yapay zeka tabanlı öneriler almasını sağlayan bir anime platformudur.',
      },
      {
        number: '02',
        title: 'Kullanıcı Sorumlulukları',
        content: '• Uygulama yasadışı, hileli veya topluluk kurallarına aykırı amaçlarla kullanılamaz.\n• Tersine mühendislik ve sunucu güvenliğini tehdit edici eylemlerde bulunulamaz.\n• Sunuculara aşırı yük bindirecek bot veya izinsiz veri kazıma araçları kullanılamaz.',
      },
      {
        number: '03',
        title: 'Fikri Mülkiyet ve İçerikler',
        content: 'Uygulama içerisindeki afişler, açıklamalar ve metadata bilgileri Kitsu, AniList ve kamuya açık kaynaklardan temin edilmektedir.',
      },
      {
        number: '04',
        title: 'Sorumluluk Reddi',
        content: 'Hizmet "olduğu gibi" sağlanır. Bakım veya sunucu kaynaklı geçici kesintilerden platform sorumlu tutulamaz.',
      },
    ],
  },
  privacy: {
    title: 'Gizlilik Politikası',
    tag: 'Veri Koruma & KVKK',
    url: 'https://clofthel.com.tr/privacy-policy',
    sections: [
      {
        number: '01',
        title: 'Toplanan Veriler',
        content: '• Hesap Bilgileri: Kullanıcı adı, e-posta adresi ve şifrelenmiş parola.\n• Kullanım Verileri: Favori animeler, izleme geçmişi, özel listeler ve oynatıcı tercihleri.',
      },
      {
        number: '02',
        title: 'Veri Güvenliği',
        content: 'Şifreler bcrypt ile korunur; istemci-sunucu iletişimi HTTPS ve HMAC-SHA256 imzaları ile güvence altındadır. Veriler üçüncü taraflara satılmaz.',
      },
      {
        number: '03',
        title: 'Kullanıcı Hakları',
        content: 'Hesap bilgilerinizi dilediğiniz zaman güncelleyebilir veya hesabınızı kalıcı olarak silebilirsiniz.',
      },
    ],
  },
  security: {
    title: 'Güvenlik Politikası',
    tag: 'Güvenlik',
    url: 'https://clofthel.com.tr/security-policy',
    sections: [
      {
        number: '01',
        title: 'İstek Doğrulama',
        content: 'API istekleri zaman damgası ve tekil anahtarlarla imzalanır.',
      },
      {
        number: '02',
        title: 'Güvenlik Bildirimi',
        content: 'Tespit edilen güvenlik açıklarını destek ekibimize doğrudan bildirebilirsiniz.',
      },
    ],
  },
  dmca: {
    title: 'Telif Hakkı & DMCA',
    tag: 'Telif Hakları',
    url: 'https://clofthel.com.tr',
    sections: [
      {
        number: '01',
        title: 'Telif Hakları Uyarısı',
        content: 'Clofthel sunucularında video veya medya dosyası barındırmaz; kamuya açık kaynaklardan içerik bağlantılarını listeler.',
      },
      {
        number: '02',
        title: 'Kaldırma Talebi',
        content: 'Telif ihlali bildirimlerinizi telif@clofthel.com.tr adresine iletebilirsiniz; ilgili bağlantılar 48 saat içinde kaldırılır.',
      },
    ],
  },
};

const SKIP_INTERVAL_OPTIONS = [5, 10, 15, 30, 85];
const SPEED_OPTIONS = [0.5, 1.0, 1.25, 1.5, 2.0, 3.0];
const BUTTON_SIZE_OPTIONS = [
  { label: 'Küçük', value: 'small' },
  { label: 'Normal', value: 'medium' },
  { label: 'Büyük', value: 'large' },
];
const ASPECT_MODE_OPTIONS = [
  { label: 'Orijinal', value: 'contain' },
  { label: 'Doldur', value: 'cover' },
];
const CLARITY_OPTIONS = [
  { label: 'Kapalı', value: 'off' },
  { label: 'Performans', value: 'performance' },
  { label: 'Dengeli', value: 'balanced' },
  { label: 'AI Native', value: 'ai-native' },
  { label: '2K AI', value: '2k-ai' },
];
const AVAILABLE_FANSUBS = [
  'TRanimeizle',
  'seicode',
  'BabaPro Fansub',
  'TAÇE',
  'FGL Çeviri',
  'Anisekai',
  'Tempura',
  'Aoi Fansub',
  'Animeou',
  'Puzzle',
];

export default function SettingsScreen({ navigation }) {
  const { user, logout } = useContext(AuthContext);
  const { showAlert } = useAlert();

  const [currentSection, setCurrentSection] = useState(null);
  const [preferences, setPreferences] = useState(DEFAULT_PREFERENCES);
  const [loadingPrefs, setLoadingPrefs] = useState(true);
  const [isCheckingUpdate, setIsCheckingUpdate] = useState(false);
  const [isClearingCache, setIsClearingCache] = useState(false);
  const [avatarError, setAvatarError] = useState(false);
  const [selectedPolicyKey, setSelectedPolicyKey] = useState(null);
  const [ai2kStatus, setAi2kStatus] = useState({ isDownloaded: false, sizeLabel: '2.5 MB', backend: 'NPU/GPU 2K' });
  const [ai2kDownloading, setAi2kDownloading] = useState(false);
  const [ai2kProgress, setAi2kProgress] = useState(0);

  useEffect(() => {
    getPlayerPreferences()
      .then((prefs) => setPreferences(prefs))
      .catch(() => {})
      .finally(() => setLoadingPrefs(false));
    get2KModelStatus()
      .then((st) => setAi2kStatus(st))
      .catch(() => {});
  }, []);

  const handleDownload2KModel = async () => {
    if (ai2kDownloading) return;
    setAi2kDownloading(true);
    setAi2kProgress(0);
    const res = await download2KModel((pct) => setAi2kProgress(pct));
    setAi2kDownloading(false);
    if (res.success) {
      const st = await get2KModelStatus();
      setAi2kStatus(st);
    } else {
      showAlert('İndirme Hatası', res.error || '2K modeli indirilemedi.');
    }
  };

  const handleDelete2KModel = async () => {
    await delete2KModel();
    const st = await get2KModelStatus();
    setAi2kStatus(st);
    if (preferences.clarityMode === '2k-ai') {
      updatePreference('clarityMode', 'off');
    }
  };

  useEffect(() => {
    const onBackPress = () => {
      if (selectedPolicyKey) {
        setSelectedPolicyKey(null);
        return true;
      }
      if (currentSection !== null) {
        setCurrentSection(null);
        return true;
      }
      return false;
    };
    const sub = BackHandler.addEventListener('hardwareBackPress', onBackPress);
    return () => sub.remove();
  }, [currentSection, selectedPolicyKey]);

  const updatePreference = async (key, value) => {
    const updated = { ...preferences, [key]: value };
    setPreferences(updated);
    await savePlayerPreferences(updated);
  };

  const handleResetPreferences = () => {
    showAlert('Varsayılanlara Dön', 'Tüm oynatıcı ayarları sıfırlansın mı?', [
      { text: 'İptal', style: 'cancel' },
      {
        text: 'Sıfırla',
        style: 'destructive',
        onPress: async () => {
          setPreferences(DEFAULT_PREFERENCES);
          await savePlayerPreferences(DEFAULT_PREFERENCES);
        },
      },
    ]);
  };

  const handleClearCache = () => {
    showAlert('Önbelleği Temizle', 'Geçici önbellek temizlensin mi? Oturumunuz açık kalır.', [
      { text: 'Vazgeç', style: 'cancel' },
      {
        text: 'Temizle',
        onPress: async () => {
          setIsClearingCache(true);
          try {
            const allKeys = await AsyncStorage.getAllKeys();
            const keysToRemove = allKeys.filter(
              (k) =>
                !k.includes('userToken') &&
                !k.includes('hasAcceptedLegal') &&
                !k.includes('@clofthel_player_preferences') &&
                !k.includes('@clofthel_continue_watching')
            );
            if (keysToRemove.length > 0) {
              await AsyncStorage.multiRemove(keysToRemove);
            }
            showAlert('Tamamlandı', `${keysToRemove.length} geçici kayıt temizlendi.`);
          } catch {
            showAlert('Hata', 'Önbellek temizlenemedi.');
          } finally {
            setIsClearingCache(false);
          }
        },
      },
    ]);
  };

  const handleCheckUpdate = async () => {
    setIsCheckingUpdate(true);
    try {
      // 1. Önce Expo OTA güncellemesini kontrol et ve indir
      const otaRes = await checkAndFetchOtaUpdate();
      if (otaRes?.downloaded) {
        showAlert(
          'Güncelleme İndirildi',
          'Yeni sürüm hazır. Uygulamak için yeniden başlatılsın mı?',
          [
            { text: 'Sonra', style: 'cancel' },
            {
              text: 'Yeniden Başlat',
              onPress: () => applyDownloadedOtaUpdate(),
            },
          ]
        );
        return;
      }

      // 2. Native APK sürümünü kontrol et
      const res = await checkAppUpdate();
      if (res && res.success && res.latestVersion && res.latestVersion !== APP_VERSION) {
        const isOlder = (curr, latest) => {
          const c = curr.split('.').map(Number);
          const l = latest.split('.').map(Number);
          for (let i = 0; i < Math.max(c.length, l.length); i++) {
            if ((c[i] || 0) < (l[i] || 0)) return true;
            if ((c[i] || 0) > (l[i] || 0)) return false;
          }
          return false;
        };
        if (isOlder(APP_VERSION, res.latestVersion)) {
          showAlert(
            'Yeni Sürüm Mevcut',
            `Güncel Sürüm: ${res.latestVersion}\n${res.releaseNotes || ''}`,
            [
              { text: 'Kapat', style: 'cancel' },
              {
                text: 'Güncelle',
                onPress: () => res.updateUrl && Linking.openURL(res.updateUrl),
              },
            ]
          );
          return;
        }
      }

      showAlert('Güncel', `Clofthel v${APP_VERSION} güncel.`);
    } catch {
      showAlert('Hata', 'Güncelleme sunucusuna ulaşılamadı.');
    } finally {
      setIsCheckingUpdate(false);
    }
  };

  const handleLogoutPress = () => {
    showAlert('Çıkış Yap', 'Hesabınızdan çıkış yapmak istediğinize emin misiniz?', [
      { text: 'İptal', style: 'cancel' },
      {
        text: 'Çıkış Yap',
        style: 'destructive',
        onPress: async () => {
          await logout();
          navigation.replace('Home');
        },
      },
    ]);
  };

  const platformLabel =
    Platform.OS === 'web' ? 'Web' : Platform.OS === 'android' ? 'Android' : 'iOS';

  const selectedPolicy = selectedPolicyKey ? POLICY_DATA[selectedPolicyKey] : null;

  const handleHeaderBack = () => {
    if (currentSection !== null) {
      setCurrentSection(null);
    } else {
      navigation.goBack();
    }
  };

  const getHeaderTitle = () => {
    switch (currentSection) {
      case 'account':
        return 'Hesap';
      case 'player':
        return 'Player Ayarları';
      case 'info':
        return 'Uygulama';
      case 'legal':
        return 'Politikalar';
      default:
        return 'Ayarlar';
    }
  };

  return (
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
      <StatusBar barStyle="light-content" backgroundColor={COLORS.bgPrimary} />

      {/* ── Top Bar ─────────────────────────────────── */}
      <View style={styles.header}>
        <TouchableOpacity style={styles.circleBtn} activeOpacity={0.7} onPress={handleHeaderBack}>
          <Ionicons name="chevron-back" size={22} color={COLORS.textPrimary} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>{getHeaderTitle()}</Text>
        <View style={{ width: 38 }} />
      </View>

      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        {/* ══ PARENT MENU ══════════════════════════════ */}
        {currentSection === null && (
          <View style={styles.groupCard}>
            {[
              {
                key: 'account',
                icon: 'person-outline',
                title: 'Hesap',
                sub: user ? user.name || user.email : 'Giriş yap',
              },
              {
                key: 'player',
                icon: 'play-outline',
                title: 'Player Ayarları',
                sub: `${preferences.skipInterval}sn · ${preferences.defaultSpeed === 1.0 ? '1x' : `${preferences.defaultSpeed}x`} · ${preferences.defaultAspectMode === 'cover' ? 'Doldur' : 'Orijinal'}`,
              },
              {
                key: 'info',
                icon: 'information-circle-outline',
                title: 'Uygulama',
                sub: `v${APP_VERSION} · ${platformLabel}`,
              },
              {
                key: 'legal',
                icon: 'shield-checkmark-outline',
                title: 'Politikalar & Yasal',
                sub: 'Şartlar, gizlilik, DMCA',
              },
            ].map((item, idx, arr) => (
              <React.Fragment key={item.key}>
                <TouchableOpacity
                  style={styles.menuRow}
                  activeOpacity={0.7}
                  onPress={() => setCurrentSection(item.key)}
                >
                  <View style={styles.menuIconWrap}>
                    <Ionicons name={item.icon} size={19} color={COLORS.textPrimary} />
                  </View>
                  <View style={styles.menuTextWrap}>
                    <Text style={styles.menuTitle}>{item.title}</Text>
                    <Text style={styles.menuSub} numberOfLines={1}>
                      {item.sub}
                    </Text>
                  </View>
                  <Ionicons name="chevron-forward" size={17} color={COLORS.textMuted} />
                </TouchableOpacity>
                {idx < arr.length - 1 && <View style={styles.dividerIndented} />}
              </React.Fragment>
            ))}
          </View>
        )}

        {/* ══ CHILD 1: HESAP ═══════════════════════════ */}
        {currentSection === 'account' && (
          <>
            {user ? (
              <View style={styles.accountCard}>
                <View style={styles.accountTopRow}>
                  <View style={styles.avatarBox}>
                    {user?.avatar &&
                    user.avatar !== 'no-photo.jpg' &&
                    user.avatar.startsWith('http') &&
                    !avatarError ? (
                      <Image
                        source={{ uri: user.avatar }}
                        style={styles.avatarImg}
                        contentFit="cover"
                        contentPosition="top"
                        onError={() => setAvatarError(true)}
                      />
                    ) : (
                      <Text style={styles.avatarInitial}>
                        {user?.name ? user.name.charAt(0).toUpperCase() : 'U'}
                      </Text>
                    )}
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.accountName} numberOfLines={1}>
                      {user.name || 'Kullanıcı'}
                    </Text>
                    <Text style={styles.accountEmail} numberOfLines={1}>
                      {user.email}
                    </Text>
                  </View>
                </View>

                <View style={styles.accountActions}>
                  <TouchableOpacity
                    style={styles.pillBtnWhite}
                    activeOpacity={0.85}
                    onPress={() => navigation.navigate('AccountSettings')}
                  >
                    <Text style={styles.pillBtnWhiteText}>Düzenle</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.pillBtnDanger}
                    activeOpacity={0.75}
                    onPress={handleLogoutPress}
                  >
                    <Text style={styles.pillBtnDangerText}>Çıkış Yap</Text>
                  </TouchableOpacity>
                </View>
              </View>
            ) : (
              <View style={styles.accountCard}>
                <Text style={styles.accountName}>Misafir</Text>
                <TouchableOpacity
                  style={[styles.pillBtnWhite, { marginTop: 12 }]}
                  activeOpacity={0.85}
                  onPress={() => navigation.navigate('Login')}
                >
                  <Text style={styles.pillBtnWhiteText}>Giriş Yap</Text>
                </TouchableOpacity>
              </View>
            )}

            <View style={[styles.groupCard, { marginTop: 14 }]}>
              <TouchableOpacity
                style={styles.switchRow}
                activeOpacity={0.75}
                disabled={isClearingCache}
                onPress={handleClearCache}
              >
                <Text style={styles.rowTitle}>Önbelleği Temizle</Text>
                {isClearingCache ? (
                  <ActivityIndicator size="small" color={COLORS.textSecondary} />
                ) : (
                  <Ionicons name="trash-outline" size={18} color={COLORS.accent} />
                )}
              </TouchableOpacity>
            </View>
          </>
        )}

        {/* ══ CHILD 2: PLAYER AYARLARI ═════════════════ */}
        {currentSection === 'player' && (
          <>
            {loadingPrefs ? (
              <ActivityIndicator size="small" color={COLORS.textSecondary} style={{ marginTop: 30 }} />
            ) : (
              <>
                <Text style={styles.groupLabel}>Oynatma</Text>
                <View style={styles.groupCard}>
                  <View style={styles.switchRow}>
                    <Text style={styles.rowTitle}>Çift Dokunarak Sarma</Text>
                    <Switch
                      value={!!preferences.doubleTapEnabled}
                      onValueChange={(val) => updatePreference('doubleTapEnabled', val)}
                      trackColor={{ false: 'rgba(255,255,255,0.12)', true: COLORS.accent }}
                      thumbColor="#FFFFFF"
                    />
                  </View>
                  <View style={styles.divider} />

                  <View style={styles.switchRow}>
                    <Text style={styles.rowTitle}>Kaydırarak Sarma</Text>
                    <Switch
                      value={!!preferences.swipeSeekEnabled}
                      onValueChange={(val) => updatePreference('swipeSeekEnabled', val)}
                      trackColor={{ false: 'rgba(255,255,255,0.12)', true: COLORS.accent }}
                      thumbColor="#FFFFFF"
                    />
                  </View>
                  <View style={styles.divider} />

                  <View style={styles.switchRow}>
                    <Text style={styles.rowTitle}>Otomatik İntro Atlama</Text>
                    <Switch
                      value={!!preferences.autoSkipIntro}
                      onValueChange={(val) => updatePreference('autoSkipIntro', val)}
                      trackColor={{ false: 'rgba(255,255,255,0.12)', true: COLORS.accent }}
                      thumbColor="#FFFFFF"
                    />
                  </View>
                  <View style={styles.divider} />

                  <View style={styles.switchRow}>
                    <Text style={styles.rowTitle}>Otomatik Sonraki Bölüm</Text>
                    <Switch
                      value={preferences.autoNextEpisode !== false}
                      onValueChange={(val) => updatePreference('autoNextEpisode', val)}
                      trackColor={{ false: 'rgba(255,255,255,0.12)', true: COLORS.accent }}
                      thumbColor="#FFFFFF"
                    />
                  </View>
                </View>

                <Text style={styles.groupLabel}>Kontroller & Görünüm</Text>
                <View style={styles.groupCard}>
                  <View style={styles.optionBlock}>
                    <Text style={styles.rowTitle}>Sarma Süresi</Text>
                    <View style={styles.pillRow}>
                      {SKIP_INTERVAL_OPTIONS.map((opt) => {
                        const active = preferences.skipInterval === opt;
                        return (
                          <TouchableOpacity
                            key={opt}
                            style={[styles.pill, active && styles.pillActive]}
                            activeOpacity={0.75}
                            onPress={() => updatePreference('skipInterval', opt)}
                          >
                            <Text style={[styles.pillText, active && styles.pillTextActive]}>
                              {opt}sn
                            </Text>
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                  </View>
                  <View style={styles.divider} />

                  <View style={styles.optionBlock}>
                    <Text style={styles.rowTitle}>Buton Boyutu</Text>
                    <View style={styles.pillRow}>
                      {BUTTON_SIZE_OPTIONS.map((opt) => {
                        const active = preferences.buttonSize === opt.value;
                        return (
                          <TouchableOpacity
                            key={opt.value}
                            style={[styles.pill, active && styles.pillActive]}
                            activeOpacity={0.75}
                            onPress={() => updatePreference('buttonSize', opt.value)}
                          >
                            <Text style={[styles.pillText, active && styles.pillTextActive]}>
                              {opt.label}
                            </Text>
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                  </View>
                  <View style={styles.divider} />

                  <View style={styles.optionBlock}>
                    <Text style={styles.rowTitle}>Varsayılan Ekran Oranı</Text>
                    <View style={styles.pillRow}>
                      {ASPECT_MODE_OPTIONS.map((opt) => {
                        const active = (preferences.defaultAspectMode || 'contain') === opt.value;
                        return (
                          <TouchableOpacity
                            key={opt.value}
                            style={[styles.pill, active && styles.pillActive]}
                            activeOpacity={0.75}
                            onPress={() => updatePreference('defaultAspectMode', opt.value)}
                          >
                            <Text style={[styles.pillText, active && styles.pillTextActive]}>
                              {opt.label}
                            </Text>
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                  </View>
                </View>

                <Text style={styles.groupLabel}>Video</Text>
                <View style={styles.groupCard}>
                  <View style={styles.optionBlock}>
                    <Text style={styles.rowTitle}>Varsayılan Hız</Text>
                    <View style={styles.pillRow}>
                      {SPEED_OPTIONS.map((opt) => {
                        const active = preferences.defaultSpeed === opt;
                        return (
                          <TouchableOpacity
                            key={opt}
                            style={[styles.pill, active && styles.pillActive]}
                            activeOpacity={0.75}
                            onPress={() => updatePreference('defaultSpeed', opt)}
                          >
                            <Text style={[styles.pillText, active && styles.pillTextActive]}>
                              {opt === 1.0 ? '1x' : `${opt}x`}
                            </Text>
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                  </View>
                  <View style={styles.divider} />

                  <View style={styles.optionBlock}>
                    <Text style={styles.rowTitle}>Görüntü Netliği</Text>
                    <View style={styles.pillRow}>
                      {CLARITY_OPTIONS.map((opt) => {
                        const active = preferences.clarityMode === opt.value;
                        return (
                          <TouchableOpacity
                            key={opt.value}
                            style={[styles.pill, active && styles.pillActive]}
                            activeOpacity={0.75}
                            onPress={() => updatePreference('clarityMode', opt.value)}
                          >
                            <Text style={[styles.pillText, active && styles.pillTextActive]}>
                              {opt.label}
                            </Text>
                          </TouchableOpacity>
                        );
                      })}
                    </View>

                    {preferences.clarityMode === '2k-ai' && (
                      <View style={styles.modelActionRow}>
                        {ai2kStatus.isDownloaded ? (
                          <>
                            <View style={styles.modelReadyWrap}>
                              <Ionicons name="hardware-chip-outline" size={15} color={COLORS.success} />
                              <Text style={styles.modelReadyText} numberOfLines={1}>
                                {ai2kStatus.backend} · {ai2kStatus.sizeLabel}
                              </Text>
                            </View>
                            <TouchableOpacity
                              style={styles.modelDeleteBtn}
                              activeOpacity={0.75}
                              onPress={handleDelete2KModel}
                            >
                              <Ionicons name="trash-outline" size={15} color={COLORS.textMuted} />
                            </TouchableOpacity>
                          </>
                        ) : (
                          <TouchableOpacity
                            style={styles.modelDownloadBtn}
                            activeOpacity={0.85}
                            disabled={ai2kDownloading}
                            onPress={handleDownload2KModel}
                          >
                            {ai2kDownloading ? (
                              <Text style={styles.modelDownloadText}>İndiriliyor... %{ai2kProgress}</Text>
                            ) : (
                              <>
                                <Ionicons name="cloud-download-outline" size={15} color={COLORS.bgPrimary} />
                                <Text style={styles.modelDownloadText}>2K Modeli İndir ({ai2kStatus.sizeLabel})</Text>
                              </>
                            )}
                          </TouchableOpacity>
                        )}
                      </View>
                    )}
                  </View>
                </View>

                <Text style={styles.groupLabel}>Fansub Önceliği</Text>
                <View style={styles.groupCard}>
                  {(() => {
                    // Build strictly unique 3-slot priority array
                    const rawPriority =
                      Array.isArray(preferences.fansubPriority) && preferences.fansubPriority.length > 0
                        ? [...preferences.fansubPriority]
                        : [...DEFAULT_PREFERENCES.fansubPriority];
                    const uniqueSlots = [];
                    for (let i = 0; i < 3; i++) {
                      const candidate = rawPriority[i] || DEFAULT_PREFERENCES.fansubPriority[i];
                      const alreadyUsed = uniqueSlots.some(
                        (u) => u.toLowerCase() === String(candidate || '').toLowerCase()
                      );
                      if (candidate && !alreadyUsed) {
                        uniqueSlots.push(candidate);
                      } else {
                        const fallback =
                          AVAILABLE_FANSUBS.find(
                            (f) => !uniqueSlots.some((u) => u.toLowerCase() === f.toLowerCase())
                          ) || AVAILABLE_FANSUBS[0];
                        uniqueSlots.push(fallback);
                      }
                    }

                    const handleSelectFansub = (slotIndex, chosenFs) => {
                      const next = [...uniqueSlots];
                      next[slotIndex] = chosenFs;
                      // Ensure later slots never duplicate earlier selections
                      for (let j = slotIndex + 1; j < 3; j++) {
                        const usedBefore = next.slice(0, j).map((x) => x.toLowerCase());
                        if (usedBefore.includes(next[j].toLowerCase())) {
                          const replacement = AVAILABLE_FANSUBS.find(
                            (f) => !usedBefore.includes(f.toLowerCase())
                          );
                          if (replacement) next[j] = replacement;
                        }
                      }
                      updatePreference('fansubPriority', next);
                    };

                    return [0, 1, 2].map((slotIndex) => {
                      const currentPriority = uniqueSlots[slotIndex];
                      const blockedLower = uniqueSlots
                        .slice(0, slotIndex)
                        .map((x) => x.toLowerCase());
                      const selectableFansubs = AVAILABLE_FANSUBS.filter(
                        (fs) => !blockedLower.includes(fs.toLowerCase())
                      );
                      return (
                        <React.Fragment key={slotIndex}>
                          {slotIndex > 0 && <View style={styles.divider} />}
                          <View style={styles.optionBlock}>
                            <View style={styles.fansubSlotHeader}>
                              <Text style={styles.rowTitle}>{slotIndex + 1}. Öncelik</Text>
                              <Text style={styles.fansubSelected}>{currentPriority}</Text>
                            </View>
                            <ScrollView
                              horizontal
                              showsHorizontalScrollIndicator={false}
                              contentContainerStyle={{ gap: 8, paddingRight: 8 }}
                            >
                              {selectableFansubs.map((fs) => {
                                const active = currentPriority.toLowerCase() === fs.toLowerCase();
                                return (
                                  <TouchableOpacity
                                    key={fs}
                                    style={[styles.pill, active && styles.pillActive]}
                                    activeOpacity={0.75}
                                    onPress={() => handleSelectFansub(slotIndex, fs)}
                                  >
                                    <Text style={[styles.pillText, active && styles.pillTextActive]}>
                                      {fs}
                                    </Text>
                                  </TouchableOpacity>
                                );
                              })}
                            </ScrollView>
                          </View>
                        </React.Fragment>
                      );
                    });
                  })()}
                </View>

                <TouchableOpacity
                  style={styles.secondaryActionBtn}
                  activeOpacity={0.75}
                  onPress={handleResetPreferences}
                >
                  <Ionicons name="refresh-outline" size={16} color={COLORS.textSecondary} />
                  <Text style={styles.secondaryActionText}>Varsayılanlara Sıfırla</Text>
                </TouchableOpacity>
              </>
            )}
          </>
        )}

        {/* ══ CHILD 3: UYGULAMA ════════════════════════ */}
        {currentSection === 'info' && (
          <>
            <View style={styles.groupCard}>
              {(() => {
                const ota = getOtaMeta();
                const rows = [
                  { k: 'Uygulama', v: 'Clofthel' },
                  { k: 'Sürüm', v: `v${APP_VERSION}` },
                  { k: 'Platform', v: platformLabel },
                  ...(ota.channel ? [{ k: 'Kanal', v: ota.channel }] : []),
                  ...(ota.updateId ? [{ k: 'Güncelleme', v: ota.updateId.slice(0, 8) }] : []),
                ];
                return rows.map((row, idx, arr) => (
                  <React.Fragment key={row.k}>
                    <View style={styles.infoRow}>
                      <Text style={styles.infoKey}>{row.k}</Text>
                      <Text style={styles.infoVal}>{row.v}</Text>
                    </View>
                    {idx < arr.length - 1 && <View style={styles.divider} />}
                  </React.Fragment>
                ));
              })()}
            </View>

            <TouchableOpacity
              style={[styles.pillBtnWhite, { marginTop: 16, height: 44 }]}
              activeOpacity={0.85}
              disabled={isCheckingUpdate}
              onPress={handleCheckUpdate}
            >
              {isCheckingUpdate ? (
                <ActivityIndicator size="small" color={COLORS.bgPrimary} />
              ) : (
                <Text style={styles.pillBtnWhiteText}>Güncellemeleri Denetle</Text>
              )}
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.secondaryActionBtn}
              activeOpacity={0.75}
              onPress={() => Linking.openURL('https://clofthel.com.tr').catch(() => {})}
            >
              <Ionicons name="globe-outline" size={16} color={COLORS.textSecondary} />
              <Text style={styles.secondaryActionText}>clofthel.com.tr</Text>
            </TouchableOpacity>
          </>
        )}

        {/* ══ CHILD 4: POLİTİKALAR ═════════════════════ */}
        {currentSection === 'legal' && (
          <View style={styles.groupCard}>
            {[
              { key: 'terms', title: 'Hizmet Şartları', icon: 'document-text-outline' },
              { key: 'privacy', title: 'Gizlilik Politikası', icon: 'lock-closed-outline' },
              { key: 'security', title: 'Güvenlik Politikası', icon: 'shield-outline' },
              { key: 'dmca', title: 'Telif Hakkı & DMCA', icon: 'alert-circle-outline' },
            ].map((item, idx, arr) => (
              <React.Fragment key={item.key}>
                <TouchableOpacity
                  style={styles.menuRow}
                  activeOpacity={0.7}
                  onPress={() => setSelectedPolicyKey(item.key)}
                >
                  <View style={styles.menuIconWrap}>
                    <Ionicons name={item.icon} size={18} color={COLORS.textPrimary} />
                  </View>
                  <Text style={[styles.menuTitle, { flex: 1 }]}>{item.title}</Text>
                  <Ionicons name="chevron-forward" size={17} color={COLORS.textMuted} />
                </TouchableOpacity>
                {idx < arr.length - 1 && <View style={styles.dividerIndented} />}
              </React.Fragment>
            ))}
          </View>
        )}

        <View style={{ height: 36 }} />
      </ScrollView>

      {/* ── Policy Modal Sheet ──────────────────────── */}
      <Modal
        visible={!!selectedPolicy}
        animationType="slide"
        transparent
        onRequestClose={() => setSelectedPolicyKey(null)}
      >
        <TouchableOpacity
          style={styles.sheetOverlay}
          activeOpacity={1}
          onPress={() => setSelectedPolicyKey(null)}
        >
          <TouchableOpacity activeOpacity={1} style={styles.policySheet}>
            <View style={styles.sheetHandle} />
            <View style={styles.sheetHeader}>
              <Text style={styles.sheetTitle}>{selectedPolicy?.title}</Text>
              <TouchableOpacity
                style={styles.sheetCloseBtn}
                onPress={() => setSelectedPolicyKey(null)}
              >
                <Ionicons name="close" size={18} color={COLORS.textSecondary} />
              </TouchableOpacity>
            </View>
            <ScrollView contentContainerStyle={styles.policyScroll} showsVerticalScrollIndicator={false}>
              {selectedPolicy?.sections?.map((sec) => (
                <View key={sec.number} style={styles.policyItem}>
                  <Text style={styles.policySecTitle}>
                    {sec.number} · {sec.title}
                  </Text>
                  <Text style={styles.policySecBody}>{sec.content}</Text>
                </View>
              ))}
            </ScrollView>
          </TouchableOpacity>
        </TouchableOpacity>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.bgPrimary,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: SPACING.lg,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: COLORS.divider,
  },
  circleBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: COLORS.bgSecondary,
    borderWidth: 1,
    borderColor: COLORS.border,
    justifyContent: 'center',
    alignItems: 'center',
  },
  headerTitle: {
    color: COLORS.textPrimary,
    fontSize: 17,
    fontWeight: FONT_WEIGHTS.bold,
    letterSpacing: -0.3,
  },
  scrollContent: {
    paddingHorizontal: SPACING.lg,
    paddingTop: SPACING.lg,
  },
  groupLabel: {
    color: COLORS.textMuted,
    fontSize: 12,
    fontWeight: FONT_WEIGHTS.semibold,
    textTransform: 'uppercase',
    letterSpacing: 0.7,
    marginTop: 14,
    marginBottom: 8,
    marginLeft: 4,
  },
  groupCard: {
    backgroundColor: COLORS.bgSecondary,
    borderRadius: BORDER_RADIUS.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    overflow: 'hidden',
  },
  menuRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 13,
    gap: 12,
  },
  menuIconWrap: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: COLORS.bgCard,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  menuTextWrap: {
    flex: 1,
  },
  menuTitle: {
    color: COLORS.textPrimary,
    fontSize: 14.5,
    fontWeight: FONT_WEIGHTS.semibold,
  },
  menuSub: {
    color: COLORS.textMuted,
    fontSize: 12,
    marginTop: 2,
  },
  divider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: COLORS.divider,
    marginLeft: 14,
  },
  dividerIndented: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: COLORS.divider,
    marginLeft: 60,
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  optionBlock: {
    paddingHorizontal: 14,
    paddingVertical: 13,
    gap: 10,
  },
  rowTitle: {
    color: COLORS.textPrimary,
    fontSize: 14,
    fontWeight: FONT_WEIGHTS.medium,
  },
  pillRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  pill: {
    paddingHorizontal: 13,
    paddingVertical: 7,
    borderRadius: BORDER_RADIUS.pill,
    backgroundColor: COLORS.bgCard,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  pillActive: {
    backgroundColor: COLORS.textPrimary,
    borderColor: COLORS.textPrimary,
  },
  pillText: {
    color: COLORS.textSecondary,
    fontSize: 12.5,
    fontWeight: FONT_WEIGHTS.medium,
  },
  pillTextActive: {
    color: COLORS.bgPrimary,
    fontWeight: FONT_WEIGHTS.bold,
  },
  fansubSlotHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  fansubSelected: {
    color: COLORS.accentLight,
    fontSize: 12.5,
    fontWeight: FONT_WEIGHTS.semibold,
  },
  modelActionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 6,
    gap: 10,
  },
  modelReadyWrap: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: BORDER_RADIUS.md,
    backgroundColor: COLORS.bgCard,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  modelReadyText: {
    color: COLORS.textPrimary,
    fontSize: 12,
    fontWeight: FONT_WEIGHTS.medium,
  },
  modelDeleteBtn: {
    width: 34,
    height: 34,
    borderRadius: BORDER_RADIUS.md,
    backgroundColor: COLORS.bgCard,
    borderWidth: 1,
    borderColor: COLORS.border,
    justifyContent: 'center',
    alignItems: 'center',
  },
  modelDownloadBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    paddingVertical: 10,
    borderRadius: BORDER_RADIUS.md,
    backgroundColor: COLORS.textPrimary,
  },
  modelDownloadText: {
    color: COLORS.bgPrimary,
    fontSize: 12.5,
    fontWeight: FONT_WEIGHTS.bold,
  },

  // ── Account Card ──────────────────────────────
  accountCard: {
    backgroundColor: COLORS.bgSecondary,
    borderRadius: BORDER_RADIUS.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 16,
  },
  accountTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    marginBottom: 14,
  },
  avatarBox: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: COLORS.bgElevated,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  avatarImg: {
    width: '100%',
    height: '100%',
  },
  avatarInitial: {
    color: COLORS.textPrimary,
    fontSize: 20,
    fontWeight: FONT_WEIGHTS.bold,
  },
  accountName: {
    color: COLORS.textPrimary,
    fontSize: 16,
    fontWeight: FONT_WEIGHTS.bold,
  },
  accountEmail: {
    color: COLORS.textSecondary,
    fontSize: 13,
    marginTop: 2,
  },
  accountActions: {
    flexDirection: 'row',
    gap: 10,
  },
  pillBtnWhite: {
    flex: 1,
    height: 40,
    borderRadius: BORDER_RADIUS.pill,
    backgroundColor: COLORS.textPrimary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pillBtnWhiteText: {
    color: COLORS.bgPrimary,
    fontSize: 13.5,
    fontWeight: FONT_WEIGHTS.bold,
  },
  pillBtnDanger: {
    flex: 1,
    height: 40,
    borderRadius: BORDER_RADIUS.pill,
    backgroundColor: 'rgba(239, 68, 68, 0.12)',
    borderWidth: 1,
    borderColor: 'rgba(239, 68, 68, 0.28)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  pillBtnDangerText: {
    color: COLORS.error,
    fontSize: 13.5,
    fontWeight: FONT_WEIGHTS.semibold,
  },
  secondaryActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    marginTop: 14,
    paddingVertical: 13,
    borderRadius: BORDER_RADIUS.md,
    backgroundColor: COLORS.bgSecondary,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  secondaryActionText: {
    color: COLORS.textSecondary,
    fontSize: 13.5,
    fontWeight: FONT_WEIGHTS.semibold,
  },

  // ── Info Rows ─────────────────────────────────
  infoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 13,
  },
  infoKey: {
    color: COLORS.textSecondary,
    fontSize: 14,
  },
  infoVal: {
    color: COLORS.textPrimary,
    fontSize: 14,
    fontWeight: FONT_WEIGHTS.semibold,
  },

  // ── Policy Sheet ──────────────────────────────
  sheetOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.74)',
    justifyContent: 'flex-end',
  },
  policySheet: {
    backgroundColor: COLORS.bgSecondary,
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    borderTopWidth: 1,
    borderColor: COLORS.border,
    paddingTop: 10,
    maxHeight: '80%',
  },
  sheetHandle: {
    width: 36,
    height: 4,
    borderRadius: 2,
    backgroundColor: 'rgba(255, 255, 255, 0.22)',
    alignSelf: 'center',
    marginBottom: 12,
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: SPACING.xl,
    marginBottom: 12,
  },
  sheetTitle: {
    color: COLORS.textPrimary,
    fontSize: 17,
    fontWeight: FONT_WEIGHTS.bold,
  },
  sheetCloseBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  policyScroll: {
    paddingHorizontal: SPACING.xl,
    paddingBottom: 34,
    gap: 16,
  },
  policyItem: {
    gap: 5,
  },
  policySecTitle: {
    color: COLORS.textPrimary,
    fontSize: 14,
    fontWeight: FONT_WEIGHTS.bold,
  },
  policySecBody: {
    color: COLORS.textSecondary,
    fontSize: 13,
    lineHeight: 20,
  },
});
