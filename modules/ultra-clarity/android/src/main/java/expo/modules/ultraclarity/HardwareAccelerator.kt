package expo.modules.ultraclarity

import android.os.Build
import android.util.Log
import org.tensorflow.lite.Interpreter
import org.tensorflow.lite.gpu.CompatibilityList
import org.tensorflow.lite.gpu.GpuDelegate
import org.tensorflow.lite.nnapi.NnApiDelegate
import java.io.File
import java.io.FileInputStream
import java.nio.MappedByteBuffer
import java.nio.channels.FileChannel

/**
 * Manages on-device NPU (Android NNAPI) and GPU (TFLite GPU Delegate) model loading
 * for externally downloaded 2K Super-Resolution models.
 */
object HardwareAccelerator {
  private const val TAG = "ClofthelAI2K"

  @Volatile
  private var interpreter: Interpreter? = null
  @Volatile
  private var nnApiDelegate: NnApiDelegate? = null
  @Volatile
  private var gpuDelegate: GpuDelegate? = null
  @Volatile
  private var loadedModelPath: String? = null
  @Volatile
  var activeBackend: String = "GPU (OpenGL ES 3.0)"
    private set

  fun getCapabilities(): Map<String, Any> {
    val hasNnapiNpu = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q
    var hasGpuDelegate = false
    try {
      hasGpuDelegate = CompatibilityList().isDelegateSupportedOnThisDevice
    } catch (_: Throwable) {
      hasGpuDelegate = false
    }

    val preferredBackend = when {
      hasNnapiNpu -> "NPU (NNAPI) + GPU 2K"
      hasGpuDelegate -> "GPU (TFLite + GLSL 2K)"
      else -> "GPU (OpenGL ES 3.0 2K)"
    }

    return mapOf(
      "isNativeAvailable" to true,
      "hasNpu" to hasNnapiNpu,
      "hasGpuDelegate" to hasGpuDelegate,
      "activeBackend" to if (interpreter != null) activeBackend else preferredBackend,
      "modelLoaded" to (interpreter != null),
      "androidApi" to Build.VERSION.SDK_INT
    )
  }

  private fun mapFile(file: File): MappedByteBuffer {
    FileInputStream(file).use { input ->
      return input.channel.map(FileChannel.MapMode.READ_ONLY, 0, file.length())
    }
  }

  /**
   * Loads the downloaded .tflite model into the device NPU (NNAPI) or GPU delegate,
   * and verifies the downloaded Anime4K CNN GLSL shader file exists on disk.
   */
  @Synchronized
  fun verifyAndLoadModel(tflitePath: String?, shaderPath: String?): Map<String, Any> {
    val cleanTflite = tflitePath?.removePrefix("file://")?.trim()
    val cleanShader = shaderPath?.removePrefix("file://")?.trim()

    val shaderValid = !cleanShader.isNullOrEmpty() && File(cleanShader).let { it.exists() && it.length() > 1024 }
    if (cleanTflite.isNullOrEmpty()) {
      activeBackend = "GPU (OpenGL ES 3.0)"
      return mapOf(
        "loaded" to shaderValid,
        "tfliteLoaded" to false,
        "shaderLoaded" to shaderValid,
        "backend" to activeBackend
      )
    }

    val modelFile = File(cleanTflite)
    if (!modelFile.exists() || modelFile.length() < 10240) {
      return mapOf(
        "loaded" to shaderValid,
        "tfliteLoaded" to false,
        "shaderLoaded" to shaderValid,
        "backend" to "GPU (OpenGL ES 3.0)",
        "error" to "Model dosyası bulunamadı veya eksik."
      )
    }

    // Reuse existing interpreter if same model is already initialized
    if (interpreter != null && loadedModelPath == cleanTflite) {
      return mapOf(
        "loaded" to true,
        "tfliteLoaded" to true,
        "shaderLoaded" to shaderValid,
        "backend" to activeBackend
      )
    }

    release()

    val buffer = try {
      mapFile(modelFile)
    } catch (e: Throwable) {
      Log.w(TAG, "Failed to mmap tflite file: ${e.message}")
      return mapOf(
        "loaded" to shaderValid,
        "tfliteLoaded" to false,
        "shaderLoaded" to shaderValid,
        "backend" to "GPU (OpenGL ES 3.0)",
        "error" to (e.message ?: "Model okunamadı")
      )
    }

    // 1. Try Android NPU (NNAPI Delegate) first on Android 10+
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      try {
        val nnOptions = NnApiDelegate.Options().apply {
          setExecutionPreference(NnApiDelegate.Options.EXECUTION_PREFERENCE_SUSTAINED_SPEED)
          setAllowFp16(true)
        }
        val delegate = NnApiDelegate(nnOptions)
        val options = Interpreter.Options().apply {
          addDelegate(delegate)
          setNumThreads(4)
        }
        interpreter = Interpreter(buffer, options)
        nnApiDelegate = delegate
        loadedModelPath = cleanTflite
        activeBackend = "NPU (NNAPI) + GPU 2K"
        Log.i(TAG, "2K AI model loaded on NPU (NNAPI): ${modelFile.name}")
        return buildSuccessResult(shaderValid)
      } catch (e: Throwable) {
        Log.w(TAG, "NNAPI NPU delegate fallback: ${e.message}")
        release()
      }
    }

