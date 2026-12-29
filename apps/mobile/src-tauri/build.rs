// T1 sheets: builds and links the spreadsheet engine library.
#[path = "src/sheets/engine_build.rs"]
mod t1_sheets_engine_build;

/// Without this value the app builds and runs all the same, but ends with its WebView renderer
/// (`.cargo/config.toml`). wry reads it; here it is only checked.
fn require_renderer_restart() {
    const NAME: &str = "WRY_RUSTWEBVIEWCLIENT_CLASS_EXTENSION";
    println!("cargo:rerun-if-env-changed={NAME}");
    let set = std::env::var(NAME).is_ok_and(|code| code.contains("RendererRestart.onGone"));
    assert!(set, "{NAME} is not set: cargo has to run in apps/mobile or below, where .cargo/config.toml is");
}

fn main() {
    println!("cargo:rerun-if-env-changed=IEUM_MOBILE_CHATGPT_CLIENT_ID");
    println!("cargo:rerun-if-env-changed=IEUM_MOBILE_GOOGLE_DRIVE_ANDROID");
    println!("cargo:rerun-if-env-changed=IEUM_MOBILE_GOOGLE_IOS_CLIENT_ID");
    // Re-embed frontend assets whenever Vite outputs a fresh dist/index.html.
    println!("cargo:rerun-if-changed=../dist/index.html");
    // Enforce 16KB ELF LOAD segment alignment on Android regardless of NDK default.
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("android") {
        println!("cargo:rustc-link-arg=-Wl,-z,max-page-size=16384");
        require_renderer_restart();
    }
    tauri_build::build();

    // T1 sheets
    t1_sheets_engine_build::build_and_link();
}
