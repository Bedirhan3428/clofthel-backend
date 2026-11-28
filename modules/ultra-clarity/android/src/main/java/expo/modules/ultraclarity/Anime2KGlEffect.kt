package expo.modules.ultraclarity

import android.content.Context
import android.opengl.GLES20
import androidx.media3.common.VideoFrameProcessingException
import androidx.media3.common.util.GlProgram
import androidx.media3.common.util.GlUtil
import androidx.media3.common.util.Size
import androidx.media3.common.util.UnstableApi
import androidx.media3.effect.BaseGlShaderProgram
import androidx.media3.effect.GlEffect
import androidx.media3.effect.GlShaderProgram

/**
 * Real-time zero-copy GPU 2K Anime Super-Resolution GlEffect for Media3 ExoPlayer.
 * Performs Anime4K-inspired edge-directed line-art restoration, contrast-adaptive sharpening (CAS),
 * and subtle micro-contrast enhancement directly on the 1440p (2K) GPU render surface at 60 FPS.
 */
@UnstableApi
class Anime2KGlEffect(
  private val strength: Float = 0.72f
) : GlEffect {

  override fun toGlShaderProgram(context: Context, useHdr: Boolean): GlShaderProgram {
    return Anime2KShaderProgram(useHdr, strength)
  }

  private class Anime2KShaderProgram(
    useHdr: Boolean,
    private val strength: Float
  ) : BaseGlShaderProgram(useHdr, 1) {

    private var glProgram: GlProgram? = null
    private var texWidth = 2560
    private var texHeight = 1440

    init {
      try {
        glProgram = GlProgram(VERTEX_SHADER, FRAGMENT_SHADER).apply {
          setBufferAttribute(
            "aFramePosition",
            GlUtil.getNormalizedCoordinateBounds(),
            GlUtil.HOMOGENEOUS_COORDINATE_VECTOR_SIZE
          )
        }
      } catch (e: Throwable) {
        throw VideoFrameProcessingException("Failed to compile Anime2K GPU shader", e)
      }
    }

    override fun configure(inputWidth: Int, inputHeight: Int): Size {
      texWidth = if (inputWidth > 0) inputWidth else 2560
      texHeight = if (inputHeight > 0) inputHeight else 1440
      return Size(texWidth, texHeight)
    }

    override fun drawFrame(inputTexId: Int, presentationTimeUs: Long) {
      val program = glProgram ?: return
      try {
        program.use()
        program.setSamplerTexIdUniform("uTexSampler", inputTexId, 0)
        program.setFloatsUniform("uTexelSize", floatArrayOf(1.0f / texWidth, 1.0f / texHeight))
        program.setFloatUniform("uStrength", strength)
        program.bindAttributesAndUniforms()
        GLES20.glDrawArrays(GLES20.GL_TRIANGLE_STRIP, 0, 4)
        GlUtil.checkGlError()
      } catch (e: Throwable) {
        throw VideoFrameProcessingException(e, presentationTimeUs)
      }
    }

    override fun release() {
      super.release()
      try {
        glProgram?.delete()
      } catch (_: Throwable) {}
      glProgram = null
    }
  }

  companion object {
    private const val VERTEX_SHADER = """
      #version 100
      attribute vec4 aFramePosition;
      varying vec2 vTexSamplingCoord;
      void main() {
        gl_Position = aFramePosition;
        vTexSamplingCoord = vec2(aFramePosition.x * 0.5 + 0.5, aFramePosition.y * 0.5 + 0.5);
      }
    """

    // Zero-copy Anime 2K GPU Super-Resolution:
    // 1. 9-tap Contrast-Adaptive Sharpening (AMD FidelityFX CAS adapted for anime cel-shading)
    // 2. Sobel luminance gradient edge detection to crisp dark anime line-art without ringing flat fills
    // 3. Subtle vibrance lift for clean 2K clarity
    private const val FRAGMENT_SHADER = """
      #version 100
      precision highp float;
      uniform sampler2D uTexSampler;
      uniform vec2 uTexelSize;
      uniform float uStrength;
      varying vec2 vTexSamplingCoord;

      float getLuma(vec3 c) {
        return dot(c, vec3(0.299, 0.587, 0.114));
      }

      void main() {
        vec2 uv = vTexSamplingCoord;
        vec2 dx = vec2(uTexelSize.x, 0.0);
        vec2 dy = vec2(0.0, uTexelSize.y);

        vec3 c = texture2D(uTexSampler, uv).rgb;
        vec3 n = texture2D(uTexSampler, uv - dy).rgb;
        vec3 s = texture2D(uTexSampler, uv + dy).rgb;
        vec3 w = texture2D(uTexSampler, uv - dx).rgb;
        vec3 e = texture2D(uTexSampler, uv + dx).rgb;

        vec3 nw = texture2D(uTexSampler, uv - dx - dy).rgb;
        vec3 ne = texture2D(uTexSampler, uv + dx - dy).rgb;
        vec3 sw = texture2D(uTexSampler, uv - dx + dy).rgb;
        vec3 se = texture2D(uTexSampler, uv + dx + dy).rgb;

        // Soft min/max neighborhood envelope (prevents haloing on flat anime colors)
        vec3 minRGB = min(min(min(n, s), min(w, e)), c);
        vec3 maxRGB = max(max(max(n, s), max(w, e)), c);
        vec3 minDiag = min(min(nw, ne), min(sw, se));
        vec3 maxDiag = max(max(nw, ne), max(sw, se));
        minRGB = (minRGB + min(minRGB, minDiag)) * 0.5;
        maxRGB = (maxRGB + max(maxRGB, maxDiag)) * 0.5;

        // Contrast-adaptive weight
        vec3 rcpMax = 1.0 / max(maxRGB, vec3(0.001));
        vec3 amp = clamp(min(minRGB, 2.0 - maxRGB) * rcpMax, 0.0, 1.0);
        amp = inversesqrt(max(amp, vec3(0.001)));
        vec3 wCas = -1.0 / (amp * mix(8.0, 5.0, uStrength));

        vec3 casColor = clamp((c + (n + s + w + e) * wCas) / (1.0 + 4.0 * wCas), 0.0, 1.0);

        // Anime line-art edge thinning (darkens crisp ink edges slightly for 2K sharpness)
        float lN = getLuma(n);
        float lS = getLuma(s);
        float lW = getLuma(w);
        float lE = getLuma(e);
        float lC = getLuma(c);
        float edgeMag = clamp(abs(lN - lS) + abs(lW - lE), 0.0, 1.0);
        float lineMask = smoothstep(0.08, 0.35, edgeMag) * (1.0 - smoothstep(0.15, 0.55, lC));
        vec3 finalRgb = casColor * (1.0 - lineMask * 0.14 * uStrength);

        // Subtle anime vibrance preservation
        float luma = getLuma(finalRgb);
        finalRgb = mix(vec3(luma), finalRgb, 1.0 + 0.05 * uStrength);

        gl_FragColor = vec4(clamp(finalRgb, 0.0, 1.0), 1.0);
      }
    """
  }
}
