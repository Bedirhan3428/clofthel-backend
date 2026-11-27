import React, { useState, useContext, useEffect, useRef, useCallback } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  StatusBar,
  Pressable,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Ionicons from '@expo/vector-icons/Ionicons';
import { AuthContext } from '../context/AuthContext';
import { COLORS, SPACING, FONT_WEIGHTS, BORDER_RADIUS } from '../constants/theme';

export default function VerificationScreen({ route, navigation }) {
  const { verifyEmail, resendCode } = useContext(AuthContext);
  const email = (route?.params?.email || '').trim().toLowerCase();

  const [code, setCode] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [isResending, setIsResending] = useState(false);
  const [countdown, setCountdown] = useState(0);
  const otpRef = useRef(null);

  useEffect(() => {
    const t = setTimeout(() => otpRef.current?.focus(), 180);
    return () => clearTimeout(t);
  }, []);

  useEffect(() => {
    if (countdown <= 0) return;
    const timer = setInterval(() => {
      setCountdown((prev) => (prev > 1 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [countdown]);

  const handleVerify = useCallback(
    async (overrideCode) => {
      const targetCode = (overrideCode ?? code).trim();
      if (targetCode.length !== 6) {
        setErrorMsg('6 haneli kodu eksiksiz girin.');
        return;
      }

      setErrorMsg('');
      setIsLoading(true);
      const result = await verifyEmail(email, targetCode);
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
    const result = await resendCode(email);
    setIsResending(false);

    if (result.success) {
      setCountdown(60);
    } else {
      setErrorMsg(result.error || 'Kod tekrar gönderilemedi.');
    }
  };

  return (
    <SafeAreaView style={styles.container} edges={['top', 'bottom', 'left', 'right']}>
      <StatusBar barStyle="light-content" backgroundColor={COLORS.bgPrimary} />

      <View style={styles.topBar}>
        <TouchableOpacity
          style={styles.backBtn}
          onPress={() => (navigation.canGoBack() ? navigation.goBack() : navigation.navigate('Login'))}
          activeOpacity={0.7}
        >
          <Ionicons name="chevron-back" size={22} color={COLORS.textPrimary} />
        </TouchableOpacity>
      </View>

      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <View style={styles.body}>
          <Text style={styles.heading}>Doğrulama kodu</Text>

          {!!email && (
            <View style={styles.emailPill}>
              <Text style={styles.emailPillText} numberOfLines={1}>
                {email}
              </Text>
            </View>
          )}

          <Pressable style={styles.otpContainer} onPress={() => otpRef.current?.focus()}>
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

          {!!errorMsg && (
            <View style={styles.errorRow}>
              <Ionicons name="alert-circle-outline" size={15} color={COLORS.error} />
              <Text style={styles.errorText}>{errorMsg}</Text>
            </View>
          )}

          <TouchableOpacity
            style={[styles.primaryBtn, (isLoading || code.length !== 6) && styles.primaryBtnDisabled]}
            activeOpacity={0.85}
            onPress={() => handleVerify()}
            disabled={isLoading || code.length !== 6}
          >
            {isLoading ? (
              <ActivityIndicator color={COLORS.bgPrimary} size="small" />
            ) : (
              <Text style={styles.primaryBtnText}>Doğrula</Text>
            )}
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.resendRow}
            onPress={handleResend}
            disabled={isResending || countdown > 0}
            activeOpacity={0.7}
          >
            {isResending ? (
              <ActivityIndicator color={COLORS.textSecondary} size="small" />
            ) : (
              <Text style={[styles.resendText, countdown > 0 && styles.resendTextMuted]}>
                {countdown > 0 ? `Tekrar gönder (${countdown}s)` : 'Kodu tekrar gönder'}
              </Text>
            )}
          </TouchableOpacity>
        </View>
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
    paddingTop: 40,
  },
  heading: {
    color: COLORS.textPrimary,
    fontSize: 28,
    fontWeight: FONT_WEIGHTS.heavy,
    letterSpacing: -0.6,
    marginBottom: 12,
  },
  emailPill: {
    alignSelf: 'flex-start',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: BORDER_RADIUS.pill,
    backgroundColor: COLORS.bgSecondary,
    borderWidth: 1,
    borderColor: COLORS.border,
    marginBottom: 26,
  },
  emailPillText: {
    color: COLORS.textSecondary,
    fontSize: 13,
    fontWeight: FONT_WEIGHTS.medium,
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
  primaryBtn: {
    height: 54,
    borderRadius: BORDER_RADIUS.lg,
    backgroundColor: COLORS.textPrimary,
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: 24,
  },
  primaryBtnDisabled: {
    opacity: 0.35,
  },
  primaryBtnText: {
    color: COLORS.bgPrimary,
    fontSize: 15.5,
    fontWeight: FONT_WEIGHTS.bold,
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
});
