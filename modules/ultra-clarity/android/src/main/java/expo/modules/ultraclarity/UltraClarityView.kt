package expo.modules.ultraclarity

import android.content.Context
import android.graphics.Color
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.util.Log
import android.view.ViewGroup
import android.widget.FrameLayout
import androidx.annotation.OptIn
import androidx.media3.common.C
import androidx.media3.common.Effect
import androidx.media3.common.MediaItem
import androidx.media3.common.PlaybackParameters
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.DefaultHttpDataSource
import androidx.media3.effect.Presentation
import androidx.media3.exoplayer.DefaultLoadControl
import androidx.media3.exoplayer.DefaultRenderersFactory
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import androidx.media3.exoplayer.trackselection.DefaultTrackSelector
import androidx.media3.ui.AspectRatioFrameLayout
import androidx.media3.ui.PlayerView
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.viewevent.EventDispatcher
import expo.modules.kotlin.views.ExpoView

@OptIn(UnstableApi::class)
class UltraClarityView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  companion object {
    private const val TAG = "UltraClarityView"
  }

  private val playerView = PlayerView(context)
  private var player: ExoPlayer? = null
  private var isEnhancementActive = false
  private var videoUrl: String? = null
  private var modelPath: String? = null
  private var shaderPath: String? = null
  private var playbackSpeed: Float = 1.0f
  private var startAtMs: Long = 0L
  private var appliedStartAt: Boolean = false

  private val onProgress by EventDispatcher()
  private val onStatusChange by EventDispatcher()

  private val progressHandler = Handler(Looper.getMainLooper())
  private val progressRunnable = object : Runnable {
    override fun run() {
      player?.let {
        onProgress(
          mapOf(
            "currentTime" to (it.currentPosition / 1000.0),
            "duration" to (if (it.duration > 0) it.duration / 1000.0 else 0.0),
            "bufferedPosition" to (it.bufferedPosition / 1000.0)
          )
        )
      }
      progressHandler.postDelayed(this, 500)
    }
  }

  init {
    playerView.layoutParams = FrameLayout.LayoutParams(
      ViewGroup.LayoutParams.MATCH_PARENT,
      ViewGroup.LayoutParams.MATCH_PARENT
    )
    playerView.setBackgroundColor(Color.BLACK)
    playerView.useController = false
    playerView.resizeMode = AspectRatioFrameLayout.RESIZE_MODE_FIT
    addView(playerView)

    initializePlayer()
  }

  private fun initializePlayer() {
    if (player != null) return

    val loadControl = DefaultLoadControl.Builder()
      .setBufferDurationsMs(
        25000,
        90000,
        2000,
        4000
      )
      .setPrioritizeTimeOverSizeThresholds(true)
      .build()

    val renderersFactory = DefaultRenderersFactory(context).apply {
      setExtensionRendererMode(DefaultRenderersFactory.EXTENSION_RENDERER_MODE_PREFER)
      setEnableDecoderFallback(true)
    }

    val trackSelector = DefaultTrackSelector(context).apply {
      setParameters(
        buildUponParameters()
          .setMaxVideoSize(Int.MAX_VALUE, Int.MAX_VALUE)
          .setMaxVideoBitrate(Int.MAX_VALUE)
          .setForceHighestSupportedBitrate(true)
      )
    }

    player = ExoPlayer.Builder(context, renderersFactory)
      .setLoadControl(loadControl)
      .setTrackSelector(trackSelector)
      .build()
      .apply {
        playerView.player = this
        repeatMode = ExoPlayer.REPEAT_MODE_OFF
        videoScalingMode = C.VIDEO_SCALING_MODE_SCALE_TO_FIT
        videoChangeFrameRateStrategy = C.VIDEO_CHANGE_FRAME_RATE_STRATEGY_ONLY_IF_SEAMLESS
        playbackParameters = PlaybackParameters(playbackSpeed)

        addListener(object : Player.Listener {
          override fun onIsPlayingChanged(isPlaying: Boolean) {
            onStatusChange(
              mapOf(
                "isPlaying" to isPlaying,
                "backend" to HardwareAccelerator.activeBackend,
                "is2KActive" to isEnhancementActive
              )
            )
            if (isPlaying) {
              progressHandler.removeCallbacks(progressRunnable)
              progressHandler.post(progressRunnable)
            } else {
              progressHandler.removeCallbacks(progressRunnable)
            }
          }

          override fun onPlaybackStateChanged(playbackState: Int) {
            if (playbackState == Player.STATE_READY && !appliedStartAt && startAtMs > 0L) {
              appliedStartAt = true
              seekTo(startAtMs)
            }
            onStatusChange(
              mapOf(
                "isBuffering" to (playbackState == Player.STATE_BUFFERING),
                "isEnded" to (playbackState == Player.STATE_ENDED),
                "isReady" to (playbackState == Player.STATE_READY),
                "backend" to HardwareAccelerator.activeBackend,
                "is2KActive" to isEnhancementActive
              )
            )
          }
        })
      }

    applyVideoEffects()
  }

  private fun applyVideoEffects() {
    val p = player ?: return
    try {
      if (isEnhancementActive) {
        // Initialize downloaded NPU/GPU TFLite model in background if provided
        if (!modelPath.isNullOrEmpty() || !shaderPath.isNullOrEmpty()) {
          HardwareAccelerator.verifyAndLoadModel(modelPath, shaderPath)
        }
        // True 2K (2560x1440) GPU output target + real-time Anime 2K GPU shader
        val effects: List<Effect> = listOf(
          Presentation.createForHeight(1440),
          Anime2KGlEffect(0.75f)
        )
        p.setVideoEffects(effects)
        Log.i(TAG, "Real 2K (1440p) GPU/NPU effect pipeline ENABLED (${HardwareAccelerator.activeBackend})")
      } else {
        p.setVideoEffects(emptyList())
        Log.i(TAG, "2K effect pipeline DISABLED")
      }
    } catch (e: Throwable) {
      Log.w(TAG, "Could not apply 2K effects: ${e.message}")
      try {
        p.setVideoEffects(emptyList())
      } catch (_: Throwable) {}
    }
  }

  private fun getRefererForUrl(url: String): Pair<String, String> {
    if (url.contains("tranimeizle.")) {
      return Pair("https://www.tranimeizle.live/", "https://www.tranimeizle.live")
    }
    if (url.contains("optraco.top")) {
      try {
        val parts = url.split("/plateau/")
        if (parts.size > 1) {
          val remaining = parts[1].split("/")
          val id1 = remaining[0]
          var id2 = if (remaining.size > 1) remaining[1].replace(".m3u8", "").split("?")[0] else ""
          if (id2.length > 40) id2 = id2.substring(0, 40)
          return Pair("https://optraco.top/explorer/$id1/$id2", "https://optraco.top")
        }
      } catch (_: Exception) {}
      return Pair("https://optraco.top/", "https://optraco.top")
    }
    return Pair("https://www.tranimeizle.live/", "https://www.tranimeizle.live")
  }

  fun setUrl(url: String?) {
    if (url == videoUrl && url != null) return
    videoUrl = url
    appliedStartAt = false
    if (url != null) {
      val uri = Uri.parse(url)
      val (referer, origin) = getRefererForUrl(url)

      val dataSourceFactory = DefaultHttpDataSource.Factory()
        .setUserAgent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36")
        .setAllowCrossProtocolRedirects(true)
        .setDefaultRequestProperties(
          mapOf(
            "Referer" to referer,
            "Origin" to origin
          )
        )

      val mediaSource = DefaultMediaSourceFactory(context)
        .setDataSourceFactory(dataSourceFactory)
        .createMediaSource(MediaItem.fromUri(uri))

      applyVideoEffects()
      player?.setMediaSource(mediaSource)
      player?.prepare()
      player?.playWhenReady = true
    } else {
      player?.stop()
    }
  }

  fun setEnhancementActive(active: Boolean) {
    if (isEnhancementActive != active) {
      isEnhancementActive = active
      applyVideoEffects()
    }
  }

  fun setModelPath(path: String?) {
    modelPath = path
    if (isEnhancementActive && !path.isNullOrEmpty()) {
      HardwareAccelerator.verifyAndLoadModel(modelPath, shaderPath)
    }
  }

  fun setShaderPath(path: String?) {
    shaderPath = path
  }

  fun setPlaybackSpeed(speed: Float) {
    val clamped = speed.coerceIn(0.25f, 3.0f)
    playbackSpeed = clamped
    player?.playbackParameters = PlaybackParameters(clamped)
  }

  fun setAspectMode(mode: String?) {
    playerView.resizeMode = if (mode == "cover") {
      AspectRatioFrameLayout.RESIZE_MODE_ZOOM
    } else {
      AspectRatioFrameLayout.RESIZE_MODE_FIT
    }
  }

  fun setStartAt(seconds: Double) {
    startAtMs = if (seconds > 0) (seconds * 1000.0).toLong() else 0L
  }

  fun play() {
    player?.play()
  }

  fun pause() {
    player?.pause()
  }

  fun seekTo(positionMs: Long) {
    player?.seekTo(positionMs.coerceAtLeast(0L))
  }

  override fun onDetachedFromWindow() {
    super.onDetachedFromWindow()
    progressHandler.removeCallbacks(progressRunnable)
    player?.release()
    player = null
  }
}
