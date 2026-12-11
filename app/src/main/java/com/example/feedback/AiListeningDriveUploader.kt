package com.example.feedback

import android.content.Context
import android.util.Log
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody
import okhttp3.RequestBody.Companion.toRequestBody
import okio.BufferedSink
import org.json.JSONObject
import java.io.File
import java.io.RandomAccessFile
import java.util.concurrent.TimeUnit
import kotlin.math.min

/**
 * Pure helper to split a file size into inclusive byte ranges for Drive resumable upload chunks.
 */
fun computeChunkRanges(
    totalBytes: Long,
    chunkSizeBytes: Long = 2L * 1024L * 1024L
): List<LongRange> {
    if (totalBytes <= 0L || chunkSizeBytes <= 0L) return emptyList()
    val ranges = mutableListOf<LongRange>()
    var start = 0L
    while (start < totalBytes) {
        val end = min(start + chunkSizeBytes - 1L, totalBytes - 1L)
        ranges.add(start..end)
        start = end + 1L
    }
    return ranges
}

/**
 * Streams recorded AI Listening MP4 files to Google Drive in 2 MB resumable chunks
 * via the Google Apps Script upload bridge. Keeps files on disk if offline or misconfigured.
 */
object AiListeningDriveUploader {
    private const val TAG = "AiListeningUploader"
    const val DEFAULT_UPLOAD_WEBHOOK_URL =
        "https://script.google.com/macros/s/AKfycbxXjg6POvBPOO4wyN3t-o_V79B4tvWhgKlZTUQjI81oHakLjFEc-IFck6h5GCRs_ZPiEg/exec"
    const val PENDING_DIR_NAME = "ai_listening_pending"
    private const val CHUNK_SIZE_BYTES = 2L * 1024L * 1024L
    private const val MAX_CHUNK_RETRIES = 2

    private val client: OkHttpClient by lazy {
        OkHttpClient.Builder()
            .connectTimeout(60, TimeUnit.SECONDS)
            .readTimeout(60, TimeUnit.SECONDS)
            .writeTimeout(60, TimeUnit.SECONDS)
            .followRedirects(true)
            .followSslRedirects(true)
            .build()
    }

    fun getPendingDirectory(context: Context): File {
        val dir = File(context.filesDir, PENDING_DIR_NAME)
        if (!dir.exists()) {
            dir.mkdirs()
        }
        return dir
    }

    suspend fun uploadPendingRecordings(
        context: Context,
        uploadWebhookUrl: String,
        deviceName: String
    ): Result<Int> = withContext(Dispatchers.IO) {
        val pendingDir = getPendingDirectory(context)
        val pendingFiles = pendingDir.listFiles { file ->
            file.isFile && file.extension.equals("mp4", ignoreCase = true) && file.length() > 0L
        }?.sortedBy { it.lastModified() } ?: emptyList()

        AiListeningController.setPendingUploadCount(pendingFiles.size)
        if (pendingFiles.isEmpty()) {
            AiListeningController.setUploading(false, 0f)
            return@withContext Result.success(0)
        }

        val cleanUrl = uploadWebhookUrl.trim()
        if (cleanUrl.isBlank()) {
            AiListeningController.setUploading(false, 0f)
            AiListeningController.postStatus(
                "Recording saved locally. Set AI Listening Drive Upload URL in Settings to upload."
            )
            return@withContext Result.failure(IllegalStateException("Missing AI Listening Drive Upload URL"))
        }

        var uploadedCount = 0
        var lastError: Exception? = null

        AiListeningController.setUploading(true, 0f)
        try {
            pendingFiles.forEachIndexed { index, file ->
                try {
                    uploadSingleFile(file, cleanUrl, deviceName) { fileFraction ->
                        val overallProgress = (index + fileFraction) / pendingFiles.size.toFloat()
                        AiListeningController.setUploading(true, overallProgress)
                    }
                    if (!file.delete()) {
                        Log.w(TAG, "Uploaded ${file.name} but failed to delete local copy")
                    }
                    uploadedCount++
                    val remaining = (pendingFiles.size - uploadedCount).coerceAtLeast(0)
                    AiListeningController.setPendingUploadCount(remaining)
                } catch (e: Exception) {
                    Log.e(TAG, "Failed uploading ${file.name}: ${e.message}", e)
                    lastError = e
                }
            }
        } finally {
            AiListeningController.setUploading(false, 0f)
        }

        if (uploadedCount > 0 && lastError == null) {
            AiListeningController.postStatus("AI Listening recording uploaded to Google Drive")
            Result.success(uploadedCount)
        } else if (lastError != null) {
            val message = lastError?.message ?: "Unknown upload error"
            AiListeningController.postStatus(
                "Saved locally (${pendingFiles.size - uploadedCount} pending). Drive upload failed: $message"
            )
            Result.failure(lastError!!)
        } else {
            Result.success(uploadedCount)
        }
    }

