# Keep rules for the app's release build (R8). They ship with this module, so they apply
# whenever the app is minified.

# youtubedl-android unpacks Python and ffmpeg with Apache Commons Compress, which creates its
# zip "extra field" classes by reflection. Without this the release build fails on first
# launch with "class ... is not a concrete class".
-keep class org.apache.commons.compress.** { *; }
-dontwarn org.apache.commons.compress.**

# youtubedl-android itself, and Jackson, which it uses to read yt-dlp's JSON and GitHub
# release info (both by reflection).
-keep class com.yausername.** { *; }
-keep class com.fasterxml.jackson.** { *; }
-dontwarn com.fasterxml.jackson.**
-keepattributes Signature, *Annotation*, InnerClasses, EnclosingMethod
