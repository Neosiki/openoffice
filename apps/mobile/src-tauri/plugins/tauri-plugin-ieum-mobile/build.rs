use std::env;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;

const COMMANDS: &[&str] = &[];

/// One of the two libraries of voice notes. Each is a crate of its own beside this
/// one, built with its own profile.
struct Library {
    /// The crate's folder here.
    folder: &'static str,
    /// Without `lib` in front.
    name: &'static str,
    /// What Swift calls (`src/c_api.rs`).
    functions: &'static [&'static str],
}

/// The recorder.
const VOICE: Library = Library {
    folder: "voice",
    name: "ieum_voice_mobile",
    functions: &[
        "ieum_voice_start",
        "ieum_voice_sound",
        "ieum_voice_event",
        "ieum_voice_next",
        "ieum_voice_status",
        "ieum_voice_forget",
        "ieum_voice_recover",
        "ieum_voice_in_use",
        "ieum_voice_low_at_start",
        "ieum_voice_boot_ms",
        "ieum_voice_free",
        // These are called by the app's Rust (`src/sounds.rs`).
        "ieum_sounds_prepare",
        "ieum_sounds_progress",
        "ieum_sounds_stop",
        "ieum_sounds_recording",
        "ieum_sounds_play",
    ],
};

/// Writes notes down; the speech engine is in it.
const HEAR: Library = Library {
    folder: "hear",
    name: "ieum_voice_hear",
    functions: &[
        "ieum_hear_can",
        "ieum_hear_open",
        "ieum_hear_add",
        "ieum_hear_stop",
        "ieum_hear_rest",
        "ieum_hear_next",
        "ieum_hear_now",
        "ieum_hear_accept",
        "ieum_hear_fetch_begins",
        "ieum_hear_remove_models",
        "ieum_hear_free",
    ],
};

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
        "android" => {
            android_library(&VOICE, voice);
            // The engine is not for 32-bit phones; they cannot write notes down.
            let wide = var("CARGO_CFG_TARGET_POINTER_WIDTH") == "64";
            android_library(&HEAR, voice && wide);
        }
        "ios" if voice => {
            println!("cargo::rustc-cfg=ieum_voice");
            ios_library(&VOICE);
            ios_library(&HEAR);
        }
        _ => {}
    }
}

/// Builds a library for the Android project to pack (`android/build.gradle.kts`
/// reads the `jniLibs` folders). None is part of the app's own library, because the
/// processes that record and write down must load nothing else of the app.
fn android_library(library: &Library, wanted: bool) {
    let target = var("TARGET");
    let abi = match target.as_str() {
        "aarch64-linux-android" => "arm64-v8a",
        "armv7-linux-androideabi" => "armeabi-v7a",
        "x86_64-linux-android" => "x86_64",
        "i686-linux-android" => "x86",
        other => panic!("no Android ABI for {other}"),
    };
    let file = format!("lib{}.so", library.name);
    let packed = PathBuf::from(var("CARGO_MANIFEST_DIR"))
        .join(library.folder)
        .join("jniLibs")
        .join(abi)
        .join(&file);
    if !wanted {
        // One from an earlier debug build must not slip into this one.
        let _ = fs::remove_file(&packed);
        return;
    }
    let built = build_library(library, "cdylib").join(&file);
    fs::create_dir_all(packed.parent().expect("a folder")).expect("make the jniLibs folder");
    fs::copy(built, packed).expect("copy the library");
}

/// Links a library into the iPhone app. Like the spreadsheet engine
/// (`src-tauri/src/sheets/engine_build.rs`, which explains it) it becomes one
/// object that shows nothing but its own functions, so that it can bring its own
/// copy of Rust's library: the app's aborts on a panic, these must not.
fn ios_library(library: &Library) {
    let target = var("TARGET");
    let name = library.name;
    let out = PathBuf::from(var("OUT_DIR"));
    let built = build_library(library, "staticlib").join(format!("lib{name}.a"));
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

    let list = out.join(format!("{name}.exports"));
    let names: String = library
        .functions
        .iter()
        .map(|f| format!("_{f}\n"))
        .collect();
    fs::write(&list, names).expect("write the list of functions");
    let object = out.join(format!("{name}.o"));
    let mut ld = Command::new("xcrun");
    ld.args(["-sdk", sdk, "ld", "-r", "-arch", arch])
        .args(["-platform_version", platform, &least, &newest])
        .arg("-exported_symbols_list")
        .arg(&list)
        .arg("-o")
        .arg(&object);
    for function in library.functions {
        ld.arg("-u").arg(format!("_{function}"));
    }
    run(ld.arg(&built), &format!("xcrun ld -r ({name})"));

    let archive = out.join(format!("lib{name}.a"));
    let _ = fs::remove_file(&archive);
    run(
        Command::new("xcrun")
            .args(["-sdk", sdk, "libtool", "-static", "-o"])
            .arg(&archive)
            .arg(&object),
        &format!("xcrun libtool ({name})"),
    );
    println!("cargo:rustc-link-search=native={}", out.display());
    println!("cargo:rustc-link-lib=static={name}");
}

fn ios_version() -> String {
    env::var("IPHONEOS_DEPLOYMENT_TARGET")
        .ok()
        .filter(|v| !v.trim().is_empty())
        .unwrap_or_else(|| "15.0".to_owned())
}

/// Builds the crate by itself and returns the folder the result lies in.
fn build_library(library: &Library, kind: &str) -> PathBuf {
    let here = PathBuf::from(var("CARGO_MANIFEST_DIR"));
    let folder = here.join(library.folder);
    let core = here.join("../../../../../packages/voice-recorder/native/core");
    for watched in [
        folder.join("src"),
        folder.join("build.rs"),
        folder.join("Cargo.toml"),
        folder.join("Cargo.lock"),
        core.join("src"),
        core.join("Cargo.toml"),
    ] {
        println!("cargo:rerun-if-changed={}", watched.display());
    }
    let target = var("TARGET");
    let out = PathBuf::from(var("OUT_DIR")).join(library.folder);
    let mut cargo = Command::new(env::var_os("CARGO").unwrap_or_else(|| "cargo".into()));
    cargo
        .current_dir(&folder)
        .args(["rustc", "--lib", "--release", "--locked"])
        .args(["--crate-type", kind, "--target", &target])
        .arg("--target-dir")
        .arg(&out)
        // Nearly twice as fast as the instructions every ARM phone has. A processor without them
        // is turned away before the engine is called (`can_hear`). Other processors ignore it.
        .env(
            "TRANSCRIBE_CMAKE_ARGS",
            "-DGGML_CPU_ARM_ARCH=armv8.2-a+dotprod+fp16",
        );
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
        // CMake, which builds libopus and the engine, looks for the NDK under other names than the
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
    run(&mut cargo, &format!("the {} library build", library.folder));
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
