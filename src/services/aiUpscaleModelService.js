import { Platform } from 'react-native';
import * as FileSystem from 'expo-file-system/legacy';
import {
  getHardwareCapabilities,
  verifyAndLoadModel,
  releaseModel,
  isNativeUltraClarityAvailable,
} from '../../modules/ultra-clarity/src';

const MODEL_DIR = `${FileSystem.documentDirectory || ''}clofthel-ai-2k/`;
const TFLITE_FILE = `${MODEL_DIR}realesr-2k-fp16.tflite`;
const SHADER_FILE = `${MODEL_DIR}anime4k-cnn-2k.glsl`;

// Models are downloaded on-demand from public CDN — NEVER bundled in the APK
export const AI_2K_MODELS = {
  tflite: {
    name: 'Real-ESRGAN FP16 (NPU/GPU)',
    url: 'https://huggingface.co/JoPmt/Real_Esrgan_x2_Onnx_Tflite_Tfjs/resolve/main/ano_test/realesr-general-x4v3_float16.tflite',
    dest: TFLITE_FILE,
    minBytes: 1_000_000,
  },
  shader: {
    name: 'Anime4K CNN x2 (GPU 2K)',
    url: 'https://raw.githubusercontent.com/bloc97/Anime4K/master/glsl/Upscale/Anime4K_Upscale_CNN_x2_M.glsl',
    dest: SHADER_FILE,
    minBytes: 4_000,
  },
};

export async function get2KModelStatus() {
  if (Platform.OS === 'web' || !FileSystem.documentDirectory) {
    return {
      isDownloaded: false,
      tflitePath: null,
      shaderPath: null,
      totalBytes: 0,
      sizeLabel: '2.5 MB',
      isNativeAvailable: false,
      backend: 'Web',
    };
  }

  try {
    const [tfliteInfo, shaderInfo, hw] = await Promise.all([
      FileSystem.getInfoAsync(TFLITE_FILE),
      FileSystem.getInfoAsync(SHADER_FILE),
      getHardwareCapabilities(),
    ]);

    const tfliteOk = Boolean(tfliteInfo.exists && (tfliteInfo.size || 0) >= AI_2K_MODELS.tflite.minBytes);
    const shaderOk = Boolean(shaderInfo.exists && (shaderInfo.size || 0) >= AI_2K_MODELS.shader.minBytes);
    const totalBytes = (tfliteOk ? tfliteInfo.size || 0 : 0) + (shaderOk ? shaderInfo.size || 0 : 0);

    return {
      isDownloaded: tfliteOk && shaderOk,
      tflitePath: tfliteOk ? TFLITE_FILE : null,
      shaderPath: shaderOk ? SHADER_FILE : null,
      totalBytes,
      sizeLabel: totalBytes > 0 ? `${(totalBytes / (1024 * 1024)).toFixed(1)} MB` : '2.5 MB',
      isNativeAvailable: Boolean(hw?.isNativeAvailable || isNativeUltraClarityAvailable()),
      hasNpu: Boolean(hw?.hasNpu),
      backend: hw?.activeBackend || 'GPU 2K',
    };
  } catch (err) {
    console.warn('[aiUpscaleModelService] Status error:', err?.message);
    return {
      isDownloaded: false,
      tflitePath: null,
      shaderPath: null,
      totalBytes: 0,
      sizeLabel: '2.5 MB',
      isNativeAvailable: isNativeUltraClarityAvailable(),
      backend: 'GPU 2K',
    };
  }
}

/**
 * Downloads both the FP16 .tflite NPU/GPU model and the Anime4K CNN GPU shader pack on-demand.
 */
export async function download2KModel(onProgress) {
  if (Platform.OS === 'web' || !FileSystem.documentDirectory) {
    return { success: false, error: 'Yalnızca mobil uygulamada desteklenir.' };
  }

  try {
    const dirInfo = await FileSystem.getInfoAsync(MODEL_DIR);
    if (!dirInfo.exists) {
      await FileSystem.makeDirectoryAsync(MODEL_DIR, { intermediates: true });
    }

    onProgress?.(2);

    // 1. Download Anime4K CNN x2 GPU shader (~13 KB)
    const shaderRes = await FileSystem.downloadAsync(AI_2K_MODELS.shader.url, SHADER_FILE);
    if (shaderRes.status !== 200) {
      throw new Error(`Shader indirilemedi (HTTP ${shaderRes.status})`);
    }
    onProgress?.(10);

    // 2. Download FP16 .tflite model (~2.47 MB) with live progress
    const downloadResumable = FileSystem.createDownloadResumable(
      AI_2K_MODELS.tflite.url,
      TFLITE_FILE,
      {},
      (progress) => {
        if (progress.totalBytesExpectedToWrite > 0) {
          const pct = Math.min(
            98,
            10 + Math.round((progress.totalBytesWritten / progress.totalBytesExpectedToWrite) * 88)
          );
          onProgress?.(pct);
        }
      }
    );

    const tfliteRes = await downloadResumable.downloadAsync();
    if (!tfliteRes || tfliteRes.status !== 200) {
      throw new Error(`Model indirilemedi (HTTP ${tfliteRes?.status || 'Hata'})`);
    }

    const verifyInfo = await FileSystem.getInfoAsync(TFLITE_FILE);
    if (!verifyInfo.exists || (verifyInfo.size || 0) < AI_2K_MODELS.tflite.minBytes) {
      throw new Error('İndirilen model dosyası eksik veya bozuk.');
    }

    // 3. Initialize & verify on device NPU/GPU immediately
    const loadRes = await verifyAndLoadModel(TFLITE_FILE, SHADER_FILE);
    onProgress?.(100);

    return {
      success: true,
      tflitePath: TFLITE_FILE,
      shaderPath: SHADER_FILE,
      backend: loadRes?.backend || 'NPU/GPU 2K',
      nativeLoaded: Boolean(loadRes?.loaded),
    };
  } catch (err) {
    console.warn('[aiUpscaleModelService] Download error:', err?.message);
    return {
      success: false,
      error: err?.message || 'Model indirilemedi.',
    };
  }
}

export async function delete2KModel() {
  try {
    releaseModel();
    if (FileSystem.documentDirectory) {
      const info = await FileSystem.getInfoAsync(MODEL_DIR);
      if (info.exists) {
        await FileSystem.deleteAsync(MODEL_DIR, { idempotent: true });
      }
    }
    return true;
  } catch {
    return false;
  }
}
