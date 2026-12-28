# The page calls these by name through window.BotecoHost.
-keepclassmembers class io.github.veigapunk.botecodomino.HostBridge {
    @android.webkit.JavascriptInterface <methods>;
}
