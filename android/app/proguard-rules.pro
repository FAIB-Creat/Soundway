-keep class com.sounway.app.SoundwayApplication { *; }
-keep class com.sounway.app.MainActivity { *; }
-keep class com.sounway.app.playback.SoundwayPlaybackService { *; }

-keepattributes *Annotation*, Signature, InnerClasses, EnclosingMethod

-keepclassmembers class * {
    @kotlinx.serialization.Serializable <fields>;
}
-keep,includedescriptorclasses class com.sounway.app.**$$serializer { *; }
-keepclassmembers class com.sounway.app.** {
    *** Companion;
}
-keepclasseswithmembers class com.sounway.app.** {
    kotlinx.serialization.KSerializer serializer(...);
}
-keepclassmembers @kotlinx.serialization.Serializable class com.sounway.app.** {
    static <fields>;
}

-dontwarn okhttp3.**
-dontwarn okio.**
-dontwarn org.conscrypt.**
-dontwarn org.bouncycastle.**
-dontwarn org.openjsse.**
-keep class okhttp3.** { *; }
-keep interface okhttp3.** { *; }

-keep class androidx.media3.** { *; }
-dontwarn androidx.media3.**
