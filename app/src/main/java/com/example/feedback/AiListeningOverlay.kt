package com.example.feedback

import android.os.SystemClock
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Stop
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.withFrameMillis
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import kotlinx.coroutines.delay
import java.util.Locale

private const val MARKER_FADE_DURATION_MS = 550f

/**
 * Non-intercepting full-screen overlay that draws disappearing touch markers
 * whenever Admin AI Listening Mode is recording.
 */
@Composable
fun AiListeningTouchOverlay(
    modifier: Modifier = Modifier
) {
    val isRecording by AiListeningController.isRecording.collectAsStateWithLifecycle()
    val markers by AiListeningController.touchMarkers.collectAsStateWithLifecycle()

    if (!isRecording && markers.isEmpty()) return

    var frameTimeMs by remember { mutableLongStateOf(SystemClock.uptimeMillis()) }

    LaunchedEffect(isRecording, markers.isNotEmpty()) {
        while (isRecording || markers.isNotEmpty()) {
            withFrameMillis {
                val now = SystemClock.uptimeMillis()
                frameTimeMs = now
                AiListeningController.pruneExpiredMarkers(now)
            }
        }
    }

    Canvas(modifier = modifier.fillMaxSize()) {
        val now = frameTimeMs
        markers.forEach { marker ->
            val age = (now - marker.createdAtMs).coerceAtLeast(0L).toFloat()
            val progress = (age / MARKER_FADE_DURATION_MS).coerceIn(0f, 1f)
            if (progress < 1f) {
                val alpha = (1f - progress) * 0.85f
                val baseRadius = if (marker.isTap) 14.dp.toPx() else 9.dp.toPx()
                val maxRadius = if (marker.isTap) 36.dp.toPx() else 20.dp.toPx()
                val ringRadius = baseRadius + (maxRadius - baseRadius) * progress
                val dotRadius = (if (marker.isTap) 8.dp.toPx() else 5.dp.toPx()) * (1f - progress * 0.5f)
                val center = Offset(marker.x, marker.y)

                drawCircle(
                    color = Color(0xFFEF4444).copy(alpha = alpha * 0.32f),
                    radius = dotRadius,
                    center = center
                )
                drawCircle(
                    color = Color(0xFFF97316).copy(alpha = alpha),
                    radius = ringRadius,
                    center = center,
                    style = Stroke(width = if (marker.isTap) 3.dp.toPx() else 2.dp.toPx())
                )
            }
        }
    }
}

/**
 * Persistent floating Stop / Upload status pill shown across all tabs during AI Listening Mode.
 */
@Composable
fun AiListeningFloatingStopButton(
    onStopClick: () -> Unit,
    modifier: Modifier = Modifier
) {
    val isRecording by AiListeningController.isRecording.collectAsStateWithLifecycle()
    val startedAtMs by AiListeningController.recordingStartedAtMs.collectAsStateWithLifecycle()
    val isUploading by AiListeningController.isUploading.collectAsStateWithLifecycle()
    val uploadProgress by AiListeningController.uploadProgress.collectAsStateWithLifecycle()

    if (!isRecording && !isUploading) return

    var elapsedSeconds by remember { mutableLongStateOf(0L) }
    LaunchedEffect(isRecording, startedAtMs) {
        if (isRecording && startedAtMs > 0L) {
            while (isRecording) {
                elapsedSeconds = ((SystemClock.uptimeMillis() - startedAtMs).coerceAtLeast(0L)) / 1000L
                delay(500L)
            }
        } else {
            elapsedSeconds = 0L
        }
    }

    val infiniteTransition = rememberInfiniteTransition(label = "ai_listening_dot")
    val dotAlpha by infiniteTransition.animateFloat(
        initialValue = 1f,
        targetValue = 0.25f,
        animationSpec = infiniteRepeatable(
            animation = tween(600, easing = FastOutSlowInEasing),
            repeatMode = RepeatMode.Reverse
        ),
        label = "dot_alpha"
    )

    if (isRecording) {
        val mins = elapsedSeconds / 60L
        val secs = elapsedSeconds % 60L
        val timeText = String.format(Locale.US, "%02d:%02d", mins, secs)

        Surface(
            color = Color(0xFFDC2626),
            contentColor = Color.White,
            shape = RoundedCornerShape(32.dp),
            border = BorderStroke(1.5.dp, Color.White.copy(alpha = 0.65f)),
            shadowElevation = 10.dp,
            modifier = modifier
                .clip(RoundedCornerShape(32.dp))
                .clickable(onClick = onStopClick)
        ) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                modifier = Modifier.padding(horizontal = 16.dp, vertical = 12.dp)
            ) {
                Box(
                    modifier = Modifier
                        .size(10.dp)
                        .clip(CircleShape)
                        .background(Color.White.copy(alpha = dotAlpha))
                )
                Spacer(modifier = Modifier.width(8.dp))
                Text(
                    text = "AI Listening $timeText",
                    fontSize = 13.sp,
                    fontWeight = FontWeight.Bold,
                    color = Color.White
                )
                Spacer(modifier = Modifier.width(10.dp))
                Icon(
                    imageVector = Icons.Default.Stop,
                    contentDescription = "Stop AI Listening Mode",
                    tint = Color.White,
                    modifier = Modifier.size(20.dp)
                )
            }
        }
    } else if (isUploading) {
        Surface(
            color = Color(0xFF09090B),
            contentColor = Color.White,
            shape = RoundedCornerShape(32.dp),
            border = BorderStroke(1.dp, Color.White.copy(alpha = 0.35f)),
            shadowElevation = 8.dp,
            modifier = modifier
        ) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                modifier = Modifier.padding(horizontal = 16.dp, vertical = 12.dp)
            ) {
                CircularProgressIndicator(
                    color = Color.White,
                    strokeWidth = 2.dp,
                    modifier = Modifier.size(16.dp)
                )
                Spacer(modifier = Modifier.width(8.dp))
                Text(
                    text = "Uploading ${(uploadProgress * 100f).toInt()}%",
                    fontSize = 12.sp,
                    fontWeight = FontWeight.SemiBold,
                    color = Color.White
                )
            }
        }
    }
}
