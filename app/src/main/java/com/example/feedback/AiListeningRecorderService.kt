package com.example.feedback

import android.app.Activity
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.hardware.display.DisplayManager
import android.hardware.display.VirtualDisplay
import android.media.MediaRecorder
import android.media.projection.MediaProjection
import android.media.projection.MediaProjectionManager
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.util.DisplayMetrics
import android.util.Log
import android.view.WindowManager
import androidx.core.app.NotificationCompat
import androidx.core.content.IntentCompat
import com.example.MainActivity
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import java.io.File
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import kotlin.math.min
import kotlin.math.roundToInt

/**
 * Foreground service that captures screen video + microphone audio during Admin AI Listening Mode
 * and streams the completed MP4 to Google Drive via AiListeningDriveUploader.
 */
class AiListeningRecorderService : Service() {

    companion object {
        private const val TAG = "AiListeningService"
        private const val CHANNEL_ID = "ai_listening_recorder"
        private const val NOTIF_ID = 7007

        const val ACTION_START = "com.example.feedback.ACTION_START_AI_LISTENING"
        const val ACTION_STOP = "com.example.feedback.ACTION_STOP_AI_LISTENING"

        const val EXTRA_RESULT_CODE = "extra_result_code"
        const val EXTRA_RESULT_DATA = "extra_result_data"
        const val EXTRA_UPLOAD_URL = "extra_upload_url"
        const val EXTRA_DEVICE_NAME = "extra_device_name"
    }

