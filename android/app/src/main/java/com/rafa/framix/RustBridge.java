package com.rafa.framix;

public final class RustBridge {
    static {
        System.loadLibrary("framix");
    }

    public static native void init(String dataDir, Object callback);

    public static native String handle(String cmd, String argsJson);
}
