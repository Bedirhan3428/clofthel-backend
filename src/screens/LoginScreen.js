import React, { useState, useContext, useRef, useEffect } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Modal,
  StatusBar,
  Pressable,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Ionicons from '@expo/vector-icons/Ionicons';
import * as WebBrowser from 'expo-web-browser';
import { AuthContext } from '../context/AuthContext';
import { COLORS, SPACING, FONT_WEIGHTS, BORDER_RADIUS } from '../constants/theme';
import { API_BASE_URL } from '../constants/config';
import { apiFetch } from '../services/api';
import { useAlert } from '../context/AlertContext';
import { Linking } from 'react-native';

let GoogleSignin = null;
try {
  GoogleSignin = require('@react-native-google-signin/google-signin').GoogleSignin;
} catch {}

WebBrowser.maybeCompleteAuthSession();

export default function LoginScreen({ navigation }) {
  const { login, googleLogin, completeExternalLogin, forgotPassword, resetPassword } = useContext(AuthContext);
  const { showAlert } = useAlert();
  const desktopPollRef = useRef(null);

  useEffect(() => {
    return () => {
      if (desktopPollRef.current) clearInterval(desktopPollRef.current);
    };
  }, []);

  useEffect(() => {
    if (GoogleSignin && typeof GoogleSignin.configure === 'function') {
      try {
        GoogleSignin.configure({
          webClientId: '732024089569-c3cnb2soqe1me7ilp5k714nh7crdgth3.apps.googleusercontent.com',
        });
      } catch {}
    }
  }, []);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [focusedField, setFocusedField] = useState(null);
  const [errorMsg, setErrorMsg] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  const passwordRef = useRef(null);

  // ── Forgot Password Step Modal (1: Email, 2: OTP + New Password) ─
  const [isForgotVisible, setForgotVisible] = useState(false);
  const [forgotStep, setForgotStep] = useState(1);
  const [forgotEmail, setForgotEmail] = useState('');
  const [forgotCode, setForgotCode] = useState('');
  const [forgotNewPassword, setForgotNewPassword] = useState('');
  const [forgotError, setForgotError] = useState('');
  const [isForgotLoading, setIsForgotLoading] = useState(false);
  const [showForgotPassword, setShowForgotPassword] = useState(false);
  const forgotOtpRef = useRef(null);

  const handleOpenForgot = () => {
    setForgotEmail((email || '').trim().toLowerCase());
    setForgotCode('');
    setForgotNewPassword('');
    setForgotError('');
    setForgotStep(1);
    setForgotVisible(true);
  };

  const handleRequestResetCode = async () => {
    const clean = (forgotEmail || '').trim().toLowerCase();
    if (!clean) {
      setForgotError('E-posta adresinizi girin.');
      return;
    }
    setForgotError('');
    setIsForgotLoading(true);
    const result = await forgotPassword(clean);
    setIsForgotLoading(false);

    if (result.success) {
      setForgotStep(2);
    } else {
      setForgotError(result.error || 'Kod gönderilemedi.');
    }
  };

  const handleConfirmReset = async () => {
    const clean = (forgotEmail || '').trim().toLowerCase();
    if (forgotCode.trim().length !== 6) {
      setForgotError('6 haneli kodu girin.');
      return;
    }
    if (forgotNewPassword.length < 6) {
      setForgotError('Şifre en az 6 karakter olmalıdır.');
      return;
    }
    setForgotError('');
    setIsForgotLoading(true);
    const result = await resetPassword(clean, forgotCode.trim(), forgotNewPassword);
    setIsForgotLoading(false);

    if (result.success) {
      setForgotVisible(false);
      navigation.replace('Home');
    } else {
      setForgotError(result.error || 'Şifre sıfırlanamadı.');
    }
  };

  const handleLogin = async () => {
    const cleanEmail = (email || '').trim().toLowerCase();
    if (!cleanEmail || !password) {
      setErrorMsg('E-posta ve şifrenizi girin.');
      return;
    }

    setErrorMsg('');
    setIsLoading(true);
    const result = await login(cleanEmail, password);
    setIsLoading(false);

    if (result.success) {
      navigation.replace('Home');
    } else if (result.requiresVerification) {
      navigation.replace('Verification', { email: result.email || cleanEmail });
    } else {
      setErrorMsg(result.error || 'Giriş yapılamadı.');
    }
  };

  const handleGoogleLogin = async () => {
    // Desktop / Web: Open signed clofthel.com.tr/auth/desktop link in default browser & poll for completion
    if (Platform.OS === 'web') {
      try {
        setErrorMsg('');
        setIsLoading(true);
        const initRes = await apiFetch(`${API_BASE_URL}/auth/desktop-session/init`, { method: 'POST' });
        const initJson = await initRes.json();
        if (!initJson?.success || !initJson?.loginUrl) {
          setIsLoading(false);
          setErrorMsg(initJson?.error || 'Tarayıcı giriş bağlantısı oluşturulamadı.');
          return;
        }

        if (typeof window !== 'undefined' && window.__CLOFTHEL_DESKTOP__?.openExternal) {
          await window.__CLOFTHEL_DESKTOP__.openExternal(initJson.loginUrl);
        } else {
          await Linking.openURL(initJson.loginUrl);
        }

        if (desktopPollRef.current) clearInterval(desktopPollRef.current);
        let attempts = 0;
        desktopPollRef.current = setInterval(async () => {
          attempts++;
          if (attempts > 180) {
            clearInterval(desktopPollRef.current);
            desktopPollRef.current = null;
            setIsLoading(false);
            setErrorMsg('Giriş zaman aşımına uğradı. Tekrar deneyin.');
            return;
          }
          try {
            const pRes = await apiFetch(
              `${API_BASE_URL}/auth/desktop-session/poll?s=${encodeURIComponent(initJson.sessionId)}&sig=${encodeURIComponent(initJson.sig)}`
            );
            const pJson = await pRes.json();
            if (pJson?.status === 'completed' && pJson?.token && pJson?.user) {
              clearInterval(desktopPollRef.current);
              desktopPollRef.current = null;
              await completeExternalLogin(pJson.token, pJson.user);
              setIsLoading(false);
              navigation.replace('Home');
            } else if (pJson?.status === 'expired' || pJson?.status === 'invalid') {
              clearInterval(desktopPollRef.current);
              desktopPollRef.current = null;
              setIsLoading(false);
              setErrorMsg('Giriş bağlantısının süresi doldu.');
            }
          } catch {}
        }, 2000);
      } catch (e) {
        setIsLoading(false);
        setErrorMsg('Tarayıcı girişi başlatılamadı.');
      }
      return;
    }

    if (!GoogleSignin) {
      showAlert('Desteklenmiyor', 'Google ile giriş yalnızca derlenmiş uygulamada çalışır.');
      return;
    }
    try {
      setIsLoading(true);
      await GoogleSignin.hasPlayServices();
      try {
        await GoogleSignin.signOut();
      } catch {}
      const userInfo = await GoogleSignin.signIn();
      const idToken = userInfo.data?.idToken || userInfo.idToken;
      const result = await googleLogin(
        idToken,
        userInfo.data?.user?.email || userInfo.user?.email || '',
        userInfo.data?.user?.name || userInfo.user?.name || 'Kullanıcı',
        userInfo.data?.user?.photo || userInfo.user?.photo || ''
      );
      setIsLoading(false);
      if (result.success) {
        navigation.replace('Home');
      } else {
        setErrorMsg(result.error || 'Google ile giriş yapılamadı.');
      }
    } catch (error) {
      setIsLoading(false);
      if (error.code !== 'ASYNC_OP_IN_PROGRESS' && error.code !== 'SIGN_IN_CANCELLED') {
        setErrorMsg('Google ile giriş tamamlanamadı.');
      }
    }
  };

  return (
    <SafeAreaView style={styles.container} edges={['top', 'bottom', 'left', 'right']}>
      <StatusBar barStyle="light-content" backgroundColor={COLORS.bgPrimary} />

      <View style={styles.topBar}>
        <TouchableOpacity
          style={styles.backBtn}
          activeOpacity={0.7}
          onPress={() => (navigation.canGoBack() ? navigation.goBack() : navigation.replace('Home'))}
        >
          <Ionicons name="chevron-back" size={22} color={COLORS.textPrimary} />
        </TouchableOpacity>
      </View>

      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <View style={styles.body}>
          <Text style={styles.heading}>Giriş Yap</Text>

          <View style={styles.form}>
            <View style={[styles.inputBox, focusedField === 'email' && styles.inputBoxFocused]}>
              <TextInput
                style={styles.input}
                placeholder="E-posta"
                placeholderTextColor={COLORS.textMuted}
                value={email}
                onChangeText={(t) => {
                  setEmail(t);
                  if (errorMsg) setErrorMsg('');
                }}
                onFocus={() => setFocusedField('email')}
                onBlur={() => setFocusedField(null)}
                keyboardType="email-address"
                autoCapitalize="none"
                autoCorrect={false}
                returnKeyType="next"
                onSubmitEditing={() => passwordRef.current?.focus()}
              />
            </View>

            <View style={[styles.inputBox, focusedField === 'password' && styles.inputBoxFocused]}>
              <TextInput
                ref={passwordRef}
                style={styles.input}
                placeholder="Şifre"
                placeholderTextColor={COLORS.textMuted}
                value={password}
                onChangeText={(t) => {
                  setPassword(t);
                  if (errorMsg) setErrorMsg('');
                }}
                onFocus={() => setFocusedField('password')}
                onBlur={() => setFocusedField(null)}
                secureTextEntry={!showPassword}
                autoCapitalize="none"
                returnKeyType="done"
                onSubmitEditing={handleLogin}
              />
              <TouchableOpacity
                onPress={() => setShowPassword((prev) => !prev)}
                style={styles.eyeBtn}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              >
                <Ionicons
                  name={showPassword ? 'eye-off-outline' : 'eye-outline'}
                  size={19}
                  color={COLORS.textSecondary}
                />
              </TouchableOpacity>
            </View>

            <TouchableOpacity
              style={styles.forgotLink}
              onPress={handleOpenForgot}
              activeOpacity={0.7}
            >
              <Text style={styles.forgotLinkText}>Şifremi unuttum</Text>
            </TouchableOpacity>

            {!!errorMsg && (
              <View style={styles.errorRow}>
                <Ionicons name="alert-circle-outline" size={15} color={COLORS.error} />
                <Text style={styles.errorText}>{errorMsg}</Text>
              </View>
            )}

            <TouchableOpacity
              style={[
                styles.primaryBtn,
                (!email.trim() || !password || isLoading) && styles.primaryBtnDisabled,
              ]}
              activeOpacity={0.85}
              onPress={handleLogin}
              disabled={isLoading}
            >
              {isLoading ? (
                <ActivityIndicator color={COLORS.bgPrimary} size="small" />
              ) : (
                <Text style={styles.primaryBtnText}>Giriş Yap</Text>
              )}
            </TouchableOpacity>

            <View style={styles.dividerRow}>
              <View style={styles.dividerLine} />
              <Text style={styles.dividerLabel}>veya</Text>
              <View style={styles.dividerLine} />
            </View>

            <TouchableOpacity
              style={styles.secondaryBtn}
              activeOpacity={0.8}
              onPress={handleGoogleLogin}
              disabled={isLoading}
            >
              <Ionicons name="logo-google" size={18} color={COLORS.textPrimary} />
              <Text style={styles.secondaryBtnText}>Google ile giriş yap</Text>
            </TouchableOpacity>
          </View>
        </View>

        <View style={styles.footer}>
          <Text style={styles.footerText}>Hesabın yok mu? </Text>
          <TouchableOpacity onPress={() => navigation.navigate('Register')} activeOpacity={0.7}>
            <Text style={styles.footerLink}>Kayıt Ol</Text>
          </TouchableOpacity>
        </View>
      </KeyboardAvoidingView>

      {/* ── Şifremi Unuttum Sheet ─────────────────────── */}
      <Modal
        visible={isForgotVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setForgotVisible(false)}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          style={styles.sheetOverlay}
        >
          <Pressable style={styles.sheetBackdrop} onPress={() => setForgotVisible(false)} />
          <View style={styles.sheetCard}>
            <View style={styles.sheetHandle} />
            <View style={styles.sheetHeader}>
              <Text style={styles.sheetTitle}>
                {forgotStep === 1 ? 'Şifre Sıfırlama' : 'Yeni Şifre'}
              </Text>
              <TouchableOpacity
                onPress={() => setForgotVisible(false)}
                style={styles.sheetCloseBtn}
              >
                <Ionicons name="close" size={18} color={COLORS.textSecondary} />
              </TouchableOpacity>
            </View>

            {forgotStep === 1 ? (
              <>
                <View style={styles.inputBox}>
                  <TextInput
                    style={styles.input}
                    placeholder="E-posta adresin"
                    placeholderTextColor={COLORS.textMuted}
                    value={forgotEmail}
                    onChangeText={(t) => {
                      setForgotEmail(t);
                      if (forgotError) setForgotError('');
                    }}
                    keyboardType="email-address"
                    autoCapitalize="none"
                    autoFocus
                  />
                </View>

                {!!forgotError && (
                  <View style={styles.errorRow}>
                    <Ionicons name="alert-circle-outline" size={15} color={COLORS.error} />
                    <Text style={styles.errorText}>{forgotError}</Text>
                  </View>
                )}

                <TouchableOpacity
                  style={[styles.primaryBtn, isForgotLoading && styles.primaryBtnDisabled]}
                  onPress={handleRequestResetCode}
                  disabled={isForgotLoading}
                  activeOpacity={0.85}
                >
                  {isForgotLoading ? (
                    <ActivityIndicator color={COLORS.bgPrimary} size="small" />
                  ) : (
                    <Text style={styles.primaryBtnText}>Kod Gönder</Text>
                  )}
                </TouchableOpacity>
              </>
            ) : (
              <>
                <Pressable
                  style={styles.otpContainer}
                  onPress={() => forgotOtpRef.current?.focus()}
                >
                  {[0, 1, 2, 3, 4, 5].map((i) => {
                    const char = forgotCode[i] || '';
                    const isCurrent = forgotCode.length === i || (forgotCode.length === 6 && i === 5);
                    return (
                      <View
                        key={i}
                        style={[
                          styles.otpBox,
                          char ? styles.otpBoxFilled : null,
                          isCurrent ? styles.otpBoxActive : null,
                        ]}
                      >
                        <Text style={styles.otpChar}>{char}</Text>
                      </View>
                    );
                  })}
                  <TextInput
                    ref={forgotOtpRef}
                    style={styles.hiddenOtpInput}
                    value={forgotCode}
                    onChangeText={(t) => {
                      setForgotCode(t.replace(/[^0-9]/g, '').slice(0, 6));
                      if (forgotError) setForgotError('');
                    }}
                    keyboardType="number-pad"
                    maxLength={6}
                    caretHidden
                  />
                </Pressable>

                <View style={[styles.inputBox, { marginTop: 14 }]}>
                  <TextInput
                    style={styles.input}
                    placeholder="Yeni şifre (en az 6 karakter)"
                    placeholderTextColor={COLORS.textMuted}
                    value={forgotNewPassword}
                    onChangeText={(t) => {
                      setForgotNewPassword(t);
                      if (forgotError) setForgotError('');
                    }}
                    secureTextEntry={!showForgotPassword}
                    autoCapitalize="none"
                  />
                  <TouchableOpacity
                    onPress={() => setShowForgotPassword((p) => !p)}
                    style={styles.eyeBtn}
                  >
                    <Ionicons
                      name={showForgotPassword ? 'eye-off-outline' : 'eye-outline'}
                      size={19}
                      color={COLORS.textSecondary}
                    />
                  </TouchableOpacity>
                </View>

                {!!forgotError && (
                  <View style={styles.errorRow}>
                    <Ionicons name="alert-circle-outline" size={15} color={COLORS.error} />
                    <Text style={styles.errorText}>{forgotError}</Text>
                  </View>
                )}

                <TouchableOpacity
                  style={[styles.primaryBtn, isForgotLoading && styles.primaryBtnDisabled]}
                  onPress={handleConfirmReset}
                  disabled={isForgotLoading}
                  activeOpacity={0.85}
                >
                  {isForgotLoading ? (
                    <ActivityIndicator color={COLORS.bgPrimary} size="small" />
                  ) : (
                    <Text style={styles.primaryBtnText}>Şifreyi Güncelle</Text>
                  )}
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.sheetSecondaryBtn}
                  onPress={() => setForgotStep(1)}
                >
                  <Text style={styles.sheetSecondaryText}>E-postayı değiştir</Text>
                </TouchableOpacity>
              </>
            )}
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.bgPrimary,
  },
  flex: {
    flex: 1,
  },
  topBar: {
    paddingHorizontal: SPACING.lg,
    paddingVertical: 12,
  },
  backBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: COLORS.bgSecondary,
    borderWidth: 1,
    borderColor: COLORS.border,
    justifyContent: 'center',
    alignItems: 'center',
  },
  body: {
    flex: 1,
    paddingHorizontal: SPACING.xxl,
    paddingTop: 36,
  },
  heading: {
    color: COLORS.textPrimary,
    fontSize: 30,
    fontWeight: FONT_WEIGHTS.heavy,
    letterSpacing: -0.6,
    marginBottom: 28,
  },
  form: {
    gap: 12,
  },
  inputBox: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 54,
    paddingHorizontal: 16,
    borderRadius: BORDER_RADIUS.lg,
    backgroundColor: COLORS.bgSecondary,
    borderWidth: 1.2,
    borderColor: COLORS.border,
  },
  inputBoxFocused: {
    borderColor: 'rgba(255, 255, 255, 0.34)',
    backgroundColor: COLORS.bgCard,
  },
  input: {
    flex: 1,
    color: COLORS.textPrimary,
    fontSize: 15.5,
    fontWeight: FONT_WEIGHTS.medium,
    height: '100%',
  },
  eyeBtn: {
    paddingLeft: 10,
  },
  forgotLink: {
    alignSelf: 'flex-end',
    paddingVertical: 2,
  },
  forgotLinkText: {
    color: COLORS.textSecondary,
    fontSize: 13,
    fontWeight: FONT_WEIGHTS.medium,
  },
  errorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 2,
  },
  errorText: {
    flex: 1,
    color: COLORS.error,
    fontSize: 13,
    fontWeight: FONT_WEIGHTS.medium,
  },
  primaryBtn: {
    height: 54,
    borderRadius: BORDER_RADIUS.lg,
    backgroundColor: COLORS.textPrimary,
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: 8,
  },
  primaryBtnDisabled: {
    opacity: 0.35,
  },
  primaryBtnText: {
    color: COLORS.bgPrimary,
    fontSize: 15.5,
    fontWeight: FONT_WEIGHTS.bold,
  },
  dividerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginVertical: 10,
    gap: 12,
  },
  dividerLine: {
    flex: 1,
    height: StyleSheet.hairlineWidth,
    backgroundColor: COLORS.border,
  },
  dividerLabel: {
    color: COLORS.textMuted,
    fontSize: 12,
    fontWeight: FONT_WEIGHTS.medium,
  },
  secondaryBtn: {
    height: 52,
    borderRadius: BORDER_RADIUS.lg,
    backgroundColor: COLORS.bgSecondary,
    borderWidth: 1,
    borderColor: COLORS.border,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  secondaryBtnText: {
    color: COLORS.textPrimary,
    fontSize: 14.5,
    fontWeight: FONT_WEIGHTS.semibold,
  },
  footer: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    paddingVertical: 18,
  },
  footerText: {
    color: COLORS.textSecondary,
    fontSize: 14,
  },
  footerLink: {
    color: COLORS.textPrimary,
    fontSize: 14,
    fontWeight: FONT_WEIGHTS.bold,
  },
  sheetOverlay: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  sheetBackdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0, 0, 0, 0.72)',
  },
  sheetCard: {
    backgroundColor: COLORS.bgSecondary,
    borderTopLeftRadius: BORDER_RADIUS.xxl,
    borderTopRightRadius: BORDER_RADIUS.xxl,
    borderTopWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: SPACING.xxl,
    paddingTop: 10,
    paddingBottom: 32,
  },
  sheetHandle: {
    width: 36,
    height: 4,
    borderRadius: 2,
    backgroundColor: 'rgba(255, 255, 255, 0.16)',
    alignSelf: 'center',
    marginBottom: 14,
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 18,
  },
  sheetTitle: {
    color: COLORS.textPrimary,
    fontSize: 18,
    fontWeight: FONT_WEIGHTS.bold,
  },
  sheetCloseBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: COLORS.bgElevated,
    justifyContent: 'center',
    alignItems: 'center',
  },
  otpContainer: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 8,
    position: 'relative',
  },
  otpBox: {
    flex: 1,
    height: 52,
    borderRadius: BORDER_RADIUS.md,
    backgroundColor: COLORS.bgCard,
    borderWidth: 1.2,
    borderColor: COLORS.border,
    justifyContent: 'center',
    alignItems: 'center',
  },
  otpBoxFilled: {
    borderColor: 'rgba(255, 255, 255, 0.24)',
  },
  otpBoxActive: {
    borderColor: COLORS.accent,
  },
  otpChar: {
    color: COLORS.textPrimary,
    fontSize: 20,
    fontWeight: FONT_WEIGHTS.bold,
  },
  hiddenOtpInput: {
    position: 'absolute',
    width: '100%',
    height: '100%',
    opacity: 0.01,
  },
  sheetSecondaryBtn: {
    alignSelf: 'center',
    marginTop: 14,
    paddingVertical: 6,
  },
  sheetSecondaryText: {
    color: COLORS.textSecondary,
    fontSize: 13,
    fontWeight: FONT_WEIGHTS.medium,
  },
});
