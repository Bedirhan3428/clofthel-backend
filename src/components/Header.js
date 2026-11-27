import React, { useContext, useState, useEffect } from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { Image } from 'expo-image';
import { useNavigation, useIsFocused } from '@react-navigation/native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { COLORS, SPACING, FONT_SIZES, FONT_WEIGHTS } from '../constants/theme';
import { AuthContext } from '../context/AuthContext';
import { getNotifications } from '../services/api';

export default function Header() {
  const navigation = useNavigation();
  const isFocused = useIsFocused();
  const { user, isBotBypassed } = useContext(AuthContext);
  const [unreadCount, setUnreadCount] = useState(0);

  useEffect(() => {
    if (user && isFocused) {
      getNotifications(1, 1)
        .then((data) => {
          if (data && data.success) {
            setUnreadCount(data.unreadCount || 0);
          }
        })
        .catch((err) => console.log('Header notification error:', err.message));
    }
  }, [user, isFocused]);

  const handleProfilePress = () => {
    if (user) {
      navigation.navigate('Profile');
    } else {
      navigation.navigate('Login');
    }
  };

  return (
    <View style={styles.container}>
      {/* ── Brand ───────────────────────────────────── */}
      <View style={styles.logoContainer}>
        <Image
          source={require('../../assets/mainLogo.png')}
          style={styles.logoMark}
          contentFit="contain"
        />
        <Text style={styles.logoText}>
          lof
          <Text style={[styles.logoAccent, { color: isBotBypassed ? COLORS.accent : COLORS.textPrimary }]}>
            thel
          </Text>
        </Text>
      </View>

      {/* ── Actions ─────────────────────────────────── */}
      <View style={styles.actions}>
        <TouchableOpacity
          style={styles.iconButton}
          activeOpacity={0.7}
          onPress={() => navigation.navigate('Search')}
        >
          <Ionicons name="search-outline" size={20} color={COLORS.textPrimary} />
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.iconButton}
          activeOpacity={0.7}
          onPress={() => {
            if (user) {
              navigation.navigate('Notifications');
            } else {
              navigation.navigate('Login');
            }
          }}
        >
          <Ionicons name="notifications-outline" size={20} color={COLORS.textPrimary} />
          {unreadCount > 0 && (
            <View style={styles.badge}>
              <Text style={styles.badgeText}>{unreadCount > 9 ? '9+' : unreadCount}</Text>
            </View>
          )}
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.profileButton}
          activeOpacity={0.75}
          onPress={handleProfilePress}
        >
          {user ? (
            user.avatar ? (
              <Image source={{ uri: user.avatar }} style={styles.headerAvatar} contentFit="cover" contentPosition="top" />
            ) : (
              <Text style={styles.avatarInitial}>
                {user.name ? user.name.charAt(0).toUpperCase() : 'U'}
              </Text>
            )
          ) : (
            <Ionicons name="person-outline" size={17} color={COLORS.textPrimary} />
          )}
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: SPACING.lg,
    paddingTop: SPACING.sm,
    paddingBottom: SPACING.sm,
  },
  logoContainer: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  logoMark: {
    width: 34,
    height: 34,
  },
  logoText: {
    marginLeft: -3,
    fontSize: 23,
    fontWeight: FONT_WEIGHTS.heavy,
    color: COLORS.textPrimary,
    letterSpacing: -0.4,
  },
  logoAccent: {
    color: COLORS.accent,
  },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  iconButton: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: 'rgba(20, 20, 24, 0.72)',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.10)',
  },
  profileButton: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: 'rgba(20, 20, 24, 0.72)',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.16)',
    overflow: 'hidden',
  },
  headerAvatar: {
    width: '100%',
    height: '100%',
  },
  avatarInitial: {
    color: COLORS.textPrimary,
    fontSize: FONT_SIZES.body,
    fontWeight: FONT_WEIGHTS.bold,
  },
  badge: {
    position: 'absolute',
    top: -2,
    right: -2,
    backgroundColor: COLORS.accent,
    borderRadius: 9,
    minWidth: 17,
    height: 17,
    paddingHorizontal: 3,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: COLORS.bgPrimary,
  },
  badgeText: {
    color: '#FFF',
    fontSize: 9,
    fontWeight: FONT_WEIGHTS.bold,
  },
});
