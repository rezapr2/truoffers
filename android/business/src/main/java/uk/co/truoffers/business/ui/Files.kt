package uk.co.truoffers.business.ui

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.ImageDecoder
import android.graphics.Matrix
import android.net.Uri
import android.os.Build
import android.provider.OpenableColumns
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.runtime.Composable
import androidx.exifinterface.media.ExifInterface
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.MultipartBody
import okhttp3.RequestBody.Companion.toRequestBody
import uk.co.truoffers.business.data.remote.ApiException
import java.io.ByteArrayOutputStream
import java.io.IOException

/** Photos and documents from the phone, made ready to send. */
object Files {
    private const val MB = 1024 * 1024

    /** Bigger than this is never shown, and the API takes photos up to 5 MB */
    private const val LONGEST_SIDE = 2000

    /**
     * A photo as a JPEG of a sensible size: phones take bigger ones than the API accepts, some of them HEIC. Redrawing it
     * also leaves behind where it was taken.
     */
    suspend fun photo(context: Context, uri: Uri): MultipartBody.Part = withContext(Dispatchers.IO) {
        val bitmap = try {
            decode(context, uri)
        } catch (_: IOException) {
            null
        } catch (_: RuntimeException) {
            null
        } ?: throw ApiException(ApiException.UNKNOWN, "We couldn’t open that photo. Try another one.")
        val out = ByteArrayOutputStream()
        var quality = 88
        do {
            out.reset()
            bitmap.compress(Bitmap.CompressFormat.JPEG, quality, out)
            quality -= 12
        } while (out.size() > 4 * MB && quality > 40)
        bitmap.recycle()
        part("photo.jpg", "image/jpeg", out.toByteArray())
    }

    /** A document for our team: a PDF as it is, anything else as a photo of it. */
    suspend fun document(context: Context, uri: Uri): MultipartBody.Part =
        if (context.contentResolver.getType(uri) == "application/pdf") pdf(context, uri) else photo(context, uri)

    suspend fun pdf(context: Context, uri: Uri): MultipartBody.Part = withContext(Dispatchers.IO) {
        val bytes = try {
            context.contentResolver.openInputStream(uri)?.use { it.readNBytesUpTo(10 * MB + 1) }
        } catch (_: IOException) {
            null
        } catch (_: SecurityException) {
            null
        } ?: throw ApiException(ApiException.UNKNOWN, "We couldn’t open that file. Try another one.")
        if (bytes.size > 10 * MB) throw ApiException(ApiException.UNKNOWN, "That PDF is over 10 MB. Save a smaller copy and try again.")
        part(name(context, uri) ?: "document.pdf", "application/pdf", bytes)
    }

    private fun part(name: String, type: String, bytes: ByteArray) = MultipartBody.Part.createFormData("file", name, bytes.toRequestBody(type.toMediaType()))

    /** InputStream.readNBytes needs Android 13. */
    private fun java.io.InputStream.readNBytesUpTo(limit: Int): ByteArray {
        val out = ByteArrayOutputStream()
        val buffer = ByteArray(64 * 1024)
        while (out.size() < limit) {
            val n = read(buffer, 0, minOf(buffer.size, limit - out.size()))
            if (n < 0) break
            out.write(buffer, 0, n)
        }
        return out.toByteArray()
    }

    private fun name(context: Context, uri: Uri): String? = runCatching {
        context.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { if (it.moveToFirst()) it.getString(0) else null }
    }.getOrNull()?.replace(Regex("[^A-Za-z0-9 ._-]"), "")?.take(80)?.takeIf { it.isNotBlank() }

    private fun decode(context: Context, uri: Uri): Bitmap? {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            return ImageDecoder.decodeBitmap(ImageDecoder.createSource(context.contentResolver, uri)) { decoder, info, _ ->
                decoder.allocator = ImageDecoder.ALLOCATOR_SOFTWARE
                val longest = maxOf(info.size.width, info.size.height)
                if (longest > LONGEST_SIDE) decoder.setTargetSize(maxOf(1, info.size.width * LONGEST_SIDE / longest), maxOf(1, info.size.height * LONGEST_SIDE / longest))
            }
        }
        // Android 8: in steps of two, then to size; the photo's own turn is read from its EXIF
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        context.contentResolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it, null, bounds) }
        var step = 1
        while (maxOf(bounds.outWidth, bounds.outHeight) / (step * 2) >= LONGEST_SIDE) step *= 2
        val rough = context.contentResolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it, null, BitmapFactory.Options().apply { inSampleSize = step }) } ?: return null
        val turn = context.contentResolver.openInputStream(uri)?.use { stream ->
            when (ExifInterface(stream).getAttributeInt(ExifInterface.TAG_ORIENTATION, 0)) {
                ExifInterface.ORIENTATION_ROTATE_90 -> 90f
                ExifInterface.ORIENTATION_ROTATE_180 -> 180f
                ExifInterface.ORIENTATION_ROTATE_270 -> 270f
                else -> 0f
            }
        } ?: 0f
        val scale = minOf(1f, LONGEST_SIDE.toFloat() / maxOf(rough.width, rough.height))
        val change = Matrix().apply { postScale(scale, scale); postRotate(turn) }
        return Bitmap.createBitmap(rough, 0, 0, rough.width, rough.height, change, true)
    }
}

/** Opens Android's photo picker, which needs no permission. */
@Composable
fun rememberPhotoPicker(onPicked: (Uri) -> Unit): () -> Unit {
    val launcher = rememberLauncherForActivityResult(ActivityResultContracts.PickVisualMedia()) { uri -> uri?.let(onPicked) }
    return { launcher.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly)) }
}

@Composable
fun rememberFilePicker(vararg types: String, onPicked: (Uri) -> Unit): () -> Unit {
    val launcher = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri -> uri?.let(onPicked) }
    return { launcher.launch(arrayOf(*types)) }
}
