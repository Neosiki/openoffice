use std::env;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;

const COMMANDS: &[&str] = &[];

fn main() {
    tauri_plugin::Builder::new(COMMANDS)
        .android_path("android")
        .ios_path("ios")
        .build();
    if env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("android") {
        voice_recorder_library();
    }
}

/// Builds `voice/`, the recorder's own small library, for the Android project to
/// pack (`android/build.gradle.kts` reads `voice/jniLibs`). It is not part of the
/// app's library, because the recorder's process must load nothing else of the
/// app, and it keeps its own profile: the app's aborts on a panic.
///
/// Only for builds that have voice notes: debug builds, and release builds once
/// `apps/mobile/voice-release.json` says so.
fn voice_recorder_library() {
    let here = PathBuf::from(var("CARGO_MANIFEST_DIR"));
    let voice = here.join("voice");
    let core = here.join("../../../../../packages/voice-recorder/native/core");
    let switch = here.join("../../../voice-release.json");
    for watched in [
        voice.join("src"),
        voice.join("build.rs"),
        voice.join("Cargo.toml"),
        voice.join("Cargo.lock"),
        core.join("src"),
        core.join("Cargo.toml"),
        switch.clone(),
    ] {
        println!("cargo:rerun-if-changed={}", watched.display());
    }

    let target = var("TARGET");
    let abi = match target.as_str() {
        "aarch64-linux-android" => "arm64-v8a",
        "armv7-linux-androideabi" => "armeabi-v7a",
        "x86_64-linux-android" => "x86_64",
        "i686-linux-android" => "x86",
        other => panic!("no Android ABI for {other}"),
    };
    let packed = voice
        .join("jniLibs")
        .join(abi)
        .join("libieum_voice_mobile.so");
    if var("PROFILE") != "debug" && !released(&switch) {
        // One from an earlier debug build must not slip into this one.
        let _ = fs::remove_file(&packed);
        return;
    }

    let out = PathBuf::from(var("OUT_DIR")).join("voice");
    let mut cargo = Command::new(env::var_os("CARGO").unwrap_or_else(|| "cargo".into()));
    cargo
        .current_dir(&voice)
        .args(["rustc", "--lib", "--release", "--locked"])
        .args(["--crate-type", "cdylib", "--target", &target])
        .arg("--target-dir")
        .arg(&out);
    // The nested build uses the library's own settings, not the app's.
    for (key, _) in env::vars_os() {
        let Some(key) = key.to_str() else { continue };
        if key == "CARGO_TARGET_DIR"
            || key == "CARGO_ENCODED_RUSTFLAGS"
            || key == "RUSTC_WORKSPACE_WRAPPER"
            || key.starts_with("CARGO_PROFILE_")
            || key.starts_with("CARGO_BUILD_")
            || key.starts_with("CARGO_FEATURE_")
            || key.starts_with("CARGO_CFG_")
            || matches!(
                key,
                "OUT_DIR" | "TARGET" | "HOST" | "PROFILE" | "OPT_LEVEL" | "DEBUG" | "NUM_JOBS"
            )
        {
            cargo.env_remove(key);
        }
    }
    // CMake, which builds libopus, looks for the NDK under other names than the
    // Tauri CLI gives it.
    println!("cargo:rerun-if-env-changed=NDK_HOME");
    if let Some(ndk) = env::var_os("NDK_HOME") {
        for name in ["ANDROID_NDK_ROOT", "ANDROID_NDK_HOME"] {
            if env::var_os(name).is_none() {
                cargo.env(name, &ndk);
            }
        }
    }
    cargo.env("ANDROID_PLATFORM", "android-26");
    let status = cargo.status().expect("start cargo for the voice recorder");
    assert!(
        status.success(),
        "the voice recorder library failed to build"
    );

    let built = out
        .join(&target)
        .join("release")
        .join("libieum_voice_mobile.so");
    fs::create_dir_all(packed.parent().expect("a folder")).expect("make the jniLibs folder");
    fs::copy(built, packed).expect("copy the voice recorder library");
}

fn released(switch: &Path) -> bool {
    let text = fs::read_to_string(switch).expect("read voice-release.json");
    let words: String = text.split_whitespace().collect();
    words.contains("\"released\":true")
}

fn var(key: &str) -> String {
    env::var(key).unwrap_or_else(|_| panic!("{key} is not set"))
}
