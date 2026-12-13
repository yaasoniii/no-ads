package expo.modules.noadsengine

import android.content.ActivityNotFoundException
import android.content.ClipData
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.media.MediaMetadataRetriever
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.provider.DocumentsContract
import android.provider.MediaStore
import android.webkit.MimeTypeMap
import android.util.Log
import androidx.core.content.FileProvider
import com.yausername.ffmpeg.FFmpeg
import com.yausername.youtubedl_android.YoutubeDL
import com.yausername.youtubedl_android.YoutubeDLRequest
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record
import org.json.JSONObject
import java.io.File
import java.io.FileNotFoundException
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors
import java.util.concurrent.locks.ReentrantReadWriteLock
import kotlin.concurrent.read
import kotlin.concurrent.write

class DownloadOptions : Record {
  /** "video" or "audio". */
  @Field val mode: String = "video"

  /** Cap the video height (e.g. 720). Null or 0 means the best available. */
  @Field val maxHeight: Int? = null

  /** Netscape cookies.txt for posts that need a login. */
  @Field val cookiesPath: String? = null
}

/**
 * Runs yt-dlp (with its own Python and ffmpeg) on the phone, through youtubedl-android.
 *
 * Everything heavy runs on a background pool; progress goes to JS as `onProgress` events
 * tagged with the download id.
 */
class NoAdsEngineModule : Module() {
  private val pool = Executors.newCachedThreadPool()
  private val initLock = Any()

  @Volatile private var ready = false
  @Volatile private var bundledVersion: String? = null

  /**
   * Downloads hold the read side; an update holds the write side only for the moment it swaps
   * in the new yt-dlp file, so it never replaces yt-dlp under a running download, and a
   * download never waits on a slow update download. Fair, so the swap isn't starved.
   */
  private val ytdlpLock = ReentrantReadWriteLock(true)

  /** Ids cancelled before (or while) their process started. */
  private val cancelled: MutableSet<String> = ConcurrentHashMap.newKeySet()

  private val context: Context
    get() = appContext.reactContext?.applicationContext ?: throw Exceptions.ReactContextLost()

  private val workRoot: File
    get() = File(context.cacheDir, "noads")

  override fun definition() = ModuleDefinition {
    Name("NoAdsEngine")
    Events("onProgress")

    AsyncFunction("initialize") { promise: Promise ->
      background(promise) {
        ensureReady()
        ytdlpLock.read { versionBundle() }
      }
    }

    AsyncFunction("download") { id: String, url: String, options: DownloadOptions, promise: Promise ->
      background(promise) { ytdlpLock.read { download(id, url, options) } }
    }

    Function("cancel") { id: String ->
      cancelled.add(id)
      YoutubeDL.destroyProcessById(id)
    }

    AsyncFunction("update") { channel: String, promise: Promise ->
      background(promise) {
        ensureReady()
        val updated = updateYtdlp(if (channel == "stable") STABLE_REPO else NIGHTLY_REPO)
        Bundle().apply {
          putString("status", if (updated) "updated" else "up-to-date")
          putAll(versionBundle())
        }
      }
    }

    AsyncFunction("cleanup") { id: String, promise: Promise ->
      background(promise) {
        File(workRoot, safeId(id)).deleteRecursively()
        null
      }
    }

    AsyncFunction("saveToDownloads") { path: String, name: String, promise: Promise ->
      background(promise) { saveToDownloads(path, name) }
    }

    AsyncFunction("openFile") { uri: String, promise: Promise ->
      background(promise) {
        openFile(uri)
        null
      }
    }

    AsyncFunction("listStatuses") { treeUri: String, documentId: String, promise: Promise ->
      background(promise) { listStatuses(treeUri, documentId) }
    }

    AsyncFunction("statusThumbnail") { uri: String, key: String, promise: Promise ->
      background(promise) { statusThumbnail(uri, key) }
    }

    AsyncFunction("copyStatus") { uri: String, name: String, promise: Promise ->
      background(promise) { copyStatus(uri, name) }
    }

    AsyncFunction("shareStatuses") { uris: List<String>, names: List<String>, mimes: List<String>, promise: Promise ->
      background(promise) { shareStatuses(uris, names, mimes) }
    }

    OnDestroy {
      pool.shutdownNow()
    }
  }

  // ---------------------------------------------------------------------------------------