    private val serviceScope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)

    private var mediaProjection: MediaProjection? = null
    private var virtualDisplay: VirtualDisplay? = null
    private var mediaRecorder: MediaRecorder? = null
    private var currentOutputFile: File? = null
    private var currentUploadUrl: String = ""
    private var currentDeviceName: String = Build.MODEL ?: "POS Device"
    private var isStopping = false

    private val projectionCallback = object : MediaProjection.Callback() {
        override fun onStop() {
            Log.i(TAG, "MediaProjection stopped externally")
            if (!isStopping) {
                stopRecordingAndUpload()
            }
        }
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        ensureNotificationChannel()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACTION_START -> {
                val resultCode = intent.getIntExtra(EXTRA_RESULT_CODE, Activity.RESULT_CANCELED)
                val resultData = IntentCompat.getParcelableExtra(intent, EXTRA_RESULT_DATA, Intent::class.java)
                currentUploadUrl = intent.getStringExtra(EXTRA_UPLOAD_URL).orEmpty()
                currentDeviceName = intent.getStringExtra(EXTRA_DEVICE_NAME).orEmpty().ifBlank {
                    Build.MODEL ?: "POS Device"
                }

                if (resultCode != Activity.RESULT_OK || resultData == null) {
                    Log.w(TAG, "Invalid MediaProjection result; stopping service")
                    AiListeningController.postStatus("Screen capture permission was not granted")
                    stopSelf()
                    return START_NOT_STICKY
                }

                startForegroundCompat(buildNotification())
                startRecording(resultCode, resultData)
            }

            ACTION_STOP -> {
                stopRecordingAndUpload()
            }
        }
        return START_NOT_STICKY
    }

    override fun onDestroy() {
        releaseRecorderResources()
        AiListeningController.setRecording(false)
        serviceScope.cancel()
        super.onDestroy()
    }

    private fun startForegroundCompat(notification: Notification) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startForeground(
                NOTIF_ID,
                notification,
                ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION or
                    ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE
            )
        } else {
            startForeground(NOTIF_ID, notification)
        }
    }

    private fun startRecording(resultCode: Int, resultData: Intent) {
        if (AiListeningController.isRecording.value) return
        isStopping = false

        try {
            val projectionManager = getSystemService(Context.MEDIA_PROJECTION_SERVICE) as MediaProjectionManager
            val projection = projectionManager.getMediaProjection(resultCode, resultData)
            if (projection == null) {
                throw IllegalStateException("MediaProjection returned null")
            }
            mediaProjection = projection
            projection.registerCallback(projectionCallback, Handler(Looper.getMainLooper()))

            val (captureWidth, captureHeight, densityDpi) = resolveCaptureMetrics()
            val pendingDir = AiListeningDriveUploader.getPendingDirectory(this)
            val stamp = SimpleDateFormat("yyyyMMdd_HHmmss", Locale.US).format(Date())
            val outFile = File(pendingDir, "filtr_ai_$stamp.mp4")
            currentOutputFile = outFile

            val recorder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                MediaRecorder(this)
            } else {
                @Suppress("DEPRECATION")
                MediaRecorder()
            }

            recorder.apply {
                setAudioSource(MediaRecorder.AudioSource.MIC)
                setVideoSource(MediaRecorder.VideoSource.SURFACE)
                setOutputFormat(MediaRecorder.OutputFormat.MPEG_4)
                setOutputFile(outFile.absolutePath)
                setVideoSize(captureWidth, captureHeight)
                setVideoEncoder(MediaRecorder.VideoEncoder.H264)
                setAudioEncoder(MediaRecorder.AudioEncoder.AAC)
                setVideoEncodingBitRate(1_800_000)
                setVideoFrameRate(24)
                setAudioEncodingBitRate(64_000)
                setAudioSamplingRate(44_100)
                setAudioChannels(1)
                prepare()
            }
            mediaRecorder = recorder

            virtualDisplay = projection.createVirtualDisplay(
                "FILTR_AI_Listening",
                captureWidth,
                captureHeight,
                densityDpi,
                DisplayManager.VIRTUAL_DISPLAY_FLAG_AUTO_MIRROR,
                recorder.surface,
                null,
                null
            )

            recorder.start()
            AiListeningController.setRecording(true)
            AiListeningController.postStatus("AI Listening Mode active — navigate & speak, tap Stop when done")
        } catch (e: Exception) {
            Log.e(TAG, "Failed to start AI Listening recording: ${e.message}", e)
            AiListeningController.setRecording(false)
            AiListeningController.postStatus("Could not start AI Listening recording: ${e.message}")
            releaseRecorderResources()
            currentOutputFile?.delete()
            currentOutputFile = null
            stopForeground(STOP_FOREGROUND_REMOVE)
            stopSelf()
        }
    }

    private fun stopRecordingAndUpload() {
        if (isStopping) return
        isStopping = true

        AiListeningController.setRecording(false)

        try {
            mediaRecorder?.stop()
        } catch (e: Exception) {
            Log.w(TAG, "MediaRecorder stop warning: ${e.message}")
        }

        releaseRecorderResources()
        AiListeningController.refreshPendingCount(this)

        val uploadUrl = currentUploadUrl
        val deviceName = currentDeviceName

        serviceScope.launch(Dispatchers.IO) {
            try {
                AiListeningDriveUploader.uploadPendingRecordings(
                    context = applicationContext,
                    uploadWebhookUrl = uploadUrl,
                    deviceName = deviceName
                )
            } finally {
                stopForeground(STOP_FOREGROUND_REMOVE)
                stopSelf()
            }
        }
    }

    private fun releaseRecorderResources() {
        try {
            virtualDisplay?.release()
        } catch (_: Exception) {
        } finally {
            virtualDisplay = null
        }

        try {
            mediaRecorder?.reset()
            mediaRecorder?.release()
        } catch (_: Exception) {
        } finally {
            mediaRecorder = null
        }

        try {
            mediaProjection?.unregisterCallback(projectionCallback)
            mediaProjection?.stop()
        } catch (_: Exception) {
        } finally {
            mediaProjection = null
        }
    }

    private fun resolveCaptureMetrics(): Triple<Int, Int, Int> {
        val metrics = DisplayMetrics()
        val wm = getSystemService(Context.WINDOW_SERVICE) as WindowManager
        @Suppress("DEPRECATION")
        wm.defaultDisplay.getRealMetrics(metrics)

        val rawW = metrics.widthPixels.coerceAtLeast(320)
        val rawH = metrics.heightPixels.coerceAtLeast(320)
        val shortSide = min(rawW, rawH)
        val scale = if (shortSide > 720) 720f / shortSide.toFloat() else 1f

        val scaledW = (((rawW * scale).roundToInt() / 16) * 16).coerceAtLeast(320)
        val scaledH = (((rawH * scale).roundToInt() / 16) * 16).coerceAtLeast(320)
        return Triple(scaledW, scaledH, metrics.densityDpi)
    }

    private fun ensureNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            if (nm.getNotificationChannel(CHANNEL_ID) == null) {
                val channel = NotificationChannel(
                    CHANNEL_ID,
                    "AI Listening Mode",
                    NotificationManager.IMPORTANCE_LOW
                ).apply {
                    description = "Shows when FILTR Admin AI Listening Mode is recording screen & voice"
                }
                nm.createNotificationChannel(channel)
            }
        }
    }

    private fun buildNotification(): Notification {
        val openAppIntent = Intent(this, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        val openPending = PendingIntent.getActivity(
            this,
            0,
            openAppIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val stopIntent = Intent(this, AiListeningRecorderService::class.java).apply {
            action = ACTION_STOP
        }
        val stopPending = PendingIntent.getService(
            this,
            1,
            stopIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        return NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(android.R.drawable.ic_btn_speak_now)
            .setContentTitle("AI Listening Mode Active")
            .setContentText("Recording screen, touch markers & voice. Tap Stop when done.")
            .setOngoing(true)
            .setContentIntent(openPending)
            .addAction(android.R.drawable.ic_media_pause, "Stop & Save", stopPending)
            .build()
    }
}
