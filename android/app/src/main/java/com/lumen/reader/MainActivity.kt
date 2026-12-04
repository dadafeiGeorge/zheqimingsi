package com.lumen.reader

import android.Manifest
import android.annotation.SuppressLint
import android.app.UiModeManager
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.graphics.Color
import android.media.AudioAttributes
import android.media.MediaPlayer
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.provider.MediaStore
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.speech.tts.TextToSpeech
import android.util.Base64
import java.security.KeyStore
import java.util.Locale
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec
import android.view.ActionMode
import android.view.Gravity
import android.view.HapticFeedbackConstants
import android.view.KeyEvent
import android.view.View
import android.view.ViewGroup
import android.view.ViewTreeObserver
import android.view.WindowManager
import android.webkit.JavascriptInterface
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.Toast
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.webkit.WebViewAssetLoader
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import okhttp3.Call
import okhttp3.MediaType.Companion.toMediaTypeOrNull
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject
import java.io.BufferedReader
import java.io.InputStreamReader
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.TimeUnit

class MainActivity : AppCompatActivity() {

    private lateinit var webView: WebView
    private var splashOverlay: FrameLayout? = null
    private var splashDismissed = false
    @Volatile
    private var isNativeSplashReady = false
    @Volatile
    private var suppressNativeSelection = false
    private var activityCreatedAtMs = 0L
    private var initialThemeColor = 0
    private var initialThemeIsDark = false
    private var lastAppliedBarColor: Int? = null
    private var lastAppliedBarDark: Boolean? = null
    private var lastAppliedAppNightMode: Int = Int.MIN_VALUE

    private inner class ReaderWebView(context: Context) : WebView(context) {
        override fun startActionMode(callback: ActionMode.Callback?): ActionMode? {
            if (suppressNativeSelection) return null
            return super.startActionMode(callback)
        }

        override fun startActionMode(callback: ActionMode.Callback?, type: Int): ActionMode? {
            if (suppressNativeSelection) return null
            return super.startActionMode(callback, type)
        }
    }

