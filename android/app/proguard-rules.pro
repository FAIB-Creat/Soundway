-keepattributes *Annotation*,Signature,InnerClasses,EnclosingMethod,SourceFile,LineNumberTable
-renamesourcefileattribute SourceFile

-keep class com.sounway.app.** { *; }
-keepclassmembers class com.sounway.app.** {
    @android.webkit.JavascriptInterface <methods>;
    @com.getcapacitor.PluginMethod <methods>;
    <init>(...);
}

-keep @com.getcapacitor.annotation.CapacitorPlugin class * { *; }
-keep @com.getcapacitor.NativePlugin class * { *; }
-keep class * extends com.getcapacitor.Plugin {
    public <init>();
    @com.getcapacitor.PluginMethod public void *(com.getcapacitor.PluginCall);
}
-keep class * extends com.getcapacitor.BridgeActivity { *; }
-keep class com.getcapacitor.** { *; }
-keep class org.apache.cordova.** { *; }

-keep class androidx.media.app.NotificationCompat$MediaStyle { *; }
-keep class android.support.v4.media.** { *; }
-keep class androidx.media.** { *; }
-keep class androidx.media.session.** { *; }

-keepclassmembers class * {
    @android.webkit.JavascriptInterface <methods>;
}

-dontwarn org.apache.cordova.**
-dontwarn com.getcapacitor.community.**
-dontwarn okio.**
-dontwarn javax.annotation.**
