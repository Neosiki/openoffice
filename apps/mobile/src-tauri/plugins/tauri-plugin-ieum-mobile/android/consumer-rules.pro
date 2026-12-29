# Keep Tauri plugin annotations and classes intact during R8 shrinking.
-keep class com.ieumoffice.mobile.** { *; }

# ML Kit discovers its components by class name and calls their no-argument
# constructors through reflection (MlKit.initialize -> ComponentDiscovery). The
# release build's R8 optimization dropped those constructors, so the document
# scanner failed with "Could not instantiate ...CommonComponentRegistrar" and the
# app only showed "could not make the scan file" (phone check 12-04, Galaxy S24+).
-keep class * implements com.google.firebase.components.ComponentRegistrar {
  <init>();
}

# ML Kit's handwriting brings WorkManager 2.7 with Room 2.2. Room creates its database class by name,
# and its own rule is from a time when keeping a class also kept its constructor. R8 of the Android
# Gradle plugin 9 no longer does that: no model could be fetched, in release builds only.
-keep class * extends androidx.room.RoomDatabase {
  <init>();
}
