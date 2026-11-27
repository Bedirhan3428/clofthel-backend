import React, { useState, useContext, useRef, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Animated,
  StatusBar,
  BackHandler,
  Pressable,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Ionicons from '@expo/vector-icons/Ionicons';
import * as WebBrowser from 'expo-web-browser';
import { AuthContext } from '../context/AuthContext';
import { COLORS, SPACING, FONT_WEIGHTS, BORDER_RADIUS } from '../constants/theme';
import { useAlert } from '../context/AlertContext';

let GoogleSignin = null;
try {
  GoogleSignin = require('@react-native-google-signin/google-signin').GoogleSignin;
} catch {
  // Expo Go fallback
}

WebBrowser.maybeCompleteAuthSession();

const TOTAL_STEPS = 4;
const EMAIL_REGEX = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;

function getPasswordStrength(pw) {
  if (!pw) return { level: 0, label: '', color: 'transparent' };
  let score = 0;
  if (pw.length >= 6) score += 1;
  if (pw.length >= 9 || (/[A-Z]/.test(pw) && /[a-z]/.test(pw))) score += 1;
  if (/[0-9]/.test(pw) && /[^A-Za-z0-9]/.test(pw)) score += 1;
  else if (pw.length >= 10 && /[0-9]/.test(pw)) score += 1;

  if (score <= 1) return { level: 1, label: 'Zayıf', color: COLORS.error };
  if (score === 2) return { level: 2, label: 'Orta', color: COLORS.warning };
  return { level: 3, label: 'Güçlü', color: COLORS.success };
}

export default function RegisterScreen({ navigation }) {
  const { register, verifyEmail, resendCode, googleLogin } = useContext(AuthContext);
  const { showAlert } = useAlert();

  useEffect(() => {
    if (GoogleSignin && typeof GoogleSignin.configure === 'function') {
      try {
        GoogleSignin.configure({
          webClientId: '732024089569-c3cnb2soqe1me7ilp5k714nh7crdgth3.apps.googleusercontent.com',
        });
      } catch {}
    }
  }, []);

  const [step, setStep] = useState(1); // 1: Kullanıcı Adı, 2: E-Posta, 3: Şifre, 4: Doğrulama Kodu
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [code, setCode] = useState('');

  const [focusedField, setFocusedField] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [isResending, setIsResending] = useState(false);
  const [countdown, setCountdown] = useState(0);

  const slideAnim = useRef(new Animated.Value(0)).current;
  const fadeAnim = useRef(new Animated.Value(1)).current;
  const nameRef = useRef(null);
  const emailRef = useRef(null);
  const passwordRef = useRef(null);
  const otpRef = useRef(null);

  const animateStep = useCallback(
    (nextStep, direction = 1) => {
      setErrorMsg('');
      setStep(nextStep);
      slideAnim.setValue(direction * 26);
      fadeAnim.setValue(0);
      Animated.parallel([
        Animated.timing(slideAnim, {
          toValue: 0,
          duration: 240,
          useNativeDriver: true,
        }),
        Animated.timing(fadeAnim, {
          toValue: 1,
          duration: 220,
          useNativeDriver: true,
        }),
      ]).start();
    },
    [slideAnim, fadeAnim]
  );

  // Auto-focus active input on step transition
  useEffect(() => {
    const timer = setTimeout(() => {
      if (step === 1) nameRef.current?.focus();
      else if (step === 2) emailRef.current?.focus();
      else if (step === 3) passwordRef.current?.focus();
      else if (step === 4) otpRef.current?.focus();
    }, 160);
    return () => clearTimeout(timer);
  }, [step]);

  // Hardware back button steps back within wizard
  useEffect(() => {
    const onBack = () => {
      if (step > 1 && !isLoading) {
        animateStep(step - 1, -1);
        return true;
      }
      return false;
    };
    const sub = BackHandler.addEventListener('hardwareBackPress', onBack);
    return () => sub.remove();
  }, [step, isLoading, animateStep]);

  // Resend countdown timer
  useEffect(() => {
    if (countdown <= 0) return;
    const t = setInterval(() => {
      setCountdown((prev) => (prev > 1 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(t);
  }, [countdown]);

  const handleBack = () => {
    if (isLoading) return;
    if (step > 1) {
      animateStep(step - 1, -1);
    } else {
      navigation.goBack();
    }
  };

  const handleStep1Next = () => {
    const clean = name.trim();
    if (clean.length < 2) {
      setErrorMsg('En az 2 karakter girin.');
      return;
    }
    if (clean.length > 50) {
      setErrorMsg('En fazla 50 karakter olabilir.');
      return;
    }
    animateStep(2, 1);
  };

  const handleStep2Next = () => {
    const clean = email.trim().toLowerCase();
    if (!EMAIL_REGEX.test(clean)) {
      setErrorMsg('Geçerli bir e-posta adresi girin.');
      return;
    }
    animateStep(3, 1);
  };

  const handleStep3Submit = async () => {
    if (password.length < 6) {
      setErrorMsg('Şifre en az 6 karakter olmalıdır.');
      return;
    }
    setErrorMsg('');
    setIsLoading(true);
    const result = await register(name.trim(), email.trim().toLowerCase(), password);
    setIsLoading(false);

    if (result.success) {
      setCode('');
      setCountdown(60);
      animateStep(4, 1);
    } else {
      setErrorMsg(result.error || 'Kayıt oluşturulamadı.');
    }
  };

  const handleVerify = useCallback(
    async (overrideCode) => {
      const targetCode = (overrideCode ?? code).trim();
      if (targetCode.length !== 6) {
        setErrorMsg('6 haneli kodu eksiksiz girin.');
        return;
      }
      setErrorMsg('');
      setIsLoading(true);
      const result = await verifyEmail(email.trim().toLowerCase(), targetCode);
      setIsLoading(false);

      if (result.success) {
        navigation.replace('Home');
      } else {
        setErrorMsg(result.error || 'Kod doğrulanamadı.');
      }
    },
    [code, email, verifyEmail, navigation]
  );

  const handleOtpChange = (text) => {
    const digits = text.replace(/[^0-9]/g, '').slice(0, 6);
    setCode(digits);
    if (errorMsg) setErrorMsg('');
    if (digits.length === 6 && !isLoading) {
      handleVerify(digits);
    }
  };

  const handleResend = async () => {
    if (countdown > 0 || isResending) return;
    setErrorMsg('');
    setIsResending(true);
    const result = await resendCode(email.trim().toLowerCase());
    setIsResending(false);

    if (result.success) {
      setCountdown(60);
    } else {
      setErrorMsg(result.error || 'Kod tekrar gönderilemedi.');
    }
  };

  const handleGoogleLogin = async () => {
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
        showAlert('Hata', result.error || 'Google ile giriş yapılamadı.');
      }
    } catch (error) {
      setIsLoading(false);
      if (error.code !== 'ASYNC_OP_IN_PROGRESS' && error.code !== 'SIGN_IN_CANCELLED') {
        showAlert('Hata', 'Google ile giriş tamamlanamadı.');
      }
    }
  };

  const strength = getPasswordStrength(password);
  const isDuplicateEmailError =
    step === 3 && errorMsg.toLowerCase().includes('e-posta');

  const canProceed =
    (step === 1 && name.trim().length >= 2) ||
    (step === 2 && EMAIL_REGEX.test(email.trim().toLowerCase())) ||
    (step === 3 && password.length >= 6) ||
    (step === 4 && code.length === 6);

  const handlePrimaryAction = () => {
    if (isLoading) return;
    if (step === 1) handleStep1Next();
    else if (step === 2) handleStep2Next();
    else if (step === 3) handleStep3Submit();
    else if (step === 4) handleVerify();
  };

  const primaryButtonLabel =
    step === 3 ? 'Kodu Gönder' : step === 4 ? 'Doğrula' : 'Devam Et';

  return (
    <SafeAreaView style={styles.container} edges={['top', 'bottom', 'left', 'right']}>
      <StatusBar barStyle="light-content" backgroundColor={COLORS.bgPrimary} />

      {/* ── Top Navigation + Progress Segments ─────────── */}
      <View style={styles.topBar}>
        <TouchableOpacity
          style={styles.backBtn}
          onPress={handleBack}
          activeOpacity={0.7}
          disabled={isLoading}
        >
          <Ionicons name="chevron-back" size={22} color={COLORS.textPrimary} />
        </TouchableOpacity>

        <View style={styles.progressTrack}>
          {[1, 2, 3, 4].map((idx) => (
            <View
              key={idx}
              style={[
                styles.progressSeg,
                idx <= step && styles.progressSegActive,
                idx === step && styles.progressSegCurrent,
              ]}
            />
          ))}
        </View>

        <Text style={styles.stepCounter}>
          {step}/{TOTAL_STEPS}
        </Text>
      </View>

      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        keyboardVerticalOffset={Platform.OS === 'ios' ? 8 : 0}
      >
        <View style={styles.body}>
          <Animated.View
            style={[
              styles.stepWrap,
              {
                opacity: fadeAnim,
                transform: [{ translateX: slideAnim }],
              },
            ]}
          >
            {/* ── STEP 1: KULLANICI ADI ──────────────────── */}
            {step === 1 && (
              <>
                <Text style={styles.stepHeading}>Kullanıcı adını seç</Text>
                <View style={[styles.inputBox, focusedField && styles.inputBoxFocused]}>
                  <TextInput
                    ref={nameRef}
                    style={styles.input}
                    placeholder="Kullanıcı adı"
                    placeholderTextColor={COLORS.textMuted}
                    value={name}
                    onChangeText={(t) => {
                      setName(t);
                      if (errorMsg) setErrorMsg('');
                    }}
                    onFocus={() => setFocusedField(true)}
                    onBlur={() => setFocusedField(false)}
                    autoCapitalize="words"
                    autoCorrect={false}
                    maxLength={50}
                    returnKeyType="next"
                    onSubmitEditing={handleStep1Next}
                  />
                  {name.length > 0 && (
                    <TouchableOpacity onPress={() => setName('')} style={styles.clearBtn}>
                      <Ionicons name="close-circle" size={18} color={COLORS.textMuted} />
                    </TouchableOpacity>
                  )}
                </View>
              </>
            )}

            {/* ── STEP 2: E-POSTA ────────────────────────── */}
            {step === 2 && (
              <>
                <Text style={styles.stepHeading}>E-posta adresin</Text>
                <View style={[styles.inputBox, focusedField && styles.inputBoxFocused]}>
                  <TextInput
                    ref={emailRef}
                    style={styles.input}
                    placeholder="ornek@email.com"
                    placeholderTextColor={COLORS.textMuted}
                    value={email}
                    onChangeText={(t) => {
                      setEmail(t);
                      if (errorMsg) setErrorMsg('');
                    }}
                    onFocus={() => setFocusedField(true)}
                    onBlur={() => setFocusedField(false)}
                    keyboardType="email-address"
                    autoCapitalize="none"
                    autoCorrect={false}
                    autoComplete="email"
                    returnKeyType="next"
                    onSubmitEditing={handleStep2Next}
                  />
                  {email.length > 0 && (
                    <TouchableOpacity onPress={() => setEmail('')} style={styles.clearBtn}>
                      <Ionicons name="close-circle" size={18} color={COLORS.textMuted} />
                    </TouchableOpacity>
                  )}
                </View>
              </>
            )}

            {/* ── STEP 3: ŞİFRE ──────────────────────────── */}
            {step === 3 && (
              <>
                <Text style={styles.stepHeading}>Şifreni belirle</Text>
                <View style={[styles.inputBox, focusedField && styles.inputBoxFocused]}>
                  <TextInput
                    ref={passwordRef}
                    style={styles.input}
                    placeholder="En az 6 karakter"
                    placeholderTextColor={COLORS.textMuted}
                    value={password}
                    onChangeText={(t) => {
                      setPassword(t);
                      if (errorMsg) setErrorMsg('');
                    }}
                    onFocus={() => setFocusedField(true)}
                    onBlur={() => setFocusedField(false)}
                    secureTextEntry={!showPassword}
                    autoCapitalize="none"
                    autoCorrect={false}
                    returnKeyType="done"
                    onSubmitEditing={handleStep3Submit}
                  />
                  <TouchableOpacity
                    onPress={() => setShowPassword((prev) => !prev)}
                    style={styles.clearBtn}
                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                  >
                    <Ionicons
                      name={showPassword ? 'eye-off-outline' : 'eye-outline'}
                      size={20}
                      color={COLORS.textSecondary}
                    />
                  </TouchableOpacity>
                </View>

                {password.length > 0 && (
                  <View style={styles.strengthRow}>
                    <View style={styles.strengthBars}>
                      {[1, 2, 3].map((seg) => (
                        <View
                          key={seg}
                          style={[
                            styles.strengthSeg,
                            seg <= strength.level && { backgroundColor: strength.color },
                          ]}
                        />
                      ))}
                    </View>
                    <Text style={[styles.strengthLabel, { color: strength.color }]}>
                      {strength.label}
                    </Text>
                  </View>
                )}
              </>
            )}

            {/* ── STEP 4: DOĞRULAMA KODU ─────────────────── */}
            {step === 4 && (
              <>
                <Text style={styles.stepHeading}>Doğrulama kodu</Text>
                <TouchableOpacity
                  style={styles.emailPill}
                  activeOpacity={0.75}
                  onPress={() => animateStep(2, -1)}
                >
                  <Text style={styles.emailPillText} numberOfLines={1}>
                    {email.trim().toLowerCase()}
                  </Text>
                  <Ionicons name="pencil-outline" size={13} color={COLORS.textMuted} />
                </TouchableOpacity>

                <Pressable
                  style={styles.otpContainer}
                  onPress={() => otpRef.current?.focus()}
                >
                  {[0, 1, 2, 3, 4, 5].map((i) => {
                    const char = code[i] || '';
                    const isCurrent = code.length === i || (code.length === 6 && i === 5);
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
                    ref={otpRef}
                    style={styles.hiddenOtpInput}
                    value={code}
                    onChangeText={handleOtpChange}
                    keyboardType="number-pad"
                    textContentType="oneTimeCode"
                    autoComplete="sms-otp"
                    maxLength={6}
                    caretHidden
                  />
                </Pressable>

                <TouchableOpacity
                  style={styles.resendRow}
                  onPress={handleResend}
                  disabled={countdown > 0 || isResending}
                  activeOpacity={0.7}
                >
                  {isResending ? (
                    <ActivityIndicator size="small" color={COLORS.textSecondary} />
                  ) : (
                    <Text
                      style={[
                        styles.resendText,
                        countdown > 0 && styles.resendTextMuted,
                      ]}
                    >
                      {countdown > 0 ? `Tekrar gönder (${countdown}s)` : 'Kodu tekrar gönder'}
                    </Text>
                  )}
                </TouchableOpacity>
              </>
            )}

            {/* ── Inline Error ───────────────────────────── */}
            {!!errorMsg && (
              <View style={styles.errorRow}>
                <Ionicons name="alert-circle-outline" size={15} color={COLORS.error} />
                <Text style={styles.errorText}>{errorMsg}</Text>
                {isDuplicateEmailError && (
                  <TouchableOpacity onPress={() => animateStep(2, -1)}>
                    <Text style={styles.errorAction}>Değiştir</Text>
                  </TouchableOpacity>
                )}
              </View>
            )}

            {/* ── Primary Action Button ──────────────────── */}
            <TouchableOpacity
              style={[
                styles.primaryBtn,
                (!canProceed || isLoading) && styles.primaryBtnDisabled,
              ]}
              activeOpacity={0.85}
              onPress={handlePrimaryAction}
              disabled={isLoading}
            >
              {isLoading ? (
                <ActivityIndicator size="small" color={COLORS.bgPrimary} />
              ) : (
                <>
                  <Text style={styles.primaryBtnText}>{primaryButtonLabel}</Text>
                  {step < 4 && (
                    <Ionicons name="arrow-forward" size={18} color={COLORS.bgPrimary} />
                  )}
                </>
              )}
            </TouchableOpacity>

            {/* ── Step 1 Only: Google Alternative ────────── */}
            {step === 1 && (
              <>
                <View style={styles.dividerRow}>
                  <View style={styles.dividerLine} />
                  <Text style={styles.dividerLabel}>veya</Text>
                  <View style={styles.dividerLine} />
                </View>

                <TouchableOpacity
                  style={styles.googleBtn}
                  activeOpacity={0.8}
                  onPress={handleGoogleLogin}
                  disabled={isLoading}
                >
                  <Ionicons name="logo-google" size={18} color={COLORS.textPrimary} />
                  <Text style={styles.googleBtnText}>Google ile devam et</Text>
                </TouchableOpacity>
              </>
            )}
          </Animated.View>
        </View>

        {/* ── Footer Link (Step 1 Only) ──────────────────── */}
        {step === 1 && (
          <View style={styles.footer}>
            <Text style={styles.footerText}>Hesabın var mı? </Text>
            <TouchableOpacity onPress={() => navigation.navigate('Login')} activeOpacity={0.7}>
              <Text style={styles.footerLink}>Giriş Yap</Text>
            </TouchableOpacity>
          </View>
        )}
      </KeyboardAvoidingView>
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
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: SPACING.lg,
    paddingVertical: 12,
    gap: 14,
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
  progressTrack: {
    flex: 1,
    flexDirection: 'row',
    gap: 6,
    maxWidth: 180,
  },
  progressSeg: {
    flex: 1,
    height: 3.5,
    borderRadius: 2,
    backgroundColor: 'rgba(255, 255, 255, 0.12)',
  },
  progressSegActive: {
    backgroundColor: COLORS.accent,
  },
  progressSegCurrent: {
    backgroundColor: COLORS.accentLight,
  },
  stepCounter: {
    width: 38,
    textAlign: 'right',
    color: COLORS.textMuted,
    fontSize: 12.5,
    fontWeight: FONT_WEIGHTS.semibold,
  },
  body: {
    flex: 1,
    paddingHorizontal: SPACING.xxl,
    paddingTop: 40,
  },
  stepWrap: {
    width: '100%',
  },
  stepHeading: {
    color: COLORS.textPrimary,
    fontSize: 28,
    fontWeight: FONT_WEIGHTS.heavy,
    letterSpacing: -0.6,
    marginBottom: 24,
  },
  inputBox: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 56,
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
    fontSize: 16,
    fontWeight: FONT_WEIGHTS.medium,
    height: '100%',
  },
  clearBtn: {
    paddingLeft: 10,
    justifyContent: 'center',
    alignItems: 'center',
  },
  strengthRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 12,
    gap: 12,
  },
  strengthBars: {
    flex: 1,
    flexDirection: 'row',
    gap: 6,
  },
  strengthSeg: {
    flex: 1,
    height: 3,
    borderRadius: 2,
    backgroundColor: 'rgba(255, 255, 255, 0.10)',
  },
  strengthLabel: {
    fontSize: 12,
    fontWeight: FONT_WEIGHTS.semibold,
  },
  emailPill: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: BORDER_RADIUS.pill,
    backgroundColor: COLORS.bgSecondary,
    borderWidth: 1,
    borderColor: COLORS.border,
    marginTop: -12,
    marginBottom: 24,
  },
  emailPillText: {
    color: COLORS.textSecondary,
    fontSize: 13,
    fontWeight: FONT_WEIGHTS.medium,
    maxWidth: 240,
  },
  otpContainer: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 8,
    position: 'relative',
  },
  otpBox: {
    flex: 1,
    height: 58,
    borderRadius: BORDER_RADIUS.md,
    backgroundColor: COLORS.bgSecondary,
    borderWidth: 1.2,
    borderColor: COLORS.border,
    justifyContent: 'center',
    alignItems: 'center',
  },
  otpBoxFilled: {
    backgroundColor: COLORS.bgCard,
    borderColor: 'rgba(255, 255, 255, 0.24)',
  },
  otpBoxActive: {
    borderColor: COLORS.accent,
  },
  otpChar: {
    color: COLORS.textPrimary,
    fontSize: 22,
    fontWeight: FONT_WEIGHTS.bold,
  },
  hiddenOtpInput: {
    position: 'absolute',
    width: '100%',
    height: '100%',
    opacity: 0.01,
  },
  resendRow: {
    alignSelf: 'center',
    marginTop: 18,
    paddingVertical: 6,
    paddingHorizontal: 12,
  },
  resendText: {
    color: COLORS.accentLight,
    fontSize: 13.5,
    fontWeight: FONT_WEIGHTS.semibold,
  },
  resendTextMuted: {
    color: COLORS.textMuted,
  },
  errorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 12,
  },
  errorText: {
    flex: 1,
    color: COLORS.error,
    fontSize: 13,
    fontWeight: FONT_WEIGHTS.medium,
  },
  errorAction: {
    color: COLORS.textPrimary,
    fontSize: 13,
    fontWeight: FONT_WEIGHTS.bold,
    textDecorationLine: 'underline',
  },
  primaryBtn: {
    height: 54,
    borderRadius: BORDER_RADIUS.lg,
    backgroundColor: COLORS.textPrimary,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginTop: 22,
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
    marginVertical: 22,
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
  googleBtn: {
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
  googleBtnText: {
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
});