    private fun isNightConfig(config: Configuration): Boolean {
        return (config.uiMode and Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES
    }
    private lateinit var ttsAuditionEngine: MicrosoftTtsEngine
    private val uiScope = CoroutineScope(SupervisorJob() + Dispatchers.Main)
    private var auditionPlayer: MediaPlayer? = null
    private var auditionSystemTts: TextToSpeech? = null
    @Volatile
    private var auditionSystemTtsReady = false
    private var volumeKeyTurnEnabled = false
    private var filePathCallback: ValueCallback<Array<Uri>>? = null
    private var pendingExportId: String? = null
    private var pendingExportContent: String? = null
    private var pendingExportFileName: String? = null
    private val proxyHttpClient: OkHttpClient by lazy {
        OkHttpClient.Builder()
            .connectTimeout(20, TimeUnit.SECONDS)
            .readTimeout(0, TimeUnit.SECONDS)
            .writeTimeout(30, TimeUnit.SECONDS)
            .followRedirects(true)
            .build()
    }
    private val activeStreamCalls = ConcurrentHashMap<String, Call>()
    private val cachedCatalogJson: String by lazy {
        runCatching {
            assets.open("web/library/catalog.json").bufferedReader(Charsets.UTF_8).use { it.readText() }
        }.getOrDefault("")
    }

    private val filePickerLauncher = registerForActivityResult(
        ActivityResultContracts.StartActivityForResult()
    ) { result ->
        val cb = filePathCallback ?: return@registerForActivityResult
        filePathCallback = null
        if (result.resultCode == RESULT_OK) {
            val data = result.data
            val clip = data?.clipData
            if (clip != null && clip.itemCount > 0) {
                val uris = ArrayList<Uri>(clip.itemCount)
                for (i in 0 until clip.itemCount) {
                    clip.getItemAt(i)?.uri?.let { uris.add(it) }
                }
                cb.onReceiveValue(if (uris.isNotEmpty()) uris.toTypedArray() else null)
            } else {
                val uri = data?.data
                cb.onReceiveValue(if (uri != null) arrayOf(uri) else null)
            }
        } else {
            cb.onReceiveValue(null)
        }
    }

    private val createDocumentLauncher = registerForActivityResult(
        ActivityResultContracts.StartActivityForResult()
    ) { result ->
        val exportId = pendingExportId
        val content = pendingExportContent
        val fileName = pendingExportFileName ?: "export.txt"
        pendingExportId = null
        pendingExportContent = null
        pendingExportFileName = null
        if (exportId == null || content == null) return@registerForActivityResult

        val resObj = JSONObject()
        val uri = result.data?.data
        if (result.resultCode == RESULT_OK && uri != null) {
            try {
                val bytes = content.toByteArray(Charsets.UTF_8)
                contentResolver.openOutputStream(uri, "wt")?.use { out ->
                    out.write(bytes)
                    out.flush()
                } ?: throw IllegalStateException("无法打开目标文件输出流")
                resObj.put("ok", true)
                resObj.put("path", fileName)
            } catch (e: Exception) {
                resObj.put("ok", false)
                resObj.put("error", e.message ?: "写入文件失败")
            }
        } else {
            resObj.put("ok", false)
            resObj.put("cancelled", true)
        }
        val idEsc = JSONObject.quote(exportId)
        val resEsc = JSONObject.quote(resObj.toString())
        runOnUiThread {
            runCatching {
                webView.evaluateJavascript(
                    "window.__onAndroidFileExportResult && window.__onAndroidFileExportResult($idEsc, JSON.parse($resEsc));",
                    null
                )
            }
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        activityCreatedAtMs = System.currentTimeMillis()

        // 保持系统状态栏与导航栏清晰贴合，读取上次保存的主题底色与系统深浅色以彻底消除冷启动闪烁
        WindowCompat.setDecorFitsSystemWindows(window, true)
        val themePrefs = getSharedPreferences("lumen_ui_prefs", MODE_PRIVATE)
        val savedFollowSystem = themePrefs.getBoolean("followSystem", false)
        val savedOled = themePrefs.getBoolean("oledPureBlack", false)
        val systemIsDark = isNightConfig(resources.configuration)
        val savedIsDark = if (savedFollowSystem) systemIsDark else themePrefs.getBoolean("isDark", false)
        val savedBgHex = themePrefs.getString("bgColorHex", "#F7F3EB") ?: "#F7F3EB"
        val effectiveBgHex = when {
            savedIsDark && savedOled -> "#000000"
            savedIsDark -> "#121418"
            savedFollowSystem -> themePrefs.getString("lightBgHex", savedBgHex) ?: "#F7F3EB"
            else -> savedBgHex
        }
        val initColor = runCatching { Color.parseColor(effectiveBgHex) }.getOrDefault(
            if (savedIsDark) Color.parseColor("#121418") else Color.parseColor("#F7F3EB")
        )
        initialThemeColor = initColor
        initialThemeIsDark = savedIsDark
        lastAppliedAppNightMode = themePrefs.getInt("appNightMode", Int.MIN_VALUE)
        val splashBgColor = if (savedIsDark) Color.parseColor("#121418") else Color.parseColor("#F7F3EB")
        applyWindowChromeIfChanged(splashBgColor, savedIsDark, updateWebView = false)

        ttsAuditionEngine = MicrosoftTtsEngine(this)
        requestNotificationPermissionIfNeeded()

        val assetLoader = WebViewAssetLoader.Builder()
            .addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(this))
            .build()

        webView = ReaderWebView(this).apply {
            setBackgroundColor(initColor)
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            settings.databaseEnabled = true
            settings.mediaPlaybackRequiresUserGesture = false
            settings.allowFileAccess = false
            settings.allowContentAccess = true
            settings.mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            settings.cacheMode = WebSettings.LOAD_NO_CACHE
            // 锁定 WebView 缩放基准，防止系统大字体/双击缩放破坏阅读分页与排版布局
            settings.textZoom = 100
            settings.setSupportZoom(false)
            settings.builtInZoomControls = false
            settings.displayZoomControls = false
            settings.useWideViewPort = true
            settings.loadWithOverviewMode = true
            isHorizontalScrollBarEnabled = false
            overScrollMode = WebView.OVER_SCROLL_NEVER

            webViewClient = object : WebViewClient() {
                override fun shouldInterceptRequest(
                    view: WebView,
                    request: WebResourceRequest
                ): WebResourceResponse? {
                    val resp = assetLoader.shouldInterceptRequest(request.url)
                    if (resp != null && request.url.path?.endsWith(".woff2", ignoreCase = true) == true) {
                        resp.mimeType = "font/woff2"
                    }
                    return resp
                }

                override fun onPageFinished(view: WebView?, url: String?) {
                    super.onPageFinished(view, url)
                    // 主通路优先等待前端首帧渲染完成后的 notifyRendererReady()；此处作为 400ms 兜底
                    window.decorView.postDelayed({
                        dismissSplashOverlay(initialThemeColor, initialThemeIsDark)
                    }, 400L)
                }
            }

            webChromeClient = object : WebChromeClient() {
                override fun onShowFileChooser(
                    webView: WebView?,
                    filePathCallback: ValueCallback<Array<Uri>>?,
                    fileChooserParams: FileChooserParams?
                ): Boolean {
                    this@MainActivity.filePathCallback?.onReceiveValue(null)
                    this@MainActivity.filePathCallback = filePathCallback
                    val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
                        addCategory(Intent.CATEGORY_OPENABLE)
                        type = "*/*"
                        if (fileChooserParams?.mode == WebChromeClient.FileChooserParams.MODE_OPEN_MULTIPLE) {
                            putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)
                        }
                    }
                    return try {
                        filePickerLauncher.launch(intent)
                        true
                    } catch (_: Exception) {
                        this@MainActivity.filePathCallback = null
                        false
                    }
                }
            }

            addJavascriptInterface(AndroidJsBridge(), "AndroidBridge")
        }

