package com.example.feedback

import android.content.Context
import android.os.SystemClock
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import java.io.File
import java.util.concurrent.atomic.AtomicLong

data class TouchMarker(
    val id: Long,
    val x: Float,
    val y: Float,
    val createdAtMs: Long,
    val isTap: Boolean
)

data class TapResult(
    val count: Int,
    val triggered: Boolean,
    val remaining: Int
)

/**
 * Pure, unit-testable rapid-tap counter for unlocking Admin AI Listening Mode.
 */
class RapidTapCounter(
    val requiredTaps: Int = 7,
    val maxIntervalMs: Long = 650L
) {
    private var count: Int = 0
    private var lastTapMs: Long = 0L

    val currentCount: Int
        get() = count

    fun onTap(nowMs: Long): TapResult {
        count = if (lastTapMs > 0L && (nowMs - lastTapMs) <= maxIntervalMs) {
            count + 1
        } else {
            1
        }
        lastTapMs = nowMs

        return if (count >= requiredTaps) {
            reset()
            TapResult(count = requiredTaps, triggered = true, remaining = 0)
        } else {
            TapResult(count = count, triggered = false, remaining = requiredTaps - count)
        }
    }

    fun reset() {
        count = 0
        lastTapMs = 0L
    }
}

/**
 * Shared state holder for AI Listening Mode (recording state, disappearing touch markers,
 * upload progress, and pending local file count).
 */
object AiListeningController {
    const val MARKER_LIFETIME_MS = 650L
    private const val MOVE_THROTTLE_MS = 100L

    private val nextMarkerId = AtomicLong(1L)
    private var lastMoveRecordedAtMs = 0L

    private val _isRecording = MutableStateFlow(false)
    val isRecording: StateFlow<Boolean> = _isRecording.asStateFlow()

    private val _recordingStartedAtMs = MutableStateFlow(0L)
    val recordingStartedAtMs: StateFlow<Long> = _recordingStartedAtMs.asStateFlow()

    private val _isUploading = MutableStateFlow(false)
    val isUploading: StateFlow<Boolean> = _isUploading.asStateFlow()

    private val _uploadProgress = MutableStateFlow(0f)
    val uploadProgress: StateFlow<Float> = _uploadProgress.asStateFlow()

    private val _pendingUploadCount = MutableStateFlow(0)
    val pendingUploadCount: StateFlow<Int> = _pendingUploadCount.asStateFlow()

    private val _statusMessage = MutableStateFlow<String?>(null)
    val statusMessage: StateFlow<String?> = _statusMessage.asStateFlow()

    private val _touchMarkers = MutableStateFlow<List<TouchMarker>>(emptyList())
    val touchMarkers: StateFlow<List<TouchMarker>> = _touchMarkers.asStateFlow()

    fun setRecording(active: Boolean, startedAtMs: Long = if (active) SystemClock.uptimeMillis() else 0L) {
        _isRecording.value = active
        _recordingStartedAtMs.value = if (active) startedAtMs else 0L
        if (!active) {
            _touchMarkers.value = emptyList()
            lastMoveRecordedAtMs = 0L
        }
    }

    fun setUploading(active: Boolean, progress: Float = 0f) {
        _isUploading.value = active
        _uploadProgress.value = progress.coerceIn(0f, 1f)
    }

    fun setPendingUploadCount(count: Int) {
        _pendingUploadCount.value = count.coerceAtLeast(0)
    }

    fun postStatus(message: String?) {
        _statusMessage.value = message
    }

    fun clearStatus() {
        _statusMessage.value = null
    }

    fun recordTouch(
        x: Float,
        y: Float,
        isTap: Boolean,
        nowMs: Long = SystemClock.uptimeMillis()
    ) {
        if (!isTap) {
            if (nowMs - lastMoveRecordedAtMs < MOVE_THROTTLE_MS) return
            lastMoveRecordedAtMs = nowMs
        }
        val marker = TouchMarker(
            id = nextMarkerId.getAndIncrement(),
            x = x,
            y = y,
            createdAtMs = nowMs,
            isTap = isTap
        )
        _touchMarkers.update { existing ->
            existing.filter { (nowMs - it.createdAtMs) <= MARKER_LIFETIME_MS } + marker
        }
    }

    fun pruneExpiredMarkers(nowMs: Long = SystemClock.uptimeMillis()) {
        _touchMarkers.update { existing ->
            val filtered = existing.filter { (nowMs - it.createdAtMs) <= MARKER_LIFETIME_MS }
            if (filtered.size == existing.size) existing else filtered
        }
    }

    fun refreshPendingCount(context: Context) {
        val dir = File(context.filesDir, AiListeningDriveUploader.PENDING_DIR_NAME)
        val count = dir.listFiles { file ->
            file.isFile && file.extension.equals("mp4", ignoreCase = true) && file.length() > 0L
        }?.size ?: 0
        _pendingUploadCount.value = count
    }
}
