use std::env;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;

const COMMANDS: &[&str] = &[];

/// What Swift calls (`voice/src/c_api.rs`).
const VOICE_FUNCTIONS: &[&str] = &[
    "ieum_voice_start",
    "ieum_voice_sound",
    "ieum_voice_event",
    "ieum_voice_next",
    "ieum_voice_status",
    "ieum_voice_forget",
    "ieum_voice_recover",
    "ieum_voice_low_at_start",
    "ieum_voice_boot_ms",
    "ieum_voice_free",
];

fn main() {
    println!("cargo::rustc-check-cfg=cfg(ieum_voice)");
    let os = var("CARGO_CFG_TARGET_OS");
    let switch = PathBuf::from(var("CARGO_MANIFEST_DIR")).join("../../../voice-release.json");
    println!("cargo:rerun-if-changed={}", switch.display());
    // Debug builds have voice notes, and release builds once the switch says so.
    let voice = var("PROFILE") == "debug" || released(&switch);
    if os == "ios" {
        // ios/Package.swift reads it.
        // SAFETY: nothing else runs in this program yet.
        unsafe { env::set_var("IEUM_VOICE", if voice { "1" } else { "0" }) };
    }
    tauri_plugin::Builder::new(COMMANDS)
        .android_path("android")
        .ios_path("ios")
        .build();
    match os.as_str() {
        "android" => android_voice_library(voice),
        "ios" if voice => {
            println!("cargo::rustc-cfg=ieum_voice");
            ios_voice_library();
        }
        _ => {}
    }
}

/// Builds `voice/`, the recorder's own small library, for the Android project to
/// pack (`android/build.gradle.kts` reads `voice/jniLibs`). It is not part of the
/// app's library, because the recorder's process must load nothing else of the
/// app.
fn android_voice_library(voice: bool) {
    let target = var("TARGET");
    let abi = match target.as_str() {
        "aarch64-linux-android" => "arm64-v8a",
        "armv7-linux-androideabi" => "armeabi-v7a",
        "x86_64-linux-android" => "x86_64",
        "i686-linux-android" => "x86",
        other => panic!("no Android ABI for {other}"),
    };
    let packed = PathBuf::from(var("CARGO_MANIFEST_DIR"))
        .join("voice/jniLibs")
        .join(abi)
        .join("libieum_voice_mobile.so");
    if !voice {
        // One from an earlier debug build must not slip into this one.
        let _ = fs::remove_file(&packed);
        return;
    }
    let built = voice_library("cdylib").join("libieum_voice_mobile.so");
    fs::create_dir_all(packed.parent().expect("a folder")).expect("make the jniLibs folder");
    fs::copy(built, packed).expect("copy the voice recorder library");
}

/// Links `voice/` into the iPhone app. Like the spreadsheet engine
/// (`src-tauri/src/sheets/engine_build.rs`, which explains it) it becomes one
/// object that shows nothing but its own functions, so that it can bring its own
/// copy of Rust's library: the app's aborts on a panic, this one must not.
fn ios_voice_library() {
    let target = var("TARGET");
    let out = PathBuf::from(var("OUT_DIR"));
    let built = voice_library("staticlib").join("libieum_voice_mobile.a");
    let (sdk, platform) = if target.ends_with("-ios-sim") || target.starts_with("x86_64") {
        ("iphonesimulator", "ios-simulator")
    } else {
        ("iphoneos", "ios")
    };
    let arch = if target.starts_with("aarch64") {
        "arm64"
    } else {
        "x86_64"
    };
    let least = ios_version();
    let newest = Command::new("xcrun")
        .args(["--sdk", sdk, "--show-sdk-version"])
        .output()
        .ok()
        .filter(|o| o.status.success())
        .map(|o| String::from_utf8_lossy(&o.stdout).trim().to_owned())
        .filter(|v| !v.is_empty())
        .unwrap_or_else(|| least.clone());

    let list = out.join("ieum_voice.exports");
    let names: String = VOICE_FUNCTIONS.iter().map(|f| format!("_{f}\n")).collect();
    fs::write(&list, names).expect("write the list of functions");
    let object = out.join("ieum_voice.o");
    let mut ld = Command::new("xcrun");
    ld.args(["-sdk", sdk, "ld", "-r", "-arch", arch])
        .args(["-platform_version", platform, &least, &newest])
        .arg("-exported_symbols_list")
        .arg(&list)
        .arg("-o")
        .arg(&object);
    for function in VOICE_FUNCTIONS {
        ld.arg("-u").arg(format!("_{function}"));
    }
    run(ld.arg(&built), "xcrun ld -r (voice recorder)");

    let archive = out.join("libieum_voice_mobile.a");
    let _ = fs::remove_file(&archive);
    run(
        Command::new("xcrun")
            .args(["-sdk", sdk, "libtool", "-static", "-o"])
            .arg(&archive)
            .arg(&object),
        "xcrun libtool (voice recorder)",
    );
    println!("cargo:rustc-link-search=native={}", out.display());
    println!("cargo:rustc-link-lib=static=ieum_voice_mobile");
}

fn ios_version() -> String {
    env::var("IPHONEOS_DEPLOYMENT_TARGET")
        .ok()
        .filter(|v| !v.trim().is_empty())
        .unwrap_or_else(|| "15.0".to_owned())
}

/// Builds the crate in `voice/` by itself, with its own profile, and returns the
/// folder the result lies in.
fn voice_library(kind: &str) -> PathBuf {
    let here = PathBuf::from(var("CARGO_MANIFEST_DIR"));
    let voice = here.join("voice");
    let core = here.join("../../../../../packages/voice-recorder/native/core");
    for watched in [
        voice.join("src"),
        voice.join("build.rs"),
        voice.join("Cargo.toml"),
        voice.join("Cargo.lock"),
        core.join("src"),
        core.join("Cargo.toml"),
    ] {
        println!("cargo:rerun-if-changed={}", watched.display());
    }
    let target = var("TARGET");
    let out = PathBuf::from(var("OUT_DIR")).join("voice");
    let mut cargo = Command::new(env::var_os("CARGO").unwrap_or_else(|| "cargo".into()));
    cargo
        .current_dir(&voice)
        .args(["rustc", "--lib", "--release", "--locked"])
        .args(["--crate-type", kind, "--target", &target])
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
    if target.contains("-android") {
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
    } else {
        cargo.env("IPHONEOS_DEPLOYMENT_TARGET", ios_version());
    }
    run(&mut cargo, "the voice recorder library build");
    out.join(&target).join("release")
}

fn run(command: &mut Command, what: &str) {
    let status = command
        .status()
        .unwrap_or_else(|e| panic!("could not start {what}: {e}"));
    assert!(status.success(), "{what} failed ({status})");
}

fn released(switch: &Path) -> bool {
    let text = fs::read_to_string(switch).expect("read voice-release.json");
    let words: String = text.split_whitespace().collect();
    words.contains("\"released\":true")
}

fn var(key: &str) -> String {
    env::var(key).unwrap_or_else(|_| panic!("{key} is not set"))
}