        val rootContainer = FrameLayout(this).apply {
            setBackgroundColor(initColor)
            addView(
                webView,
                FrameLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    ViewGroup.LayoutParams.MATCH_PARENT
                )
            )
        }

        // Android 12+ 直接复用系统原生 SplashScreen，退场仅做纯 GPU 硬件层透明度淡出，绝不在退场中途改状态栏引发窗口抖动
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            splashScreen.setOnExitAnimationListener { splashScreenView ->
                splashScreenView.animate()
                    .withLayer()
                    .alpha(0f)
                    .setDuration(180L)
                    .withEndAction {
                        runCatching { splashScreenView.remove() }
                    }
                    .start()
            }
        } else {
            // Android 11 及以下：与 values/styles.xml 中 @drawable/splash_screen 同尺寸同图标无缝衔接
            val logoPx = (112 * resources.displayMetrics.density).toInt()
            val overlay = FrameLayout(this).apply {
                setBackgroundColor(splashBgColor)
                isClickable = true
                isFocusable = true
                val logoView = ImageView(this@MainActivity).apply {
                    setImageResource(R.mipmap.ic_launcher)
                    scaleType = ImageView.ScaleType.FIT_CENTER
                }
                addView(
                    logoView,
                    FrameLayout.LayoutParams(logoPx, logoPx, Gravity.CENTER)
                )
            }
            splashOverlay = overlay
            rootContainer.addView(
                overlay,
                FrameLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    ViewGroup.LayoutParams.MATCH_PARENT
                )
            )
        }

        setContentView(rootContainer)

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            rootContainer.viewTreeObserver.addOnPreDrawListener(object : ViewTreeObserver.OnPreDrawListener {
                override fun onPreDraw(): Boolean {
                    return if (isNativeSplashReady) {
                        rootContainer.viewTreeObserver.removeOnPreDrawListener(this)
                        true
                    } else {
                        false
                    }
                }
            })
        }

        // 安全兜底：极端情况下最多 1.5s 自动撤下开屏层
        rootContainer.postDelayed({ dismissSplashOverlay(initColor, savedIsDark) }, 1500L)

        // 统一接管系统返回键与全面屏边缘侧滑返回：交由前端分层返回栈按层级关闭弹窗/抽屉/页面，绝不误退软件
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                webView.evaluateJavascript(
                    "(function(){ try { return window.__handleAndroidBack ? window.__handleAndroidBack() : 'exit'; } catch(e) { return 'exit'; } })()"
                ) { raw ->
                    val action = raw?.trim()?.trim('"') ?: "exit"
                    when (action) {
                        "consumed" -> {
                            // 前端已消费该次返回事件（关闭弹窗/面板/目录或返回上级页面）
                        }
                        "exit_background" -> {
                            moveTaskToBack(true)
                        }
                        else -> {
                            if (RadioForegroundService.isActivePlayback) {
                                moveTaskToBack(true)
                            } else {
                                finish()
                            }
                        }
                    }
                }
            }
        })

        RadioForegroundService.eventCallback = { json ->
            val escaped = JSONObject.quote(json.toString())
            runOnUiThread {
                webView.evaluateJavascript(
                    "window.__onAndroidRadioEvent && window.__onAndroidRadioEvent(JSON.parse($escaped));",
                    null
                )
            }
        }

        webView.clearCache(true)
        webView.loadUrl("https://appassets.androidplatform.net/assets/web/index.html")
    }

    private fun applyWindowChromeIfChanged(color: Int, isDark: Boolean, updateWebView: Boolean = true) {
        if (lastAppliedBarColor == color && lastAppliedBarDark == isDark) return
        lastAppliedBarColor = color
        lastAppliedBarDark = isDark
        runCatching {
            window.decorView.setBackgroundColor(color)
            if (updateWebView && ::webView.isInitialized) {
                webView.setBackgroundColor(color)
            }
            window.statusBarColor = color
            window.navigationBarColor = color
            val ctrl = WindowInsetsControllerCompat(window, window.decorView)
            ctrl.isAppearanceLightStatusBars = !isDark
            ctrl.isAppearanceLightNavigationBars = !isDark
        }
    }

    private fun dismissSplashOverlay(targetBgColor: Int, targetIsDark: Boolean) {
        if (splashDismissed) return
        splashDismissed = true
        val elapsed = System.currentTimeMillis() - activityCreatedAtMs
        val minHoldMs = 260L
        val delayMs = (minHoldMs - elapsed).coerceAtLeast(0L)

        val releaseSplash: () -> Unit = {
            applyWindowChromeIfChanged(targetBgColor, targetIsDark)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                isNativeSplashReady = true
                runCatching {
                    findViewById<View>(android.R.id.content)?.invalidate()
                }
            } else {
                val overlay = splashOverlay
                if (overlay != null) {
                    overlay.animate()
                        .withLayer()
                        .alpha(0f)
                        .setDuration(180L)
                        .withEndAction {
                            (overlay.parent as? ViewGroup)?.removeView(overlay)
                            splashOverlay = null
                        }
                        .start()
                }
            }
        }

        val waitForGpuCommitAndRelease: () -> Unit = {
            var released = false
            val onceRelease = {
                if (!released) {
                    released = true
                    releaseSplash()
                }
            }
            // 等待 Chromium GPU 线程真正把首屏书架像素提交到 Surface 后再撤下开屏，彻底杜绝 0.x 秒闪烁抖动
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && ::webView.isInitialized) {
                runCatching {
                    webView.postVisualStateCallback(1L, object : WebView.VisualStateCallback() {
                        override fun onComplete(requestId: Long) {
                            onceRelease()
                        }
                    })
                    window.decorView.postDelayed({ onceRelease() }, 220L)
                }.onFailure {
                    onceRelease()
                }
            } else {
                onceRelease()
            }
        }

        if (delayMs > 0L) {
            window.decorView.postDelayed({ waitForGpuCommitAndRelease() }, delayMs)
        } else {
            waitForGpuCommitAndRelease()
        }
    }

    private fun requestNotificationPermissionIfNeeded() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            if (ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS)
                != PackageManager.PERMISSION_GRANTED
            ) {
                ActivityCompat.requestPermissions(this, arrayOf(Manifest.permission.POST_NOTIFICATIONS), 101)
            }
        }
    }

    override fun onKeyDown(keyCode: Int, event: KeyEvent?): Boolean {
        if (volumeKeyTurnEnabled) {
            if (keyCode == KeyEvent.KEYCODE_VOLUME_DOWN) {
                webView.evaluateJavascript("window.__onAndroidVolumeKey && window.__onAndroidVolumeKey('down');", null)
                return true
            }
            if (keyCode == KeyEvent.KEYCODE_VOLUME_UP) {
                webView.evaluateJavascript("window.__onAndroidVolumeKey && window.__onAndroidVolumeKey('up');", null)
                return true
            }
        }
        return super.onKeyDown(keyCode, event)
    }

    override fun onPause() {
        if (::webView.isInitialized) {
            runCatching {
                webView.evaluateJavascript("window.dispatchEvent(new Event('philo-app-background'));", null)
            }
        }
        super.onPause()
    }

    override fun onResume() {
        super.onResume()
        // 息屏或切后台恢复时转发前台事件并主动拉通原生电台状态（防止后台自动切章后 UI 滞后）
        if (::webView.isInitialized) {
            runCatching {
                webView.evaluateJavascript("window.dispatchEvent(new Event('philo-app-foreground'));", null)
                webView.evaluateJavascript(
                    "window.__syncAndroidRadioState && window.__syncAndroidRadioState();",
                    null
                )
            }
        }
    }

    override fun onDestroy() {
        RadioForegroundService.eventCallback = null
        activeStreamCalls.values.forEach { runCatching { it.cancel() } }
        activeStreamCalls.clear()
        auditionPlayer?.release()
        runCatching {
            auditionSystemTts?.stop()
            auditionSystemTts?.shutdown()
        }
        auditionSystemTts = null
        uiScope.cancel()
        super.onDestroy()
    }

    private fun startRadioService(intent: Intent) {
        runCatching {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                ContextCompat.startForegroundService(this, intent)
            } else {
                startService(intent)
            }
        }
    }

    private fun sendToRunningRadioService(intent: Intent) {
        if (!RadioForegroundService.isRunning) return
        runCatching {
            startService(intent)
        }
    }

    override fun onConfigurationChanged(newConfig: Configuration) {
        super.onConfigurationChanged(newConfig)
        val isDark = isNightConfig(newConfig)
        runOnUiThread {
            runCatching {
                if (::webView.isInitialized) {
                    webView.evaluateJavascript(
                        "window.__onAndroidSystemThemeChange && window.__onAndroidSystemThemeChange($isDark);",
                        null
                    )
                }
            }
        }
    }

    inner class AndroidJsBridge {

        @JavascriptInterface
        fun getAppVersion(): String = "v1.4 beta版 (2026.12.03)"

        @JavascriptInterface
        fun notifyRendererReady() {
            runOnUiThread {
                dismissSplashOverlay(initialThemeColor, initialThemeIsDark)
            }
        }

        @JavascriptInterface
        fun isSystemDarkMode(): Boolean = isNightConfig(resources.configuration)

        @JavascriptInterface
        fun setSuppressNativeSelection(suppress: Boolean) {
            suppressNativeSelection = suppress
        }

        @JavascriptInterface
        fun setThemePrefs(isDark: Boolean, bgColorHex: String, followSystem: Boolean, oledPureBlack: Boolean) {
            val targetNightMode = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                when {
                    followSystem -> UiModeManager.MODE_NIGHT_AUTO
                    isDark -> UiModeManager.MODE_NIGHT_YES
                    else -> UiModeManager.MODE_NIGHT_NO
                }
            } else {
                Int.MIN_VALUE
            }
            val nightModeChanged =
                Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && targetNightMode != lastAppliedAppNightMode

            runCatching {
                val ed = getSharedPreferences("lumen_ui_prefs", MODE_PRIVATE)
                    .edit()
                    .putString("bgColorHex", bgColorHex)
                    .putBoolean("isDark", isDark)
                    .putBoolean("followSystem", followSystem)
                    .putBoolean("oledPureBlack", oledPureBlack)
                if (!isDark) {
                    ed.putString("lightBgHex", bgColorHex)
                }
                if (nightModeChanged) {
                    ed.putInt("appNightMode", targetNightMode)
                }
                ed.apply()
            }
            runOnUiThread {
                runCatching {
                    val color = Color.parseColor(bgColorHex)
                    initialThemeColor = color
                    initialThemeIsDark = isDark
                    applyWindowChromeIfChanged(color, isDark)
                }
                // 仅在夜间模式策略真实变化时才调用 UiModeManager，彻底避免冷启动 0.3s 触发冗余 Configuration 抖动闪烁
                if (nightModeChanged && Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                    lastAppliedAppNightMode = targetNightMode
                    runCatching {
                        val uiModeManager = getSystemService(UiModeManager::class.java)
                        uiModeManager?.setApplicationNightMode(targetNightMode)
                    }
                }
            }
        }

        @JavascriptInterface
        fun openExternalUrl(url: String): Boolean {
            if (url.isBlank()) return false
            val trimmed = url.trim()
            if (!trimmed.startsWith("https://", ignoreCase = true) && !trimmed.startsWith("http://", ignoreCase = true)) {
                return false
            }
            runOnUiThread {
                runCatching {
                    val intent = Intent(Intent.ACTION_VIEW, Uri.parse(trimmed)).apply {
                        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    }
                    startActivity(intent)
                }.onFailure {
                    Toast.makeText(this@MainActivity, "无法打开外部链接", Toast.LENGTH_SHORT).show()
                }
            }
            return true
        }

        @JavascriptInterface
        fun getInitialCatalogJson(): String = cachedCatalogJson

        @JavascriptInterface
        fun setStatusBarTheme(isDark: Boolean, bgColorHex: String) {
            runCatching {
                getSharedPreferences("lumen_ui_prefs", MODE_PRIVATE)
                    .edit()
                    .putString("bgColorHex", bgColorHex)
                    .putBoolean("isDark", isDark)
                    .apply()
            }
            runOnUiThread {
                runCatching {
                    val color = Color.parseColor(bgColorHex)
                    window.decorView.setBackgroundColor(color)
                    webView.setBackgroundColor(color)
                    window.statusBarColor = color
                    window.navigationBarColor = color
                    val controller = WindowInsetsControllerCompat(window, window.decorView)
                    controller.isAppearanceLightStatusBars = !isDark
                    controller.isAppearanceLightNavigationBars = !isDark
                }
            }
        }

        @JavascriptInterface
        fun setImmersiveFullscreen(on: Boolean) {
            runOnUiThread {
                runCatching {
                    val controller = WindowInsetsControllerCompat(window, window.decorView)
                    if (on) {
                        controller.systemBarsBehavior =
                            WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
                        controller.hide(WindowInsetsCompat.Type.systemBars())
                    } else {
                        controller.show(WindowInsetsCompat.Type.systemBars())
                    }
                }
            }
        }

        @JavascriptInterface
        fun setKeepScreenOn(on: Boolean) {
            runOnUiThread {
                if (on) window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
                else window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
            }
        }

        @JavascriptInterface
        fun setVolumeKeyTurn(on: Boolean) {
            volumeKeyTurnEnabled = on
        }

        @JavascriptInterface
        fun hapticTick() {
            runOnUiThread {
                webView.performHapticFeedback(HapticFeedbackConstants.CLOCK_TICK)
            }
        }

        @JavascriptInterface
        fun showToast(msg: String) {
            runOnUiThread {
                Toast.makeText(this@MainActivity, msg, Toast.LENGTH_SHORT).show()
            }
        }

        @JavascriptInterface
        fun radioPlayTrack(payloadJson: String) {
            val intent = Intent(this@MainActivity, RadioForegroundService::class.java).apply {
                action = RadioForegroundService.ACTION_PLAY_TRACK
                putExtra(RadioForegroundService.EXTRA_JSON, payloadJson)
            }
            startRadioService(intent)
        }

        @JavascriptInterface
        fun radioPause() {
            val svc = RadioForegroundService.activeInstance
            if (svc != null) {
                svc.postPause()
            } else {
                sendToRunningRadioService(Intent(this@MainActivity, RadioForegroundService::class.java).setAction(RadioForegroundService.ACTION_PAUSE))
            }
        }

        @JavascriptInterface
        fun radioResume() {
            val svc = RadioForegroundService.activeInstance
            if (svc != null) {
                svc.postResume()
            } else if (RadioForegroundService.isRunning) {
                startRadioService(Intent(this@MainActivity, RadioForegroundService::class.java).setAction(RadioForegroundService.ACTION_RESUME))
            }
        }

        @JavascriptInterface
        fun radioStop() {
            val svc = RadioForegroundService.activeInstance
            if (svc != null) {
                svc.postStop()
            } else {
                sendToRunningRadioService(Intent(this@MainActivity, RadioForegroundService::class.java).setAction(RadioForegroundService.ACTION_STOP))
            }
        }

        @JavascriptInterface
        fun radioJumpBlock(index: Int) {
            val svc = RadioForegroundService.activeInstance
            if (svc != null) {
                svc.postJump(index, 0.0)
            } else {
                val intent = Intent(this@MainActivity, RadioForegroundService::class.java).apply {
                    action = RadioForegroundService.ACTION_JUMP
                    putExtra(RadioForegroundService.EXTRA_INDEX, index)
                }
                sendToRunningRadioService(intent)
            }
        }

        @JavascriptInterface
        fun radioJumpToSegmentWithTime(index: Int, startTimeSec: Double) {
            val svc = RadioForegroundService.activeInstance
            if (svc != null) {
                svc.postJump(index, startTimeSec)
            } else {
                val intent = Intent(this@MainActivity, RadioForegroundService::class.java).apply {
                    action = RadioForegroundService.ACTION_JUMP
                    putExtra(RadioForegroundService.EXTRA_INDEX, index)
                    putExtra(RadioForegroundService.EXTRA_TARGET_SEC, startTimeSec)
                }
                sendToRunningRadioService(intent)
            }
        }

        @JavascriptInterface
        fun radioUpdateConfig(configJson: String) {
            val svc = RadioForegroundService.activeInstance
            if (svc != null) {
                svc.postUpdateConfig(configJson)
            } else {
                val intent = Intent(this@MainActivity, RadioForegroundService::class.java).apply {
                    action = RadioForegroundService.ACTION_UPDATE_CONFIG
                    putExtra(RadioForegroundService.EXTRA_JSON, configJson)
                }
                sendToRunningRadioService(intent)
            }
        }

        @JavascriptInterface
        fun radioSeekBy(deltaSec: Double) {
            val svc = RadioForegroundService.activeInstance
            if (svc != null) {
                svc.postSeekBy(deltaSec)
            } else {
                val intent = Intent(this@MainActivity, RadioForegroundService::class.java).apply {
                    action = RadioForegroundService.ACTION_SEEK_BY
                    putExtra(RadioForegroundService.EXTRA_DELTA_SEC, deltaSec)
                }
                sendToRunningRadioService(intent)
            }
        }

        @JavascriptInterface
        fun radioSeekTo(targetSec: Double) {
            val svc = RadioForegroundService.activeInstance
            if (svc != null) {
                svc.postSeekTo(targetSec)
            } else {
                val intent = Intent(this@MainActivity, RadioForegroundService::class.java).apply {
                    action = RadioForegroundService.ACTION_SEEK_TO
                    putExtra(RadioForegroundService.EXTRA_TARGET_SEC, targetSec)
                }
                sendToRunningRadioService(intent)
            }
        }

        @JavascriptInterface
        fun radioSetSleepTimer(sleepEndAtMs: Long, sleepAfterChapter: Boolean) {
            val svc = RadioForegroundService.activeInstance
            if (svc != null) {
                svc.postSetSleepTimer(sleepEndAtMs, sleepAfterChapter)
            } else if (RadioForegroundService.isRunning) {
                val intent = Intent(this@MainActivity, RadioForegroundService::class.java).apply {
                    action = RadioForegroundService.ACTION_SET_SLEEP
                    putExtra(RadioForegroundService.EXTRA_SLEEP_END_AT, sleepEndAtMs)
                    putExtra(RadioForegroundService.EXTRA_SLEEP_AFTER_CHAPTER, sleepAfterChapter)
                }
                sendToRunningRadioService(intent)
            }
        }

        @JavascriptInterface
        fun radioGetState(): String {
            return RadioForegroundService.getSnapshotJson(this@MainActivity)
        }

        @JavascriptInterface
        fun ttsPrefetchSegment(
            text: String,
            voice: String,
            rate: Double,
            pitch: Int,
            azureKey: String,
            azureRegion: String
        ) {
            uiScope.launch {
                runCatching {
                    ttsAuditionEngine.synthesizeToFile(text, voice, rate, pitch, azureKey, azureRegion)
                }
            }
        }

        @JavascriptInterface
        fun ttsGetCacheStats(): String {
            return ttsAuditionEngine.getCacheStatsJson()
        }

        @JavascriptInterface
        fun ttsClearCache() {
            ttsAuditionEngine.clearCache()
        }

        @JavascriptInterface
        fun ttsGetSystemEngineName(): String {
            return runCatching {
                val engine = auditionSystemTts
                val defPkg = engine?.defaultEngine
                if (!defPkg.isNullOrBlank()) {
                    val info = engine.engines.firstOrNull { it.name == defPkg }
                    info?.label?.takeIf { it.isNotBlank() } ?: defPkg
                } else {
                    // 即使尚未初始化试听实例，也通过系统 Settings.Secure 读取当前默认系统 TTS 包名并解析中文应用名
                    val pkg = android.provider.Settings.Secure.getString(
                        contentResolver,
                        "tts_default_synth"
                    )
                    if (!pkg.isNullOrBlank()) {
                        val pm = packageManager
                        val ai = pm.getApplicationInfo(pkg, 0)
                        pm.getApplicationLabel(ai).toString()
                    } else {
                        "系统默认语音引擎"
                    }
                }
            }.getOrDefault("系统默认语音引擎")
        }

        @JavascriptInterface
        fun ttsAudition(
            text: String,
            voice: String,
            rate: Double,
            pitch: Int,
            azureKey: String,
            azureRegion: String
        ) {
            uiScope.launch {
                if (voice == "system-tts") {
                    runCatching {
                        val speakNow: (TextToSpeech) -> Unit = { engine ->
                            // 尊重手机系统默认 TTS 引擎与默认发音人，不强行覆盖已选好的系统语音
                            runCatching {
                                if (engine.voice == null) {
                                    val avail = engine.isLanguageAvailable(Locale.SIMPLIFIED_CHINESE)
                                    if (avail >= TextToSpeech.LANG_AVAILABLE) {
                                        engine.language = Locale.SIMPLIFIED_CHINESE
                                    }
                                }
                            }
                            engine.setSpeechRate(rate.toFloat().coerceIn(0.5f, 2.0f))
                            engine.setPitch((1.0f + pitch / 50.0f).coerceIn(0.6f, 1.5f))
                            engine.speak(text, TextToSpeech.QUEUE_FLUSH, null, "audition_sys_${System.currentTimeMillis()}")
                        }
                        val existing = auditionSystemTts
                        if (existing != null && auditionSystemTtsReady) {
                            speakNow(existing)
                        } else {
                            auditionSystemTts = TextToSpeech(this@MainActivity) { status ->
                                if (status == TextToSpeech.SUCCESS) {
                                    auditionSystemTtsReady = true
                                    auditionSystemTts?.let(speakNow)
                                } else {
                                    Toast.makeText(this@MainActivity, "系统默认语音引擎不可用，请检查手机文字转语音设置", Toast.LENGTH_SHORT).show()
                                }
                            }
                        }
                    }.onFailure { e ->
                        Toast.makeText(this@MainActivity, "系统语音试听失败：${e.message}", Toast.LENGTH_SHORT).show()
                    }
                    return@launch
                }
                try {
                    val file = ttsAuditionEngine.synthesizeToFile(text, voice, rate, pitch, azureKey, azureRegion)
                    auditionPlayer?.release()
                    auditionPlayer = MediaPlayer().apply {
                        setAudioAttributes(
                            AudioAttributes.Builder()
                                .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                                .setUsage(AudioAttributes.USAGE_MEDIA)
                                .build()
                        )
                        setDataSource(file.absolutePath)
                        prepare()
                        start()
                    }
                } catch (e: Exception) {
                    Toast.makeText(this@MainActivity, "试听失败：${e.message}", Toast.LENGTH_SHORT).show()
                }
            }
        }

        @JavascriptInterface
        fun saveImageBase64(base64Png: String, fileName: String): Boolean {
            return try {
                val bytes = Base64.decode(base64Png, Base64.DEFAULT)
                val values = ContentValues().apply {
                    put(MediaStore.Images.Media.DISPLAY_NAME, fileName)
                    put(MediaStore.Images.Media.MIME_TYPE, "image/png")
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                        put(MediaStore.Images.Media.RELATIVE_PATH, "${Environment.DIRECTORY_PICTURES}/哲启明思")
                    }
                }
                val uri = contentResolver.insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, values) ?: return false
                contentResolver.openOutputStream(uri)?.use { it.write(bytes) }
                true
            } catch (_: Exception) {
                false
            }
        }

        @JavascriptInterface
        fun saveTextFile(content: String, fileName: String, mimeType: String): String {
            val safeName = fileName.trim().ifEmpty { "哲启明思导出_${System.currentTimeMillis()}.txt" }
            val safeMime = when {
                safeName.endsWith(".json", ignoreCase = true) -> "application/json"
                safeName.endsWith(".md", ignoreCase = true) || safeName.endsWith(".markdown", ignoreCase = true) -> "text/markdown"
                mimeType.isNotBlank() -> mimeType.substringBefore(';').trim()
                else -> "text/plain"
            }

            // 优先在 Android 10+ (API 29+) 经 MediaStore.Downloads 直接保存至「Download/哲启明思/」（无需存储权限且文件管理器立即可见）
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                var insertedUri: Uri? = null
                try {
                    val relPath = "${Environment.DIRECTORY_DOWNLOADS}/哲启明思"
                    val values = ContentValues().apply {
                        put(MediaStore.Downloads.DISPLAY_NAME, safeName)
                        put(MediaStore.Downloads.MIME_TYPE, safeMime)
                        put(MediaStore.Downloads.RELATIVE_PATH, relPath)
                        put(MediaStore.Downloads.IS_PENDING, 1)
                    }
                    insertedUri = contentResolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values)
                    if (insertedUri != null) {
                        val bytes = content.toByteArray(Charsets.UTF_8)
                        contentResolver.openOutputStream(insertedUri)?.use { out ->
                            out.write(bytes)
                            out.flush()
                        } ?: throw IllegalStateException("无法写入下载目录")

                        val doneValues = ContentValues().apply {
                            put(MediaStore.Downloads.IS_PENDING, 0)
                        }
                        contentResolver.update(insertedUri, doneValues, null, null)

                        var finalName = safeName
                        runCatching {
                            contentResolver.query(
                                insertedUri,
                                arrayOf(MediaStore.Downloads.DISPLAY_NAME),
                                null,
                                null,
                                null
                            )?.use { c ->
                                if (c.moveToFirst()) {
                                    val n = c.getString(0)
                                    if (!n.isNullOrBlank()) finalName = n
                                }
                            }
                        }

                        return JSONObject().apply {
                            put("ok", true)
                            put("path", "Download/哲启明思/$finalName")
                            put("fileName", finalName)
                        }.toString()
                    }
                } catch (_: Exception) {
                    insertedUri?.let { runCatching { contentResolver.delete(it, null, null) } }
                }
            }

            // 兜底：Android 7–9 或 MediaStore 写入受限时，调起系统原生「另存为」文档选择器 (SAF ACTION_CREATE_DOCUMENT)
            val exportId = "exp_${System.currentTimeMillis()}"
            pendingExportId = exportId
            pendingExportContent = content
            pendingExportFileName = safeName
            runOnUiThread {
                try {
                    val intent = Intent(Intent.ACTION_CREATE_DOCUMENT).apply {
                        addCategory(Intent.CATEGORY_OPENABLE)
                        type = safeMime
                        putExtra(Intent.EXTRA_TITLE, safeName)
                    }
                    createDocumentLauncher.launch(intent)
                } catch (e: Exception) {
                    pendingExportId = null
                    pendingExportContent = null
                    pendingExportFileName = null
                    val errObj = JSONObject().apply {
                        put("ok", false)
                        put("error", e.message ?: "无法打开系统保存对话框")
                    }
                    val idEsc = JSONObject.quote(exportId)
                    val resEsc = JSONObject.quote(errObj.toString())
                    runCatching {
                        webView.evaluateJavascript(
                            "window.__onAndroidFileExportResult && window.__onAndroidFileExportResult($idEsc, JSON.parse($resEsc));",
                            null
                        )
                    }
                }
            }
            return JSONObject().apply {
                put("ok", false)
                put("pendingPicker", true)
                put("exportId", exportId)
            }.toString()
        }

        @JavascriptInterface
        fun httpRequest(reqId: String, payloadJson: String) {
            uiScope.launch(Dispatchers.IO) {
                val resultObj = JSONObject()
                try {
                    val payload = JSONObject(payloadJson)
                    val targetUrl = payload.optString("url", "")
                    val method = payload.optString("method", "GET").uppercase(Locale.US)
                    val headersObj = payload.optJSONObject("headers")
                    val bodyStr = if (payload.has("body") && !payload.isNull("body")) payload.optString("body", "") else null
                    val timeoutMs = payload.optLong("timeoutMs", 30000L).coerceIn(3000L, 120000L)

                    val reqBuilder = Request.Builder().url(targetUrl)
                    var explicitContentType: String? = null
                    if (headersObj != null) {
                        val keys = headersObj.keys()
                        while (keys.hasNext()) {
                            val k = keys.next()
                            val v = headersObj.optString(k, "")
                            if (k.equals("content-type", ignoreCase = true) && v.isNotBlank()) {
                                explicitContentType = v
                            }
                            reqBuilder.header(k, v)
                        }
                    }

                    if (method == "GET" || method == "HEAD") {
                        reqBuilder.method(method, null)
                    } else if (bodyStr == null && (method == "DELETE" || method == "MKCOL" || method == "PROPFIND")) {
                        // RFC 4918: 无请求体的 MKCOL / PROPFIND / DELETE 不可附加 application/json Content-Type，防止坚果云/Nextcloud 返回 415
                        reqBuilder.method(method, null)
                    } else {
                        val ct = explicitContentType ?: "application/json; charset=utf-8"
                        val reqBody = (bodyStr ?: "").toRequestBody(ct.toMediaTypeOrNull())
                        reqBuilder.method(method, reqBody)
                    }

                    val client = proxyHttpClient.newBuilder()
                        .callTimeout(timeoutMs, TimeUnit.MILLISECONDS)
                        .build()

                    client.newCall(reqBuilder.build()).execute().use { resp ->
                        val respText = resp.body?.string() ?: ""
                        val respHeaders = JSONObject()
                        for (name in resp.headers.names()) {
                            respHeaders.put(name.lowercase(Locale.US), resp.header(name) ?: "")
                        }
                        val cookiesStr = resp.headers("Set-Cookie")
                            .mapNotNull { it.substringBefore(';').trim().takeIf { p -> p.isNotEmpty() } }
                            .joinToString("; ")
                        resultObj.put("ok", resp.isSuccessful)
                        resultObj.put("status", resp.code)
                        resultObj.put("statusText", resp.message)
                        resultObj.put("finalUrl", resp.request.url.toString())
                        resultObj.put("cookies", cookiesStr)
                        resultObj.put("headers", respHeaders)
                        resultObj.put("body", respText)
                    }
                } catch (e: Exception) {
                    resultObj.put("ok", false)
                    resultObj.put("status", 0)
                    resultObj.put("error", e.message ?: e.javaClass.simpleName)
                }

                val idEscaped = JSONObject.quote(reqId)
                val resEscaped = JSONObject.quote(resultObj.toString())
                runOnUiThread {
                    runCatching {
                        webView.evaluateJavascript(
                            "window.__onAndroidHttpResponse && window.__onAndroidHttpResponse($idEscaped, JSON.parse($resEscaped));",
                            null
                        )
                    }
                }
            }
        }

        @JavascriptInterface
        fun httpStreamStart(reqId: String, payloadJson: String) {
            uiScope.launch(Dispatchers.IO) {
                fun emit(eventType: String, data: String) {
                    val idEscaped = JSONObject.quote(reqId)
                    val evEscaped = JSONObject.quote(eventType)
                    val dataEscaped = JSONObject.quote(data)
                    runOnUiThread {
                        runCatching {
                            webView.evaluateJavascript(
                                "window.__onAndroidHttpStream && window.__onAndroidHttpStream($idEscaped, $evEscaped, $dataEscaped);",
                                null
                            )
                        }
                    }
                }

                try {
                    val payload = JSONObject(payloadJson)
                    val targetUrl = payload.optString("url", "")
                    val method = payload.optString("method", "POST").uppercase(Locale.US)
                    val headersObj = payload.optJSONObject("headers")
                    val bodyStr = if (payload.has("body") && !payload.isNull("body")) payload.optString("body", "") else ""

                    val reqBuilder = Request.Builder().url(targetUrl)
                    var contentType = "application/json; charset=utf-8"
                    if (headersObj != null) {
                        val keys = headersObj.keys()
                        while (keys.hasNext()) {
                            val k = keys.next()
                            val v = headersObj.optString(k, "")
                            if (k.equals("content-type", ignoreCase = true) && v.isNotBlank()) {
                                contentType = v
                            }
                            reqBuilder.header(k, v)
                        }
                    }

                    if (method != "GET" && method != "HEAD") {
                        reqBuilder.method(method, bodyStr.toRequestBody(contentType.toMediaTypeOrNull()))
                    } else {
                        reqBuilder.method(method, null)
                    }

                    val call = proxyHttpClient.newCall(reqBuilder.build())
                    activeStreamCalls[reqId] = call
                    call.execute().use { resp ->
                        if (!resp.isSuccessful) {
                            val errText = resp.body?.string() ?: "HTTP ${resp.code}"
                            emit("error", "HTTP ${resp.code}: $errText")
                            return@launch
                        }
                        val stream = resp.body?.byteStream()
                        if (stream == null) {
                            emit("done", "")
                            return@launch
                        }
                        BufferedReader(InputStreamReader(stream, Charsets.UTF_8)).use { reader ->
                            while (true) {
                                val line = reader.readLine() ?: break
                                emit("chunk", line + "\n")
                            }
                        }
                        emit("done", "")
                    }
                } catch (e: Exception) {
                    if (activeStreamCalls.containsKey(reqId)) {
                        emit("error", e.message ?: "流式连接中断")
                    } else {
                        emit("done", "")
                    }
                } finally {
                    activeStreamCalls.remove(reqId)
                }
            }
        }

        @JavascriptInterface
        fun httpStreamAbort(reqId: String) {
            val call = activeStreamCalls.remove(reqId)
            runCatching { call?.cancel() }
        }

        private fun getOrCreateKeyStoreKey(): SecretKey {
            val alias = "lumen_sync_secret_aes_v1"
            val ks = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
            val existing = ks.getKey(alias, null) as? SecretKey
            if (existing != null) return existing
            val keyGen = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
            val spec = KeyGenParameterSpec.Builder(
                alias,
                KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT
            )
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .build()
            keyGen.init(spec)
            return keyGen.generateKey()
        }

        @JavascriptInterface
        fun saveSecret(key: String, value: String): Boolean {
            val cleanKey = key.trim()
            if (cleanKey.isEmpty()) return false
            val prefs = getSharedPreferences("lumen_secure_prefs", MODE_PRIVATE)
            if (value.isEmpty()) {
                prefs.edit().remove(cleanKey).apply()
                return true
            }
            return try {
                val cipher = Cipher.getInstance("AES/GCM/NoPadding")
                cipher.init(Cipher.ENCRYPT_MODE, getOrCreateKeyStoreKey())
                val iv = cipher.iv
                val encrypted = cipher.doFinal(value.toByteArray(Charsets.UTF_8))
                val payload = "ks1:" + Base64.encodeToString(iv, Base64.NO_WRAP) + ":" +
                    Base64.encodeToString(encrypted, Base64.NO_WRAP)
                prefs.edit().putString(cleanKey, payload).apply()
                true
            } catch (_: Exception) {
                runCatching {
                    val fallback = "b64:" + Base64.encodeToString(value.toByteArray(Charsets.UTF_8), Base64.NO_WRAP)
                    prefs.edit().putString(cleanKey, fallback).apply()
                    true
                }.getOrDefault(false)
            }
        }

        @JavascriptInterface
        fun loadSecret(key: String): String {
            val cleanKey = key.trim()
            if (cleanKey.isEmpty()) return ""
            val prefs = getSharedPreferences("lumen_secure_prefs", MODE_PRIVATE)
            val stored = prefs.getString(cleanKey, null) ?: return ""
            return try {
                when {
                    stored.startsWith("ks1:") -> {
                        val parts = stored.split(":")
                        if (parts.size != 3) return ""
                        val iv = Base64.decode(parts[1], Base64.NO_WRAP)
                        val encrypted = Base64.decode(parts[2], Base64.NO_WRAP)
                        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
                        cipher.init(Cipher.DECRYPT_MODE, getOrCreateKeyStoreKey(), GCMParameterSpec(128, iv))
                        String(cipher.doFinal(encrypted), Charsets.UTF_8)
                    }
                    stored.startsWith("b64:") -> {
                        String(Base64.decode(stored.removePrefix("b64:"), Base64.NO_WRAP), Charsets.UTF_8)
                    }
                    else -> ""
                }
            } catch (_: Exception) {
                ""
            }
        }

        @JavascriptInterface
        fun deleteSecret(key: String): Boolean {
            val cleanKey = key.trim()
            if (cleanKey.isEmpty()) return false
            val prefs = getSharedPreferences("lumen_secure_prefs", MODE_PRIVATE)
            prefs.edit().remove(cleanKey).apply()
            return true
        }
    }
}
