import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  Switch,
  ActivityIndicator,
  StatusBar,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Ionicons from '@expo/vector-icons/Ionicons';
import { COLORS, SPACING, FONT_WEIGHTS, BORDER_RADIUS } from '../constants/theme';
import { getPlayerPreferences, savePlayerPreferences, DEFAULT_PREFERENCES } from '../utils/preferences';
import { get2KModelStatus, download2KModel, delete2KModel } from '../services/aiUpscaleModelService';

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

export default function PlayerSettingsScreen({ navigation }) {
  const [preferences, setPreferences] = useState(null);
  const [loading, setLoading] = useState(true);
  const [ai2kStatus, setAi2kStatus] = useState({ isDownloaded: false, sizeLabel: '2.5 MB', backend: 'NPU/GPU 2K' });
  const [ai2kDownloading, setAi2kDownloading] = useState(false);
  const [ai2kProgress, setAi2kProgress] = useState(0);

  useEffect(() => {
    getPlayerPreferences().then((prefs) => {
      setPreferences(prefs);
      setLoading(false);
    });
    get2KModelStatus().then(setAi2kStatus).catch(() => {});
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
    }
  };

  const handleDelete2KModel = async () => {
    await delete2KModel();
    const st = await get2KModelStatus();
    setAi2kStatus(st);
    if (preferences?.clarityMode === '2k-ai') {
      updatePreference('clarityMode', 'off');
    }
  };

  const updatePreference = async (key, value) => {
    if (!preferences) return;
    const updated = { ...preferences, [key]: value };
    setPreferences(updated);
    await savePlayerPreferences(updated);
  };

  const resetDefaults = async () => {
    setPreferences(DEFAULT_PREFERENCES);
    await savePlayerPreferences(DEFAULT_PREFERENCES);
  };

  if (loading || !preferences) {
    return (
      <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
        <StatusBar barStyle="light-content" backgroundColor={COLORS.bgPrimary} />
        <View style={styles.header}>
          <TouchableOpacity style={styles.backButton} onPress={() => navigation.goBack()} activeOpacity={0.7}>
            <Ionicons name="chevron-back" size={22} color={COLORS.textPrimary} />
          </TouchableOpacity>
          <Text style={styles.headerTitle}>Player Ayarları</Text>
          <View style={{ width: 38 }} />
        </View>
        <View style={styles.loadingContainer}>
          <ActivityIndicator color={COLORS.textSecondary} size="small" />
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
      <StatusBar barStyle="light-content" backgroundColor={COLORS.bgPrimary} />

      <View style={styles.header}>
        <TouchableOpacity style={styles.backButton} onPress={() => navigation.goBack()} activeOpacity={0.7}>
          <Ionicons name="chevron-back" size={22} color={COLORS.textPrimary} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Player Ayarları</Text>
        <View style={{ width: 38 }} />
      </View>

      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        {/* ── Hareketler & Otomasyon ─────────────────── */}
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

        {/* ── Kontroller & Görünüm ───────────────────── */}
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
                    <Text style={[styles.pillText, active && styles.pillTextActive]}>{opt}sn</Text>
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
                    <Text style={[styles.pillText, active && styles.pillTextActive]}>{opt.label}</Text>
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
                    <Text style={[styles.pillText, active && styles.pillTextActive]}>{opt.label}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>
        </View>

        {/* ── Video & Kalite ─────────────────────────── */}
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
                    <Text style={[styles.pillText, active && styles.pillTextActive]}>{opt.label}</Text>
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

        {/* ── Fansub Önceliği ────────────────────────── */}
        <Text style={styles.groupLabel}>Fansub Önceliği</Text>
        <View style={styles.groupCard}>
          {(() => {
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
                      contentContainerStyle={styles.horizontalPills}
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
                            <Text style={[styles.pillText, active && styles.pillTextActive]}>{fs}</Text>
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

        {/* ── Sıfırla ────────────────────────────────── */}
        <TouchableOpacity style={styles.resetButton} activeOpacity={0.75} onPress={resetDefaults}>
          <Ionicons name="refresh-outline" size={16} color={COLORS.textSecondary} />
          <Text style={styles.resetButtonText}>Varsayılanlara Sıfırla</Text>
        </TouchableOpacity>

        <View style={{ height: 32 }} />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.bgPrimary,
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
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
  backButton: {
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
  content: {
    paddingHorizontal: SPACING.lg,
    paddingTop: SPACING.md,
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
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 11,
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
  divider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: COLORS.divider,
    marginLeft: 14,
  },
  pillRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  horizontalPills: {
    gap: 8,
    paddingRight: 8,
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
  resetButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    marginTop: 20,
    paddingVertical: 13,
    borderRadius: BORDER_RADIUS.md,
    backgroundColor: COLORS.bgSecondary,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  resetButtonText: {
    color: COLORS.textSecondary,
    fontSize: 13.5,
    fontWeight: FONT_WEIGHTS.semibold,
  },
});
