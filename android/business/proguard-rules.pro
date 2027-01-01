# R8 rules for release (and staging) builds. Retrofit, OkHttp, Coil, Firebase and kotlinx.serialization ship their own
# consumer rules; these cover the app's own code.

# kotlinx.serialization: the API models and the navigation routes are @Serializable. Keep their generated serializers
# (looked up through the companion object or the object instance) so JSON parsing and type-safe navigation work.
-keepclassmembers @kotlinx.serialization.Serializable class uk.co.truoffers.business.** {
    *** Companion;
    *** INSTANCE;
    kotlinx.serialization.KSerializer serializer(...);
}
-keepclasseswithmembers class uk.co.truoffers.business.** {
    kotlinx.serialization.KSerializer serializer(...);
}
-if @kotlinx.serialization.Serializable class uk.co.truoffers.business.**
-keepclassmembers class <1>$Companion {
    kotlinx.serialization.KSerializer serializer(...);
}

# The Retrofit service interface: R8 must keep its generic signatures for suspend functions
-keep,allowobfuscation interface uk.co.truoffers.business.data.remote.BusinessApi
-keepattributes Signature, InnerClasses, EnclosingMethod, RuntimeVisibleAnnotations, RuntimeVisibleParameterAnnotations, AnnotationDefault

# Keep line numbers in crash reports, with the source file name hidden
-keepattributes SourceFile, LineNumberTable
-renamesourcefileattribute SourceFile