    // 2. Try TFLite GPU Delegate
    try {
      val compat = CompatibilityList()
      if (compat.isDelegateSupportedOnThisDevice) {
        val delegate = GpuDelegate(compat.bestOptionsForThisDevice)
        val options = Interpreter.Options().apply {
          addDelegate(delegate)
        }
        interpreter = Interpreter(buffer, options)
        gpuDelegate = delegate
        loadedModelPath = cleanTflite
        activeBackend = "GPU (TFLite + GLSL 2K)"
        Log.i(TAG, "2K AI model loaded on TFLite GPU Delegate: ${modelFile.name}")
        return buildSuccessResult(shaderValid)
      }
    } catch (e: Throwable) {
      Log.w(TAG, "GPU delegate fallback: ${e.message}")
      release()
    }

    // 3. Fallback to XNNPACK CPU + OpenGL ES 3.0 2K shader
    try {
      val options = Interpreter.Options().apply {
        setNumThreads(4)
        setUseXNNPACK(true)
      }
      interpreter = Interpreter(buffer, options)
      loadedModelPath = cleanTflite
      activeBackend = "GPU (OpenGL ES 3.0 2K)"
      Log.i(TAG, "2K AI model verified with XNNPACK + GLSL 2K")
      return buildSuccessResult(shaderValid)
    } catch (e: Throwable) {
      Log.w(TAG, "TFLite init error, falling back to GPU 2K shader: ${e.message}")
      release()
      activeBackend = "GPU (OpenGL ES 3.0 2K)"
      return mapOf(
        "loaded" to shaderValid,
        "tfliteLoaded" to false,
        "shaderLoaded" to shaderValid,
        "backend" to activeBackend
      )
    }
  }

  private fun buildSuccessResult(shaderValid: Boolean): Map<String, Any> {
    val interp = interpreter
    val inShape = try { interp?.getInputTensor(0)?.shape()?.toList() ?: emptyList() } catch (_: Throwable) { emptyList() }
    val outShape = try { interp?.getOutputTensor(0)?.shape()?.toList() ?: emptyList() } catch (_: Throwable) { emptyList() }
    return mapOf(
      "loaded" to true,
      "tfliteLoaded" to true,
      "shaderLoaded" to shaderValid,
      "backend" to activeBackend,
      "inputShape" to inShape,
      "outputShape" to outShape
    )
  }

  @Synchronized
  fun release() {
    try { interpreter?.close() } catch (_: Throwable) {}
    try { nnApiDelegate?.close() } catch (_: Throwable) {}
    try { gpuDelegate?.close() } catch (_: Throwable) {}
    interpreter = null
    nnApiDelegate = null
    gpuDelegate = null
    loadedModelPath = null
  }
}
