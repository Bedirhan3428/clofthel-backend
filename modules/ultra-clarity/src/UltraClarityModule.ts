import { requireNativeModule } from 'expo-modules-core';

let NativeUltraClarity: any = null;
try {
  NativeUltraClarity = requireNativeModule('UltraClarity');
} catch {
  NativeUltraClarity = null;
}

export function isNativeUltraClarityAvailable(): boolean {
  return Boolean(NativeUltraClarity);
}

export async function getHardwareCapabilities() {
  if (!NativeUltraClarity || typeof NativeUltraClarity.getHardwareCapabilities !== 'function') {
    return {
      isNativeAvailable: false,
      hasNpu: false,
      hasGpuDelegate: false,
      activeBackend: 'WebView',
      modelLoaded: false,
      androidApi: 0,
    };
  }
  try {
    return await NativeUltraClarity.getHardwareCapabilities();
  } catch {
    return {
      isNativeAvailable: true,
      hasNpu: false,
      hasGpuDelegate: false,
      activeBackend: 'GPU (OpenGL ES 3.0 2K)',
      modelLoaded: false,
      androidApi: 0,
    };
  }
}

export async function verifyAndLoadModel(tflitePath?: string | null, shaderPath?: string | null) {
  if (!NativeUltraClarity || typeof NativeUltraClarity.verifyAndLoadModel !== 'function') {
    return { loaded: false, tfliteLoaded: false, shaderLoaded: false, backend: 'WebView' };
  }
  try {
    return await NativeUltraClarity.verifyAndLoadModel(tflitePath || null, shaderPath || null);
  } catch (e: any) {
    return { loaded: false, error: e?.message || 'Model yüklenemedi' };
  }
}

export function releaseModel() {
  if (NativeUltraClarity && typeof NativeUltraClarity.releaseModel === 'function') {
    try {
      NativeUltraClarity.releaseModel();
    } catch {}
  }
}

export default NativeUltraClarity;