    private fun uploadSingleFile(
        file: File,
        uploadWebhookUrl: String,
        deviceName: String,
        onProgress: (Float) -> Unit
    ) {
        val uploadSessionUrl = createDriveUploadSession(
            uploadWebhookUrl = uploadWebhookUrl,
            fileName = file.name,
            deviceName = deviceName
        )

        val totalSize = file.length()
        val ranges = computeChunkRanges(totalSize, CHUNK_SIZE_BYTES)
        if (ranges.isEmpty()) {
            throw IllegalStateException("Recording file is empty: ${file.name}")
        }

        val mediaType = "video/mp4".toMediaType()
        RandomAccessFile(file, "r").use { raf ->
            ranges.forEach { range ->
                val start = range.first
                val end = range.last
                val chunkLength = (end - start + 1L).toInt()
                val buffer = ByteArray(chunkLength)
                raf.seek(start)
                raf.readFully(buffer)

                uploadChunkWithRetries(
                    uploadUrl = uploadSessionUrl,
                    chunk = buffer,
                    start = start,
                    end = end,
                    totalSize = totalSize,
                    mediaType = mediaType
                )
                onProgress((end + 1L).toFloat() / totalSize.toFloat())
            }
        }
    }

    private fun createDriveUploadSession(
        uploadWebhookUrl: String,
        fileName: String,
        deviceName: String
    ): String {
        val payload = JSONObject().apply {
            put("action", "createDriveUploadSession")
            put("fileName", fileName)
            put("mimeType", "video/mp4")
            put("deviceName", deviceName)
        }.toString()

        val request = Request.Builder()
            .url(uploadWebhookUrl)
            .post(payload.toRequestBody("application/json; charset=utf-8".toMediaType()))
            .build()

        client.newCall(request).execute().use { response ->
            val bodyStr = response.body?.string().orEmpty()
            if (!response.isSuccessful) {
                throw IllegalStateException("Webhook HTTP ${response.code}: $bodyStr")
            }
            val json = JSONObject(bodyStr)
            if (json.optString("result") != "success") {
                val err = json.optString("message", "Unable to start Drive upload session")
                throw IllegalStateException(err)
            }
            val uploadUrl = json.optString("uploadUrl")
            if (uploadUrl.isBlank()) {
                throw IllegalStateException("Drive uploadUrl missing in webhook response")
            }
            return uploadUrl
        }
    }

    private fun uploadChunkWithRetries(
        uploadUrl: String,
        chunk: ByteArray,
        start: Long,
        end: Long,
        totalSize: Long,
        mediaType: okhttp3.MediaType
    ) {
        var attempt = 0
        var lastException: Exception? = null
        val isFinalChunk = end == totalSize - 1L

        while (attempt <= MAX_CHUNK_RETRIES) {
            try {
                val body = object : RequestBody() {
                    override fun contentType() = mediaType
                    override fun contentLength() = chunk.size.toLong()
                    override fun writeTo(sink: BufferedSink) {
                        sink.write(chunk)
                    }
                }

                val request = Request.Builder()
                    .url(uploadUrl)
                    .put(body)
                    .header("Content-Range", "bytes $start-$end/$totalSize")
                    .build()

                client.newCall(request).execute().use { response ->
                    val code = response.code
                    if (isFinalChunk && (code == 200 || code == 201)) {
                        return
                    }
                    if (!isFinalChunk && (code == 308 || code == 200 || code == 201)) {
                        return
                    }
                    val errBody = response.body?.string().orEmpty()
                    throw IllegalStateException("Chunk $start-$end failed (HTTP $code): $errBody")
                }
            } catch (e: Exception) {
                lastException = e
                attempt++
                if (attempt <= MAX_CHUNK_RETRIES) {
                    Thread.sleep(750L * attempt)
                }
            }
        }
        throw lastException ?: IllegalStateException("Chunk upload failed")
    }
}