  private fun ensureReady() {
    if (ready) return
    synchronized(initLock) {
      if (ready) return
      try {
        YoutubeDL.init(context)
        FFmpeg.init(context)
      } catch (e: Throwable) {
        Log.e(TAG, "Engine init failed", e)
        val root = generateSequence(e) { it.cause }.last()
        throw EngineException("ERR_INIT", "Couldn't start the downloader: ${root.message ?: root}", e)
      }
      ready = true
    }
  }

  private fun versionBundle(): Bundle {
    val updated = YoutubeDL.version(context)
    val version = updated ?: bundledVersion ?: readBundledVersion().also { bundledVersion = it }
    return Bundle().apply { putString("version", version) }
  }

  private fun readBundledVersion(): String? = try {
    val request = YoutubeDLRequest(emptyList<String>()).addOption("--version")
    YoutubeDL.execute(request, null, null).out.trim().lineSequence().firstOrNull()
  } catch (e: Exception) {
    null
  }

  /**
   * Copy a finished file into Download/No Ads through MediaStore, so it shows in Files
   * (Downloads, and Audio for an mp3) and in music apps. Needs no permission on Android 10+;
   * older versions get ERR_UNSUPPORTED and the app falls back to the share sheet.
   * Returns the new content:// URI. MediaStore adds " (1)" etc. if the name is taken.
   */
  private fun saveToDownloads(path: String, name: String): String {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
      throw EngineException("ERR_UNSUPPORTED", "Saving to Downloads needs Android 10 or newer.")
    }
    val source = File(if (path.startsWith("file://")) Uri.parse(path).path ?: path else path)
    if (!source.isFile) throw EngineException("ERR_SAVE", "The downloaded file is missing.")

