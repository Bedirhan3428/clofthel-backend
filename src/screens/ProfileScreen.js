import React, { useContext, useState, useCallback, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  ActivityIndicator,
  Modal,
  TextInput,
  Switch,
  StatusBar,
} from 'react-native';
import { Image } from 'expo-image';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useIsFocused } from '@react-navigation/native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { AuthContext } from '../context/AuthContext';
import { COLORS, SPACING, FONT_WEIGHTS, BORDER_RADIUS } from '../constants/theme';
import {
  getProfileData,
  createCustomList,
  deleteCustomList,
  updateAvatar,
  toggleFavoritesNotificationsApi,
  toggleListNotificationsApi,
  removeFromHistoryApi,
} from '../services/api';
import {
  getLocalContinueWatching,
  removeLocalContinueWatching,
  mergeContinueWatching,
} from '../services/continueWatchingService';
import ContinueWatchingRow from '../components/ContinueWatchingRow';
import { AVATAR_LIST } from '../constants/avatars';
import { APP_VERSION } from '../constants/config';

export default function ProfileScreen({ navigation }) {
  const isFocused = useIsFocused();
  const { user, logout, updateUserAvatar } = useContext(AuthContext);

  const [profileData, setProfileData] = useState(null);
  const [continueWatching, setContinueWatching] = useState([]);
  const [loading, setLoading] = useState(true);

  const [isModalVisible, setModalVisible] = useState(false);
  const [newListName, setNewListName] = useState('');
  const [isAvatarModalVisible, setAvatarModalVisible] = useState(false);
  const [selectedAvatarCategory, setSelectedAvatarCategory] = useState('Tümü');
  const [avatarError, setAvatarError] = useState(false);

  const fetchProfile = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    try {
      const [data, localCw] = await Promise.all([
        getProfileData().catch(() => null),
        getLocalContinueWatching().catch(() => []),
      ]);
      if (data) setProfileData(data);
      setContinueWatching(mergeContinueWatching(localCw, data?.watchHistory || []));
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    if (isFocused && user) {
      fetchProfile();
    }
  }, [isFocused, user, fetchProfile]);

  const handleCreateList = async () => {
    if (!newListName.trim()) return;
    const res = await createCustomList(newListName.trim());
    if (res) {
      setNewListName('');
      setModalVisible(false);
      fetchProfile();
    }
  };

  const handleDeleteList = async (listId) => {
    const res = await deleteCustomList(listId);
    if (res) fetchProfile();
  };

  const handleSelectAvatar = async (imageUrl) => {
    setAvatarError(false);
    const res = await updateAvatar(imageUrl);
    if (res) {
      setAvatarModalVisible(false);
      updateUserAvatar(imageUrl);
      setProfileData((prev) => (prev ? { ...prev, avatar: imageUrl } : { avatar: imageUrl }));
      fetchProfile();
    }
  };

  const toggleFavoritesNotifications = async (newValue) => {
    try {
      setProfileData((prev) => ({ ...prev, notifyOnFavorites: newValue }));
      await toggleFavoritesNotificationsApi(newValue);
    } catch {
      setProfileData((prev) => ({ ...prev, notifyOnFavorites: !newValue }));
    }
  };

  const toggleListNotifications = async (listId, newValue) => {
    try {
      setProfileData((prev) => ({
        ...prev,
        customLists: (prev?.customLists || []).map((l) =>
          l._id === listId ? { ...l, notificationsEnabled: newValue } : l
        ),
      }));
      await toggleListNotificationsApi(listId, newValue);
    } catch {
      fetchProfile();
    }
  };

  const handleContinuePress = useCallback(
    (item) => {
      const animePayload = item.rawAnime || {
        _id: item.animeId,
        anilist_id: item.anilistId,
        id: item.anilistId || item.animeId,
        title: item.animeTitle,
        coverImage: item.coverImage,
        bannerImage: item.bannerImage,
      };
      const canDirectResume = Boolean(
        item.streamUrl ||
          item.episodeUrl ||
          (item.animeId && /^[a-fA-F0-9]{24}$/.test(String(item.animeId)))
      );
      if (canDirectResume) {
        navigation.navigate('Resolve', {
          animeId: item.animeId,
          anilistId: item.anilistId,
          episodeNumber: item.episodeNumber || 1,
          episodeTitle: item.episodeTitle || `${item.episodeNumber || 1}. Bölüm`,
          animeTitle: item.animeTitle,
          episodeUrl: item.episodeUrl || null,
          cachedStreamUrl: item.streamUrl || null,
          cachedFansub: item.fansub || null,
          startAt: item.currentTime || 0,
          episodes: item.episodes || [],
          seasons: item.seasons || [],
          anime: animePayload,
        });
      } else {
        navigation.navigate('AnimeDetail', { anime: animePayload });
      }
    },
    [navigation]
  );

  const handleRemoveContinue = useCallback(async (item) => {
    const targetKey = item.key || item.anilistId || item.animeId;
    setContinueWatching((prev) =>
      prev.filter(
        (entry) => String(entry.key || entry.anilistId || entry.animeId) !== String(targetKey)
      )
    );
    await Promise.all([
      removeLocalContinueWatching(targetKey),
      removeFromHistoryApi(targetKey),
    ]);
  }, []);

  const handleLogout = () => {
    logout();
    navigation.replace('Home');
  };

  if (!user) {
    return (
      <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
        <StatusBar barStyle="light-content" backgroundColor={COLORS.bgPrimary} />
        <View style={styles.header}>
          <TouchableOpacity style={styles.circleBtn} onPress={() => navigation.goBack()} activeOpacity={0.7}>
            <Ionicons name="chevron-back" size={22} color={COLORS.textPrimary} />
          </TouchableOpacity>
          <Text style={styles.headerTitle}>Profil</Text>
          <View style={{ width: 38 }} />
        </View>
        <View style={styles.emptyCenter}>
          <Text style={styles.emptyText}>Giriş yapılmadı.</Text>
          <TouchableOpacity
            style={styles.loginPillBtn}
            activeOpacity={0.85}
            onPress={() => navigation.navigate('Login')}
          >
            <Text style={styles.loginPillText}>Giriş Yap</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  const avatarUri =
    profileData?.avatar &&
    profileData.avatar !== 'no-photo.jpg' &&
    profileData.avatar.startsWith('http') &&
    !avatarError
      ? profileData.avatar
      : user?.avatar && user.avatar.startsWith('http') && !avatarError
        ? user.avatar
        : null;

  const favCount = profileData?.favorites?.length || 0;
  const listCount = profileData?.customLists?.length || 0;
  const cwCount = continueWatching.length;

  return (
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
      <StatusBar barStyle="light-content" backgroundColor={COLORS.bgPrimary} />

      {/* ── Top Bar ─────────────────────────────────── */}
      <View style={styles.header}>
        <TouchableOpacity style={styles.circleBtn} onPress={() => navigation.goBack()} activeOpacity={0.7}>
          <Ionicons name="chevron-back" size={22} color={COLORS.textPrimary} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Profil</Text>
        <TouchableOpacity
          style={styles.circleBtn}
          onPress={() => navigation.navigate('Settings')}
          activeOpacity={0.7}
        >
          <Ionicons name="settings-outline" size={19} color={COLORS.textPrimary} />
        </TouchableOpacity>
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scrollContent}>
        {/* ── Minimal Profile Identity Card ──────────── */}
        <View style={styles.profileCard}>
          <TouchableOpacity
            style={styles.avatarWrapper}
            activeOpacity={0.8}
            onPress={() => {
              setAvatarError(false);
              setAvatarModalVisible(true);
            }}
          >
            {avatarUri ? (
              <Image
                source={{ uri: avatarUri }}
                style={styles.avatarImage}
                contentFit="cover"
                contentPosition="top"
                onError={() => setAvatarError(true)}
              />
            ) : (
              <Text style={styles.avatarLetter}>
                {user?.name ? user.name.charAt(0).toUpperCase() : 'U'}
              </Text>
            )}
            <View style={styles.cameraDot}>
              <Ionicons name="camera" size={11} color={COLORS.textPrimary} />
            </View>
          </TouchableOpacity>

          <View style={styles.identityText}>
            <Text style={styles.userName} numberOfLines={1}>
              {user.name || 'Kullanıcı'}
            </Text>
            <Text style={styles.userEmail} numberOfLines={1}>
              {user.email}
            </Text>
          </View>
        </View>

        {/* ── Compact Stats Strip ────────────────────── */}
        <View style={styles.statsRow}>
          <View style={styles.statBox}>
            <Text style={styles.statValue}>{cwCount}</Text>
            <Text style={styles.statLabel}>İzlenen</Text>
          </View>
          <View style={styles.statDivider} />
          <View style={styles.statBox}>
            <Text style={styles.statValue}>{favCount}</Text>
            <Text style={styles.statLabel}>Favori</Text>
          </View>
          <View style={styles.statDivider} />
          <View style={styles.statBox}>
            <Text style={styles.statValue}>{listCount}</Text>
            <Text style={styles.statLabel}>Liste</Text>
          </View>
        </View>

        {/* ── İzlemeye Devam Et (16:9 Resume Cards) ─── */}
        {continueWatching.length > 0 && (
          <View style={styles.cwWrapper}>
            <ContinueWatchingRow
              data={continueWatching}
              onPress={handleContinuePress}
              onRemove={handleRemoveContinue}
            />
          </View>
        )}

        {/* ── Favorilerim ────────────────────────────── */}
        <View style={styles.sectionBlock}>
          <View style={styles.sectionHeaderRow}>
            <Text style={styles.sectionTitle}>Favorilerim</Text>
            <View style={styles.notifToggleRow}>
              <Ionicons name="notifications-outline" size={14} color={COLORS.textMuted} />
              <Switch
                value={profileData?.notifyOnFavorites !== false}
                onValueChange={toggleFavoritesNotifications}
                trackColor={{ false: 'rgba(255,255,255,0.12)', true: COLORS.accent }}
                thumbColor="#FFFFFF"
                style={{ transform: [{ scaleX: 0.78 }, { scaleY: 0.78 }] }}
              />
            </View>
          </View>

          {loading ? (
            <ActivityIndicator size="small" color={COLORS.textSecondary} style={styles.loader} />
          ) : profileData?.favorites?.length > 0 ? (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.posterRow}
            >
              {profileData.favorites.map((anime, index) => {
                if (!anime) return null;
                const animeName =
                  anime.title_english ||
                  anime.title ||
                  anime.orijinal_ad ||
                  anime.tranimeizle_slug?.replace(/-/g, ' ') ||
                  'Anime';
                const animeImage =
                  anime.coverImage || anime.cover_image || anime.bannerImage || anime.banner_image;
                return (
                  <TouchableOpacity
                    key={anime._id || index}
                    style={styles.posterCard}
                    activeOpacity={0.82}
                    onPress={() =>
                      navigation.navigate('AnimeDetail', {
                        anime: {
                          ...anime,
                          _id: anime.anilist_id || anime._id,
                          id: anime.anilist_id || anime._id,
                          mongo_id: anime._id,
                          anilist_id: anime.anilist_id,
                          title: animeName,
                        },
                      })
                    }
                  >
                    <View style={styles.posterFrame}>
                      {animeImage ? (
                        <Image source={{ uri: animeImage }} style={styles.posterImage} contentFit="cover" />
                      ) : (
                        <View style={styles.posterPlaceholder}>
                          <Ionicons name="film-outline" size={22} color={COLORS.textMuted} />
                        </View>
                      )}
                    </View>
                    <Text style={styles.posterTitle} numberOfLines={2}>
                      {animeName}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          ) : (
            <Text style={styles.emptyMuted}>Henüz favori eklenmedi.</Text>
          )}
        </View>

        {/* ── Özel Listelerim ────────────────────────── */}
        <View style={styles.sectionBlock}>
          <View style={styles.sectionHeaderRow}>
            <Text style={styles.sectionTitle}>Listelerim</Text>
            <TouchableOpacity
              style={styles.newListBtn}
              activeOpacity={0.75}
              onPress={() => setModalVisible(true)}
            >
              <Ionicons name="add" size={15} color={COLORS.bgPrimary} />
              <Text style={styles.newListText}>Yeni Liste</Text>
            </TouchableOpacity>
          </View>

          {loading ? (
            <ActivityIndicator size="small" color={COLORS.textSecondary} style={styles.loader} />
          ) : profileData?.customLists?.length > 0 ? (
            profileData.customLists.map((list, listIndex) => (
              <View key={list._id || listIndex} style={styles.listCard}>
                <View style={styles.listCardHeader}>
                  <Text style={styles.listCardTitle} numberOfLines={1}>
                    {list.name}
                  </Text>
                  <View style={styles.listCardActions}>
                    <Switch
                      value={!!list.notificationsEnabled}
                      onValueChange={(val) => toggleListNotifications(list._id, val)}
                      trackColor={{ false: 'rgba(255,255,255,0.12)', true: COLORS.accent }}
                      thumbColor="#FFFFFF"
                      style={{ transform: [{ scaleX: 0.72 }, { scaleY: 0.72 }] }}
                    />
                    <TouchableOpacity
                      onPress={() => handleDeleteList(list._id)}
                      hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                    >
                      <Ionicons name="trash-outline" size={16} color={COLORS.textMuted} />
                    </TouchableOpacity>
                  </View>
                </View>

                {list.animes && list.animes.length > 0 ? (
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={styles.listPosterRow}
                  >
                    {list.animes.map((anime, index) => {
                      if (!anime) return null;
                      const animeName =
                        anime.title_english ||
                        anime.title ||
                        anime.orijinal_ad ||
                        anime.tranimeizle_slug?.replace(/-/g, ' ') ||
                        'Anime';
                      const animeImage =
                        anime.coverImage ||
                        anime.cover_image ||
                        anime.bannerImage ||
                        anime.banner_image;
                      return (
                        <TouchableOpacity
                          key={anime._id || index}
                          style={styles.miniPosterCard}
                          activeOpacity={0.82}
                          onPress={() =>
                            navigation.navigate('AnimeDetail', {
                              anime: {
                                ...anime,
                                _id: anime.anilist_id || anime._id,
                                id: anime.anilist_id || anime._id,
                                mongo_id: anime._id,
                                anilist_id: anime.anilist_id,
                                title: animeName,
                              },
                            })
                          }
                        >
                          <View style={styles.miniPosterFrame}>
                            {animeImage ? (
                              <Image
                                source={{ uri: animeImage }}
                                style={styles.posterImage}
                                contentFit="cover"
                              />
                            ) : (
                              <View style={styles.posterPlaceholder}>
                                <Ionicons name="film-outline" size={18} color={COLORS.textMuted} />
                              </View>
                            )}
                          </View>
                          <Text style={styles.miniPosterTitle} numberOfLines={1}>
                            {animeName}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </ScrollView>
                ) : (
                  <Text style={styles.emptyListHint}>Liste boş.</Text>
                )}
              </View>
            ))
          ) : (
            <Text style={styles.emptyMuted}>Henüz özel liste yok.</Text>
          )}
        </View>

        {/* ── Quick Actions Group ────────────────────── */}
        <View style={styles.menuGroup}>
          <TouchableOpacity
            style={styles.menuRow}
            activeOpacity={0.7}
            onPress={() => navigation.navigate('Settings')}
          >
            <View style={styles.menuLeft}>
              <Ionicons name="settings-outline" size={19} color={COLORS.textSecondary} />
              <Text style={styles.menuText}>Ayarlar</Text>
            </View>
            <Ionicons name="chevron-forward" size={17} color={COLORS.textMuted} />
          </TouchableOpacity>

          <View style={styles.menuDivider} />

          <TouchableOpacity style={styles.menuRow} activeOpacity={0.7} onPress={handleLogout}>
            <View style={styles.menuLeft}>
              <Ionicons name="log-out-outline" size={19} color={COLORS.error} />
              <Text style={styles.logoutText}>Çıkış Yap</Text>
            </View>
          </TouchableOpacity>
        </View>

        <Text style={styles.versionText}>Clofthel v{APP_VERSION}</Text>
      </ScrollView>

      {/* ── Create List Modal ──────────────────────── */}
      <Modal visible={isModalVisible} transparent animationType="fade" onRequestClose={() => setModalVisible(false)}>
        <TouchableOpacity
          style={styles.modalOverlay}
          activeOpacity={1}
          onPress={() => setModalVisible(false)}
        >
          <TouchableOpacity activeOpacity={1} style={styles.dialogCard}>
            <Text style={styles.dialogTitle}>Yeni Liste</Text>
            <TextInput
              style={styles.dialogInput}
              placeholder="Liste adı"
              placeholderTextColor={COLORS.textMuted}
              value={newListName}
              onChangeText={setNewListName}
              autoFocus
            />
            <View style={styles.dialogActions}>
              <TouchableOpacity
                style={styles.dialogBtnGhost}
                activeOpacity={0.75}
                onPress={() => setModalVisible(false)}
              >
                <Text style={styles.dialogBtnGhostText}>İptal</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.dialogBtnPrimary}
                activeOpacity={0.85}
                onPress={handleCreateList}
              >
                <Text style={styles.dialogBtnPrimaryText}>Oluştur</Text>
              </TouchableOpacity>
            </View>
          </TouchableOpacity>
        </TouchableOpacity>
      </Modal>

      {/* ── Avatar Picker Bottom Sheet ─────────────── */}
      <Modal
        visible={isAvatarModalVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setAvatarModalVisible(false)}
      >
        <TouchableOpacity
          style={styles.sheetOverlay}
          activeOpacity={1}
          onPress={() => setAvatarModalVisible(false)}
        >
          <TouchableOpacity activeOpacity={1} style={styles.avatarSheet}>
            <View style={styles.sheetHandle} />
            <View style={styles.sheetHeader}>
              <Text style={styles.sheetTitle}>Avatar Seç</Text>
              <TouchableOpacity
                style={styles.sheetCloseBtn}
                onPress={() => setAvatarModalVisible(false)}
              >
                <Ionicons name="close" size={18} color={COLORS.textSecondary} />
              </TouchableOpacity>
            </View>

            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.avatarCategoryBar}
              style={styles.avatarCategoryScroll}
            >
              {['Tümü', ...AVATAR_LIST.map((g) => g.category)].map((cat) => {
                const active = selectedAvatarCategory === cat;
                return (
                  <TouchableOpacity
                    key={cat}
                    style={[styles.avatarCatPill, active && styles.avatarCatPillActive]}
                    activeOpacity={0.75}
                    onPress={() => setSelectedAvatarCategory(cat)}
                  >
                    <Text style={[styles.avatarCatText, active && styles.avatarCatTextActive]}>
                      {cat}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>

            <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.avatarScroll}>
              {AVATAR_LIST.filter(
                (g) => selectedAvatarCategory === 'Tümü' || g.category === selectedAvatarCategory
              ).map((group, idx) => (
                <View key={group.category || idx} style={styles.avatarGroup}>
                  {selectedAvatarCategory === 'Tümü' && (
                    <Text style={styles.avatarGroupTitle}>{group.category}</Text>
                  )}
                  <View style={styles.avatarGrid}>
                    {group.characters.map((char, cIdx) => {
                      const isSelected = avatarUri === char.imageUrl;
                      return (
                        <TouchableOpacity
                          key={char.imageUrl || cIdx}
                          style={styles.avatarItemWrap}
                          activeOpacity={0.8}
                          onPress={() => handleSelectAvatar(char.imageUrl)}
                        >
                          <View style={[styles.avatarChoice, isSelected && styles.avatarChoiceSelected]}>
                            <Image
                              source={{ uri: char.imageUrl }}
                              style={styles.avatarChoiceImg}
                              contentFit="cover"
                              contentPosition="top"
                              cachePolicy="memory-disk"
                            />
                            {isSelected && (
                              <View style={styles.avatarCheck}>
                                <Ionicons name="checkmark" size={12} color={COLORS.bgPrimary} />
                              </View>
                            )}
                          </View>
                          <Text
                            style={[styles.avatarCharName, isSelected && styles.avatarCharNameActive]}
                            numberOfLines={1}
                          >
                            {char.name}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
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
  emptyCenter: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    gap: 14,
  },
  emptyText: {
    color: COLORS.textSecondary,
    fontSize: 14,
  },
  loginPillBtn: {
    backgroundColor: COLORS.textPrimary,
    paddingHorizontal: 24,
    paddingVertical: 11,
    borderRadius: BORDER_RADIUS.pill,
  },
  loginPillText: {
    color: COLORS.bgPrimary,
    fontSize: 14,
    fontWeight: FONT_WEIGHTS.bold,
  },
  scrollContent: {
    paddingTop: SPACING.lg,
    paddingBottom: 36,
  },

  // ── Profile Identity ──────────────────────────
  profileCard: {
    flexDirection: 'row',
    alignItems: 'center',
    marginHorizontal: SPACING.lg,
    marginBottom: 14,
    padding: 14,
    borderRadius: BORDER_RADIUS.lg,
    backgroundColor: COLORS.bgSecondary,
    borderWidth: 1,
    borderColor: COLORS.border,
    gap: 14,
  },
  avatarWrapper: {
    width: 62,
    height: 62,
    borderRadius: 31,
    backgroundColor: COLORS.bgElevated,
    borderWidth: 1.5,
    borderColor: 'rgba(255, 255, 255, 0.16)',
    justifyContent: 'center',
    alignItems: 'center',
    position: 'relative',
  },
  avatarImage: {
    width: '100%',
    height: '100%',
    borderRadius: 31,
  },
  avatarLetter: {
    color: COLORS.textPrimary,
    fontSize: 24,
    fontWeight: FONT_WEIGHTS.heavy,
  },
  cameraDot: {
    position: 'absolute',
    bottom: -2,
    right: -2,
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: COLORS.bgElevated,
    borderWidth: 1.5,
    borderColor: COLORS.bgPrimary,
    justifyContent: 'center',
    alignItems: 'center',
  },
  identityText: {
    flex: 1,
  },
  userName: {
    color: COLORS.textPrimary,
    fontSize: 18,
    fontWeight: FONT_WEIGHTS.bold,
    letterSpacing: -0.3,
  },
  userEmail: {
    color: COLORS.textSecondary,
    fontSize: 13,
    marginTop: 2,
  },

  // ── Stats Row ─────────────────────────────────
  statsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginHorizontal: SPACING.lg,
    marginBottom: SPACING.xxl,
    paddingVertical: 12,
    borderRadius: BORDER_RADIUS.lg,
    backgroundColor: COLORS.bgSecondary,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  statBox: {
    flex: 1,
    alignItems: 'center',
  },
  statValue: {
    color: COLORS.textPrimary,
    fontSize: 17,
    fontWeight: FONT_WEIGHTS.bold,
  },
  statLabel: {
    color: COLORS.textMuted,
    fontSize: 11.5,
    marginTop: 2,
  },
  statDivider: {
    width: StyleSheet.hairlineWidth,
    height: 26,
    backgroundColor: COLORS.divider,
  },

  // ── Continue Watching Wrapper ─────────────────
  cwWrapper: {
    marginBottom: 4,
  },

  // ── Sections ──────────────────────────────────
  sectionBlock: {
    marginBottom: SPACING.xxl,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: SPACING.lg,
    marginBottom: SPACING.md,
  },
  sectionTitle: {
    color: COLORS.textPrimary,
    fontSize: 17,
    fontWeight: FONT_WEIGHTS.bold,
    letterSpacing: -0.3,
  },
  notifToggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  loader: {
    marginVertical: 14,
  },
  emptyMuted: {
    color: COLORS.textMuted,
    fontSize: 13,
    paddingHorizontal: SPACING.lg,
  },

  // ── Favorites Poster Row ──────────────────────
  posterRow: {
    paddingHorizontal: SPACING.lg,
    gap: 12,
  },
  posterCard: {
    width: 116,
  },
  posterFrame: {
    width: 116,
    height: 172,
    borderRadius: BORDER_RADIUS.md,
    overflow: 'hidden',
    backgroundColor: COLORS.bgCard,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  posterImage: {
    width: '100%',
    height: '100%',
  },
  posterPlaceholder: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.bgElevated,
  },
  posterTitle: {
    color: COLORS.textPrimary,
    fontSize: 12.5,
    fontWeight: FONT_WEIGHTS.semibold,
    marginTop: 6,
    lineHeight: 16,
  },

  // ── Custom Lists ──────────────────────────────
  newListBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: COLORS.textPrimary,
    paddingHorizontal: 11,
    paddingVertical: 5,
    borderRadius: BORDER_RADIUS.pill,
  },
  newListText: {
    color: COLORS.bgPrimary,
    fontSize: 12,
    fontWeight: FONT_WEIGHTS.bold,
  },
  listCard: {
    marginHorizontal: SPACING.lg,
    marginBottom: 12,
    padding: 12,
    borderRadius: BORDER_RADIUS.lg,
    backgroundColor: COLORS.bgSecondary,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  listCardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  listCardTitle: {
    flex: 1,
    color: COLORS.textPrimary,
    fontSize: 14.5,
    fontWeight: FONT_WEIGHTS.semibold,
    marginRight: 8,
  },
  listCardActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  listPosterRow: {
    gap: 10,
  },
  miniPosterCard: {
    width: 92,
  },
  miniPosterFrame: {
    width: 92,
    height: 136,
    borderRadius: 9,
    overflow: 'hidden',
    backgroundColor: COLORS.bgCard,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  miniPosterTitle: {
    color: COLORS.textSecondary,
    fontSize: 11.5,
    fontWeight: FONT_WEIGHTS.medium,
    marginTop: 5,
  },
  emptyListHint: {
    color: COLORS.textMuted,
    fontSize: 12.5,
  },

  // ── Action Group ──────────────────────────────
  menuGroup: {
    marginHorizontal: SPACING.lg,
    borderRadius: BORDER_RADIUS.lg,
    backgroundColor: COLORS.bgSecondary,
    borderWidth: 1,
    borderColor: COLORS.border,
    overflow: 'hidden',
  },
  menuRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 14,
  },
  menuLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  menuText: {
    color: COLORS.textPrimary,
    fontSize: 14.5,
    fontWeight: FONT_WEIGHTS.medium,
  },
  logoutText: {
    color: COLORS.error,
    fontSize: 14.5,
    fontWeight: FONT_WEIGHTS.semibold,
  },
  menuDivider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: COLORS.divider,
    marginLeft: 45,
  },
  versionText: {
    color: COLORS.textMuted,
    fontSize: 11.5,
    textAlign: 'center',
    marginTop: 22,
  },

  // ── Create List Dialog ────────────────────────
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.72)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: SPACING.xl,
  },
  dialogCard: {
    width: '100%',
    backgroundColor: COLORS.bgSecondary,
    borderRadius: BORDER_RADIUS.xl,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: SPACING.xl,
  },
  dialogTitle: {
    color: COLORS.textPrimary,
    fontSize: 17,
    fontWeight: FONT_WEIGHTS.bold,
    marginBottom: 14,
  },
  dialogInput: {
    backgroundColor: COLORS.bgCard,
    borderRadius: BORDER_RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 14,
    paddingVertical: 11,
    color: COLORS.textPrimary,
    fontSize: 14,
    marginBottom: 16,
  },
  dialogActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 10,
  },
  dialogBtnGhost: {
    paddingHorizontal: 16,
    paddingVertical: 9,
    borderRadius: BORDER_RADIUS.pill,
  },
  dialogBtnGhostText: {
    color: COLORS.textSecondary,
    fontSize: 13.5,
    fontWeight: FONT_WEIGHTS.semibold,
  },
  dialogBtnPrimary: {
    backgroundColor: COLORS.textPrimary,
    paddingHorizontal: 18,
    paddingVertical: 9,
    borderRadius: BORDER_RADIUS.pill,
  },
  dialogBtnPrimaryText: {
    color: COLORS.bgPrimary,
    fontSize: 13.5,
    fontWeight: FONT_WEIGHTS.bold,
  },

  // ── Avatar Sheet ──────────────────────────────
  sheetOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.74)',
    justifyContent: 'flex-end',
  },
  avatarSheet: {
    backgroundColor: COLORS.bgSecondary,
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    borderTopWidth: 1,
    borderColor: COLORS.border,
    paddingTop: 10,
    maxHeight: '78%',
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
  avatarCategoryScroll: {
    flexGrow: 0,
    marginBottom: 12,
  },
  avatarCategoryBar: {
    paddingHorizontal: SPACING.xl,
    gap: 8,
  },
  avatarCatPill: {
    paddingHorizontal: 13,
    paddingVertical: 6,
    borderRadius: BORDER_RADIUS.pill,
    backgroundColor: COLORS.bgCard,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  avatarCatPillActive: {
    backgroundColor: COLORS.textPrimary,
    borderColor: COLORS.textPrimary,
  },
  avatarCatText: {
    color: COLORS.textSecondary,
    fontSize: 12,
    fontWeight: FONT_WEIGHTS.medium,
  },
  avatarCatTextActive: {
    color: COLORS.bgPrimary,
    fontWeight: FONT_WEIGHTS.bold,
  },
  avatarScroll: {
    paddingHorizontal: SPACING.lg,
    paddingBottom: 34,
  },
  avatarGroup: {
    marginBottom: 20,
  },
  avatarGroupTitle: {
    color: COLORS.textMuted,
    fontSize: 12,
    fontWeight: FONT_WEIGHTS.semibold,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
    marginBottom: 12,
    paddingHorizontal: 4,
  },
  avatarGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
  },
  avatarItemWrap: {
    width: '30.5%',
    alignItems: 'center',
    marginBottom: 4,
  },
  avatarChoice: {
    width: 78,
    height: 78,
    borderRadius: 39,
    overflow: 'hidden',
    backgroundColor: COLORS.bgCard,
    borderWidth: 2,
    borderColor: 'rgba(255, 255, 255, 0.10)',
    position: 'relative',
  },
  avatarChoiceSelected: {
    borderColor: COLORS.textPrimary,
    borderWidth: 2.5,
  },
  avatarChoiceImg: {
    width: '100%',
    height: '100%',
  },
  avatarCharName: {
    color: COLORS.textSecondary,
    fontSize: 11.5,
    fontWeight: FONT_WEIGHTS.medium,
    marginTop: 6,
    textAlign: 'center',
  },
  avatarCharNameActive: {
    color: COLORS.textPrimary,
    fontWeight: FONT_WEIGHTS.bold,
  },
  avatarCheck: {
    position: 'absolute',
    bottom: 2,
    right: 2,
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: COLORS.textPrimary,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
