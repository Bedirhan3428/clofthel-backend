package expo.modules.ultraclarity

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class UltraClarityModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("UltraClarity")

    Function("simulateTouch") { reactTag: Int, x: Float, y: Float ->
      val activity = appContext.currentActivity ?: return@Function false
      val view = activity.findViewById<android.view.View>(reactTag) ?: return@Function false

      activity.runOnUiThread {
        val downTime = android.os.SystemClock.uptimeMillis()
        val downEvent = android.view.MotionEvent.obtain(
          downTime, downTime, android.view.MotionEvent.ACTION_DOWN, x, y, 0
        )
        view.dispatchTouchEvent(downEvent)

        val upEvent = android.view.MotionEvent.obtain(
          downTime, downTime + 50, android.view.MotionEvent.ACTION_UP, x, y, 0
        )
        view.dispatchTouchEvent(upEvent)

        downEvent.recycle()
        upEvent.recycle()
      }
      true
    }

    AsyncFunction("getHardwareCapabilities") {
      HardwareAccelerator.getCapabilities()
    }

    AsyncFunction("verifyAndLoadModel") { tflitePath: String?, shaderPath: String? ->
      HardwareAccelerator.verifyAndLoadModel(tflitePath, shaderPath)
    }

    Function("releaseModel") {
      HardwareAccelerator.release()
      true
    }

    View(UltraClarityView::class) {
      Events("onProgress", "onStatusChange")

      Prop("url") { view: UltraClarityView, url: String? ->
        view.setUrl(url)
      }
      Prop("isEnhancementActive") { view: UltraClarityView, active: Boolean ->
        view.setEnhancementActive(active)
      }
      Prop("modelPath") { view: UltraClarityView, path: String? ->
        view.setModelPath(path)
      }
      Prop("shaderPath") { view: UltraClarityView, path: String? ->
        view.setShaderPath(path)
      }
      Prop("playbackSpeed") { view: UltraClarityView, speed: Float ->
        view.setPlaybackSpeed(speed)
      }
      Prop("aspectMode") { view: UltraClarityView, mode: String? ->
        view.setAspectMode(mode)
      }
      Prop("startAt") { view: UltraClarityView, seconds: Double ->
        view.setStartAt(seconds)
      }

      AsyncFunction("play") { view: UltraClarityView ->
        view.play()
      }

      AsyncFunction("pause") { view: UltraClarityView ->
        view.pause()
      }

      AsyncFunction("seekTo") { view: UltraClarityView, positionMs: Double ->
        view.seekTo(positionMs.toLong())
      }
    }
  }
}