    val ext = source.extension.lowercase()
    val mime = MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext) ?: "application/octet-stream"
    val base = name.replace(Regex("""[\\/:*?"<>|\p{Cntrl}]"""), "_").trim().trim('.').take(100)
      // Don't leave half an emoji (a lone surrogate) where the cut fell.
      .let { if (it.isNotEmpty() && it.last().isHighSurrogate()) it.dropLast(1) else it }
      .trim()
      .ifBlank { source.nameWithoutExtension }

    val resolver = context.contentResolver
    val values = ContentValues().apply {
      put(MediaStore.MediaColumns.DISPLAY_NAME, "$base.$ext")
      put(MediaStore.MediaColumns.MIME_TYPE, mime)
      put(MediaStore.MediaColumns.RELATIVE_PATH, "${Environment.DIRECTORY_DOWNLOADS}/No Ads")
      put(MediaStore.MediaColumns.IS_PENDING, 1)
    }
    val uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values)
      ?: throw EngineException("ERR_SAVE", "Couldn't create the file in Downloads.")
    try {
      resolver.openOutputStream(uri)?.use { out -> source.inputStream().use { it.copyTo(out) } }
        ?: throw EngineException("ERR_SAVE", "Couldn't write the file to Downloads.")
      resolver.update(uri, ContentValues().apply { put(MediaStore.MediaColumns.IS_PENDING, 0) }, null, null)
    } catch (e: Exception) {
      resolver.delete(uri, null, null)
      throw e
    }
    return uri.toString()
  }

  /**
   * Open a saved file (a content:// URI from MediaStore) in whatever app handles its type:
   * the gallery or a video player for videos, a music player for audio.
   * ERR_NOT_FOUND if it was deleted or moved, ERR_NO_APP if nothing can play it.
   */
  private fun openFile(uriString: String) {
    val uri = Uri.parse(uriString)
    val resolver = context.contentResolver
    var readable = true
    try {
      resolver.openFileDescriptor(uri, "r")?.close() ?: throw EngineException("ERR_NOT_FOUND", MISSING)
    } catch (e: FileNotFoundException) {
      throw EngineException("ERR_NOT_FOUND", MISSING, e)
    } catch (e: IllegalArgumentException) {
      throw EngineException("ERR_NOT_FOUND", MISSING, e)
    } catch (e: SecurityException) {
      // No longer ours to read (e.g. after a reinstall). The viewer app has its own access.
      readable = false
    }

    val ext = MimeTypeMap.getFileExtensionFromUrl(uriString)
    val type = resolver.getType(uri)
      ?: ext?.let { MimeTypeMap.getSingleton().getMimeTypeFromExtension(it.lowercase()) }
      ?: "*/*"
    val activity = appContext.currentActivity
    val intent = Intent(Intent.ACTION_VIEW).apply {
      setDataAndType(uri, type)
      if (readable) addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
      if (activity == null) addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    }
    try {
      (activity ?: context).startActivity(intent)
    } catch (e: ActivityNotFoundException) {
      throw EngineException("ERR_NO_APP", "No app on this phone can open this file.", e)
    }
  }

  /**
   * Fetch the newest yt-dlp from a GitHub repo's latest release, if it differs from the one in
   * use. Returns true if it installed one.
   *
   * Does what YoutubeDL.updateYoutubeDL does, with two differences: every network step has a
   * time limit (the library's release-info request has none), and the download happens before
   * taking the lock, so a slow connection never holds up downloads. The install layout and the
   * version keys match the library's, so YoutubeDL.version() and init() keep working.
   */
  private fun updateYtdlp(repo: String): Boolean {
    val release = JSONObject(httpText("https://api.github.com/repos/$repo/releases/latest"))
    val tag = release.getString("tag_name")
    val prefs = context.getSharedPreferences(LIB_PREFS, Context.MODE_PRIVATE)
    if (tag == prefs.getString(PREF_VERSION, null)) return false

    val assets = release.getJSONArray("assets")
    val url = (0 until assets.length()).map { assets.getJSONObject(it) }
      .firstOrNull { it.optString("name") == "yt-dlp" }?.optString("browser_download_url")
      ?.takeIf { it.isNotBlank() }
      ?: throw EngineException("ERR_UPDATE", "The latest yt-dlp release has no download.")

    val tmp = File.createTempFile("yt-dlp", ".new", context.cacheDir)
    try {
      httpDownload(url, tmp)
      // The zipapp is ~3 MB; anything tiny is an error page, not yt-dlp.
      if (tmp.length() < 1_000_000) throw EngineException("ERR_UPDATE", "The yt-dlp download was incomplete.")

      val dir = File(File(context.noBackupFilesDir, "youtubedl-android"), "yt-dlp")
      ytdlpLock.write {
        try {
          dir.deleteRecursively()
          dir.mkdirs()
          tmp.copyTo(File(dir, "yt-dlp"), overwrite = true)
          prefs.edit()
            .putString(PREF_VERSION, tag)
            .putString(PREF_VERSION_NAME, release.optString("name", tag))
            .commit()
        } catch (e: Exception) {
          // Half-swapped: go back to the yt-dlp bundled in the APK rather than a broken one.
          dir.deleteRecursively()
          prefs.edit().remove(PREF_VERSION).remove(PREF_VERSION_NAME).commit()
          YoutubeDL.init_ytdlp(context, dir)
          throw e
        }
      }
      Log.i(TAG, "yt-dlp updated to $tag")
      return true
    } finally {
      tmp.delete()
    }
  }

  private fun openHttp(url: String): HttpURLConnection =
    (URL(url).openConnection() as HttpURLConnection).apply {
      connectTimeout = 15_000
      readTimeout = 20_000
      instanceFollowRedirects = true
      setRequestProperty("User-Agent", "NoAds-Android")
      setRequestProperty("Accept", "application/vnd.github+json")
    }

  private fun httpText(url: String): String {
    val conn = openHttp(url)
    try {
      if (conn.responseCode != 200) throw EngineException("ERR_UPDATE", "GitHub answered ${conn.responseCode}.")
      return conn.inputStream.bufferedReader().use { it.readText() }
    } finally {
      conn.disconnect()
    }
  }

  /** Download to a file, giving up if the whole thing takes longer than a few minutes. */
  private fun httpDownload(url: String, target: File) {
    val conn = openHttp(url)
    val deadline = System.currentTimeMillis() + 3 * 60_000
    try {
      if (conn.responseCode != 200) throw EngineException("ERR_UPDATE", "Download answered ${conn.responseCode}.")
      conn.inputStream.use { input ->
        target.outputStream().use { out ->
          val buffer = ByteArray(64 * 1024)
          while (true) {
            val n = input.read(buffer)
            if (n < 0) break
            out.write(buffer, 0, n)
            if (System.currentTimeMillis() > deadline) throw EngineException("ERR_UPDATE", "The yt-dlp download was too slow.")
          }
        }
      }
    } finally {
      conn.disconnect()
    }
  }

  // --- WhatsApp statuses ------------------------------------------------------------------

  /**
   * The photos and videos in a statuses folder the user granted through the system folder
   * picker. `treeUri` is the granted folder (the statuses folder or one above it, such as
   * WhatsApp's Media folder); `documentId` names the statuses folder inside it.
   *
   * Newest first. ERR_NO_ACCESS if the grant is gone; an empty list if the folder doesn't exist
   * yet (WhatsApp creates it the first time you view a status).
   */
  private fun listStatuses(treeUri: String, documentId: String): List<Bundle> {
    val tree = Uri.parse(treeUri)
    val children = DocumentsContract.buildChildDocumentsUriUsingTree(tree, documentId)
    val columns = arrayOf(
      DocumentsContract.Document.COLUMN_DOCUMENT_ID,
      DocumentsContract.Document.COLUMN_DISPLAY_NAME,
      DocumentsContract.Document.COLUMN_MIME_TYPE,
      DocumentsContract.Document.COLUMN_SIZE,
      DocumentsContract.Document.COLUMN_LAST_MODIFIED,
    )
    val items = ArrayList<Bundle>()
    try {
      context.contentResolver.query(children, columns, null, null, null)?.use { c ->
        while (c.moveToNext()) {
          val name = c.getString(1) ?: continue
          val mime = c.getString(2) ?: ""
          val kind = when {
            mime.startsWith("image/") -> "image"
            mime.startsWith("video/") -> "video"
            else -> continue // .nomedia and the like
          }
          items.add(Bundle().apply {
            putString("uri", DocumentsContract.buildDocumentUriUsingTree(tree, c.getString(0)).toString())
            putString("name", name)
            putString("kind", kind)
            putString("mime", mime)
            putDouble("size", c.getLong(3).toDouble())
            putDouble("modified", c.getLong(4).toDouble())
          })
        }
      }
    } catch (e: SecurityException) {
      throw EngineException("ERR_NO_ACCESS", NO_STATUS_ACCESS, e)
    } catch (e: FileNotFoundException) {
      return emptyList()
    } catch (e: IllegalArgumentException) {
      // The folder isn't there (yet), or isn't inside the granted one.
      return emptyList()
    }
    return items.sortedByDescending { it.getDouble("modified") }
  }

  /**
   * A small JPEG of a status video's first frame, cached by `key`. Returns its file path.
   * Photos don't need this: they display straight from their content:// URI.
   */
  private fun statusThumbnail(uri: String, key: String): String {
    val dir = File(context.cacheDir, "status-thumbs").apply { mkdirs() }
    val out = File(dir, "${safeId(key)}.jpg")
    if (out.isFile && out.length() > 0) return out.absolutePath
    val retriever = MediaMetadataRetriever()
    try {
      retriever.setDataSource(context, Uri.parse(uri))
      val frame = retriever.getFrameAtTime(0, MediaMetadataRetriever.OPTION_CLOSEST_SYNC)
        ?: throw EngineException("ERR_THUMBNAIL", "No frame in this video.")
      // About 360px on the long side: plenty for a grid tile.
      val scale = 360f / maxOf(frame.width, frame.height)
      val small = if (scale < 1f) {
        Bitmap.createScaledBitmap(
          frame,
          (frame.width * scale).toInt().coerceAtLeast(1),
          (frame.height * scale).toInt().coerceAtLeast(1),
          true,
        )
      } else {
        frame
      }
      out.outputStream().use { small.compress(Bitmap.CompressFormat.JPEG, 80, it) }
      if (small !== frame) small.recycle()
      frame.recycle()
      return out.absolutePath
    } catch (e: EngineException) {
      throw e
    } catch (e: Exception) {
      out.delete()
      throw EngineException("ERR_THUMBNAIL", "Couldn't read this video.", e)
    } finally {
      retriever.release()
    }
  }

  /**
   * Open the share sheet with these statuses (one or several). They're copied into the cache
   * first and shared through expo-sharing's FileProvider, which covers the cache folder, so
   * the receiving app gets ordinary readable files.
   *
   * Each share gets its own folder, so a second share (a double tap) never deletes files the
   * first is still handing over; folders from earlier shares are pruned after an hour. Statuses
   * that have vanished meanwhile are skipped rather than failing the batch. Returns how many
   * were shared and skipped; fails only if none could be read.
   */
  private fun shareStatuses(uris: List<String>, names: List<String>, mimes: List<String>): Bundle {
    val root = File(context.cacheDir, "status-share")
    val cutoff = System.currentTimeMillis() - 60 * 60_000
    root.listFiles()?.filter { it.lastModified() < cutoff }?.forEach { it.deleteRecursively() }
    val dir = File(root, "${System.currentTimeMillis()}-${(1000..9999).random()}")

    val files = ArrayList<File>()
    val types = ArrayList<String>()
    val used = HashSet<String>()
    var lastError: EngineException? = null
    for (i in uris.indices) {
      // Two statuses can share a name (WhatsApp and Business); never let one overwrite the other.
      val wanted = names.getOrElse(i) { "status-$i" }
      val name = if (used.add(wanted.lowercase())) wanted else "${i + 1}-$wanted".also { used.add(it.lowercase()) }
      try {
        files.add(File(copyStatus(uris[i], name, dir)))
        types.add(mimes.getOrElse(i) { "application/octet-stream" })
      } catch (e: EngineException) {
        lastError = e
      }
    }
    if (files.isEmpty()) throw lastError ?: EngineException("ERR_NOT_FOUND", MISSING_STATUS)

    val authority = "${context.packageName}.SharingFileProvider"
    val shared = ArrayList(files.map { FileProvider.getUriForFile(context, authority, it) })
    // One type for all: the exact one if they agree, else "image/*" / "video/*", else anything.
    val type = types.distinct().singleOrNull()
      ?: types.map { it.substringBefore('/') }.distinct().singleOrNull()?.let { "$it/*" }
      ?: "*/*"

    val send = if (shared.size == 1) {
      Intent(Intent.ACTION_SEND).putExtra(Intent.EXTRA_STREAM, shared[0])
    } else {
      Intent(Intent.ACTION_SEND_MULTIPLE).putParcelableArrayListExtra(Intent.EXTRA_STREAM, shared)
    }
    send.type = type
    // ClipData carries the read grant to whichever app is picked.
    send.clipData = ClipData.newUri(context.contentResolver, "Statuses", shared[0]).apply {
      shared.drop(1).forEach { addItem(ClipData.Item(it)) }
    }
    send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)

    val chooser = Intent.createChooser(send, null)
    val activity = appContext.currentActivity
    if (activity != null) activity.startActivity(chooser)
    else context.startActivity(chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    return Bundle().apply {
      putInt("shared", files.size)
      putInt("skipped", uris.size - files.size)
    }
  }

  /** Copy a status into the app's cache (to save or share it). Returns the path. */
  private fun copyStatus(uri: String, name: String, dir: File = File(context.cacheDir, "status-save")): String {
    dir.mkdirs()
    val out = File(dir, name.replace(Regex("""[\\/:*?"<>|\p{Cntrl}]"""), "_").take(120))
    try {
      context.contentResolver.openInputStream(Uri.parse(uri))?.use { input ->
        out.outputStream().use { input.copyTo(it) }
      } ?: throw EngineException("ERR_NOT_FOUND", MISSING_STATUS)
    } catch (e: FileNotFoundException) {
      out.delete()
      throw EngineException("ERR_NOT_FOUND", MISSING_STATUS, e)
    } catch (e: SecurityException) {
      out.delete()
      throw EngineException("ERR_NO_ACCESS", NO_STATUS_ACCESS, e)
    }
    return out.absolutePath
  }

  private fun safeId(id: String) = id.replace(Regex("[^A-Za-z0-9_-]"), "_").take(64)

  private fun download(id: String, url: String, options: DownloadOptions): Bundle {
    ensureReady()
    if (cancelled.remove(id)) throw EngineException("ERR_CANCELLED", "Cancelled")

    val dir = File(workRoot, safeId(id))
    dir.deleteRecursively()
    dir.mkdirs()

    val audio = options.mode == "audio"
    val request = YoutubeDLRequest(url).apply {
      addOption("-o", File(dir, "%(id).60B.%(ext)s").absolutePath)
      addOption("--restrict-filenames")
      addOption("--no-playlist")
      // One item only: a profile or carousel link gives its first video, never hundreds.
      addOption("--playlist-items", "1")
      addOption("--no-mtime")
      addOption("--no-part")
      addOption("--socket-timeout", 20)
      addOption("--retries", 3)
      addOption("--fragment-retries", 3)
      addOption("--concurrent-fragments", 4)
      addOption("--newline")
      addOption("--progress")
      addOption("--print", "before_dl:$META %(.{id,title,uploader,channel,thumbnail,duration,extractor_key,format_id,ext})j")
      addOption("--print", "after_move:$FILE %(filepath)s")
      addOption(
        "--progress-template",
        "download:$PROGRESS %(info.format_id)s %(progress.downloaded_bytes)s %(progress.total_bytes,progress.total_bytes_estimate)s",
      )
      options.cookiesPath?.takeIf { File(it).isFile }?.let { addOption("--cookies", it) }
      if (audio) {
        addOption("-f", AUDIO_FORMAT)
        addOption("-S", AUDIO_SORT)
        addOption("-x")
        addOption("--audio-format", "mp3")
        addOption("--audio-quality", "320K")
      } else {
        addOption("-f", VIDEO_FORMAT)
        addOption("-S", videoSort(options.maxHeight?.takeIf { it > 0 }))
        addOption("--merge-output-format", "mp4")
      }
    }

    val tracker = ProgressTracker(id)
    val errors = ArrayList<String>()
    var meta: JSONObject? = null
    var output: String? = null

    try {
      // stderr is merged into stdout: yt-dlp goes quiet when --print is used and sends its
      // screen output (progress included) to stderr, and we want every line.
      YoutubeDL.execute(request, id, true) { _, _, line ->
        when {
          line.startsWith(META) -> {
            meta = runCatching { JSONObject(line.removePrefix(META).trim()) }.getOrNull()
            meta?.let { emitMeta(id, it) }
            tracker.expectStreams(meta?.optString("format_id"))
          }
          line.startsWith(FILE) -> output = line.removePrefix(FILE).trim()
          line.startsWith(PROGRESS) -> tracker.onLine(line.removePrefix(PROGRESS).trim())
          line.startsWith("[Merger]") || line.startsWith("[ExtractAudio]") || line.startsWith("[FixupM3u8]") ->
            emit(id, "processing")
          line.startsWith("ERROR:") || line.contains("] ERROR:") -> errors.add(line)
        }
      }
    } catch (e: YoutubeDL.CanceledException) {
      dir.deleteRecursively()
      throw EngineException("ERR_CANCELLED", "Cancelled")
    } catch (e: Exception) {
      dir.deleteRecursively()
      if (cancelled.remove(id)) throw EngineException("ERR_CANCELLED", "Cancelled")
      val message = errors.lastOrNull() ?: e.message?.lineSequence()?.lastOrNull { it.isNotBlank() } ?: "The download failed."
      throw EngineException("ERR_DOWNLOAD", message, e)
    } finally {
      cancelled.remove(id)
    }

    val file = output?.let(::File)?.takeIf { it.isFile }
      ?: dir.listFiles()?.filter { it.isFile && it.extension.lowercase() in MEDIA_EXTENSIONS }?.maxByOrNull { it.length() }
      ?: throw EngineException(
        "ERR_DOWNLOAD",
        errors.lastOrNull() ?: "No downloadable video found at that link.",
      )

    return Bundle().apply {
      putString("path", file.absolutePath)
      putDouble("size", file.length().toDouble())
      meta?.let { m ->
        m.optStringOrNull("title")?.let { putString("title", it) }
        (m.optStringOrNull("uploader") ?: m.optStringOrNull("channel"))?.let { putString("uploader", it) }
        m.optStringOrNull("thumbnail")?.let { putString("thumbnail", it) }
        m.optStringOrNull("extractor_key")?.let { putString("extractor", it) }
        if (m.has("duration") && !m.isNull("duration")) putDouble("duration", m.optDouble("duration"))
      }
    }
  }

  private fun emitMeta(id: String, m: JSONObject) {
    sendEvent(
      "onProgress",
      Bundle().apply {
        putString("id", id)
        putString("type", "meta")
        m.optStringOrNull("title")?.let { putString("title", it) }
        (m.optStringOrNull("uploader") ?: m.optStringOrNull("channel"))?.let { putString("uploader", it) }
        m.optStringOrNull("thumbnail")?.let { putString("thumbnail", it) }
      },
    )
  }

  private fun emit(id: String, type: String, fraction: Double? = null) {
    sendEvent(
      "onProgress",
      Bundle().apply {
        putString("id", id)
        putString("type", type)
        fraction?.let { putDouble("fraction", it) }
      },
    )
  }

  /**
   * yt-dlp reports each stream (video, then audio) on its own, so keep per-stream byte counts
   * and report one overall fraction instead of a bar that drops back to zero.
   */
  private inner class ProgressTracker(private val id: String) {
    private val streams = LinkedHashMap<String, Pair<Double, Double>>()
    private var expected = 1
    private var lastSent = 0L

    fun expectStreams(formatId: String?) {
      expected = formatId?.split('+')?.size?.coerceAtLeast(1) ?: 1
    }

    fun onLine(rest: String) {
      val parts = rest.split(' ')
      if (parts.size < 3) return
      val done = parts[1].toDoubleOrNull() ?: return
      val total = parts[2].toDoubleOrNull() ?: 0.0
      streams[parts[0]] = done to total
      val fractions = streams.values.map { (d, t) -> if (t > 0) (d / t).coerceIn(0.0, 1.0) else 0.0 }
      val overall = (fractions.sum() / maxOf(expected, streams.size)).coerceIn(0.0, 1.0)
      val now = System.currentTimeMillis()
      if (now - lastSent >= 150 || overall >= 1.0) {
        lastSent = now
        emit(id, "progress", overall)
      }
    }
  }

  private fun background(promise: Promise, work: () -> Any?) {
    pool.execute {
      try {
        promise.resolve(work())
      } catch (e: EngineException) {
        promise.reject(e.code, e.message, e.cause)
      } catch (e: Throwable) {
        // The message too: Android drops the stack trace of network errors like UnknownHostException.
        Log.e(TAG, "Engine call failed: $e", e)
        promise.reject("ERR_ENGINE", e.message ?: e.toString(), e)
      }
    }
  }

  private class EngineException(val code: String, message: String, cause: Throwable? = null) :
    Exception(message, cause)

  companion object {
    private const val TAG = "NoAdsEngine"
    private const val META = "NOADS_META"
    private const val FILE = "NOADS_FILE"
    private const val PROGRESS = "NOADS_PROGRESS"
    private const val NIGHTLY_REPO = "yt-dlp/yt-dlp-nightly-builds"
    private const val STABLE_REPO = "yt-dlp/yt-dlp"

    // youtubedl-android's own preferences, where YoutubeDL.version() reads the yt-dlp version.
    private const val LIB_PREFS = "youtubedl-android"
    private const val PREF_VERSION = "dlpVersion"
    private const val PREF_VERSION_NAME = "dlpVersionName"

    private const val MISSING_STATUS = "This status is gone. WhatsApp removes them after 24 hours."
    private const val NO_STATUS_ACCESS = "No Ads no longer has access to WhatsApp's statuses folder."
    private const val MISSING = "This file isn't on your phone anymore. It may have been moved or deleted."

    /**
     * The best audio-only stream, or the best file with sound when there's none (TikTok and
     * most Instagram posts). "Best" is the highest bitrate, then sample rate: preferring m4a
     * picked a 128k AAC over a 160k Opus on sites that offer both.
     *
     * The MP3 is encoded at 320k, the most MP3 allows. The sources are usually ~128k AAC, so
     * re-encoding can't add detail, but at 320k it loses as little as possible on the way.
     */
    private const val AUDIO_FORMAT = "ba/b"
    private const val AUDIO_SORT = "abr,asr"
    private val MEDIA_EXTENSIONS = setOf("mp4", "mkv", "webm", "mov", "m4v", "mp3", "m4a", "aac", "opus", "ogg")

    // Best video + best audio (AAC first, so the mp4 merge doesn't re-encode), or the best
    // single file. Which "best" is decided by the sort below.
    private const val VIDEO_FORMAT = "bv*+ba[ext=m4a]/bv*+ba/b"

    /**
     * Rank by resolution first, then frame rate; the codec only breaks ties (H.264 where
     * it's on offer at the same size, since it plays everywhere), then bitrate.
     *
     * Ranking H.264 first instead loses quality: TikTok offers 720p/1080p only as H.265, and
     * Instagram's 1080p is VP9-only DASH, so an H.264-first rule fell back to 540p/720p.
     *
     * `res` is the shorter side, so a 720p cap gives 720x1280 for a vertical video (not
     * 406x720), and when nothing is that small yt-dlp takes the smallest available.
     */
    fun videoSort(maxHeight: Int?): String {
      val res = maxHeight?.let { "res:$it" } ?: "res"
      return "$res,fps,vcodec:h264,br"
    }

    private fun JSONObject.optStringOrNull(key: String): String? =
      if (has(key) && !isNull(key)) optString(key).takeIf { it.isNotBlank() && it != "NA" } else null
  }
}
