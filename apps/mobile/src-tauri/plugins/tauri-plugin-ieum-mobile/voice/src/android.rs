//! What Kotlin's `RecorderCore` calls. A recording is known by a number, never
//! by an address: a late call for one that is gone finds nothing and does no
//! harm.

use std::collections::HashMap;
use std::panic::{AssertUnwindSafe, catch_unwind};
use std::path::PathBuf;
use std::ptr;
use std::sync::{Arc, LazyLock, Mutex, MutexGuard, PoisonError};
use std::time::Duration;

use ieum_voice_core::machine::{Event, LOW_AT_START};
use ieum_voice_core::{Error, session};
use jni::JNIEnv;
use jni::objects::{JClass, JShortArray, JString};
use jni::sys::{JNI_FALSE, JNI_TRUE, jboolean, jint, jlong, jstring};

use crate::clock;
use crate::driver::{Driver, Next, Settings};

/// The last number given out, and the recordings there are.
type Drivers = (jlong, HashMap<jlong, Arc<Driver>>);

static DRIVERS: LazyLock<Mutex<Drivers>> = LazyLock::new(Mutex::default);

fn drivers() -> MutexGuard<'static, Drivers> {
    DRIVERS.lock().unwrap_or_else(PoisonError::into_inner)
}

fn driver(id: jlong) -> Option<Arc<Driver>> {
    drivers().1.get(&id).cloned()
}

/// A panic must not cross into the Java side.
fn safely<T>(otherwise: T, work: impl FnOnce() -> T) -> T {
    catch_unwind(AssertUnwindSafe(work)).unwrap_or(otherwise)
}

fn text(env: &mut JNIEnv, s: &JString) -> Option<String> {
    env.get_string(s).ok().map(Into::into)
}

fn give(env: &JNIEnv, s: &str) -> jstring {
    env.new_string(s).map_or(ptr::null_mut(), |s| s.into_raw())
}

/// A word for Kotlin and the screen. Never a path, never the system's message.
fn word(e: &Error) -> &'static str {
    match e {
        Error::InUse => "in-use",
        Error::Closed => "closed",
        Error::Locked => "locked",
        Error::Io(_) => "disk",
        _ => "damaged",
    }
}

/// Returns the number of the recording, or throws with one of [`word`]'s words.
#[unsafe(no_mangle)]
extern "system" fn Java_com_ieumoffice_mobile_plugin_voice_RecorderCore_start(
    mut env: JNIEnv,
    _: JClass,
    dir: JString,
    settings: JString,
) -> jlong {
    let begun = safely(Err("damaged"), || {
        let dir = text(&mut env, &dir).ok_or("damaged")?;
        let settings = text(&mut env, &settings).ok_or("damaged")?;
        let settings: Settings = serde_json::from_str(&settings).map_err(|_| "damaged")?;
        let driver = Driver::start(&PathBuf::from(dir), &settings, Box::new(clock::system))
            .map_err(|e| word(&e))?;
        let mut all = drivers();
        all.0 += 1;
        let id = all.0;
        all.1.insert(id, Arc::new(driver));
        Ok::<jlong, &str>(id)
    });
    begun.unwrap_or_else(|why| {
        let _ = env.throw_new("java/lang/IllegalStateException", why);
        0
    })
}

#[unsafe(no_mangle)]
extern "system" fn Java_com_ieumoffice_mobile_plugin_voice_RecorderCore_sound(
    env: JNIEnv,
    _: JClass,
    id: jlong,
    number: jlong,
    pcm: JShortArray,
    count: jint,
    rate: jint,
    channels: jint,
    boot_ms: jlong,
) {
    safely((), || {
        let (Some(driver), Ok(count)) = (driver(id), usize::try_from(count)) else {
            return;
        };
        let mut samples = vec![0i16; count];
        if env.get_short_array_region(&pcm, 0, &mut samples).is_err() {
            // Leaves no exception behind for the microphone's thread.
            let _ = env.exception_clear();
            return;
        }
        let channels = u16::try_from(channels).unwrap_or(1);
        driver.sound(
            number.unsigned_abs(),
            samples,
            rate.unsigned_abs(),
            channels,
            boot_ms,
        );
    });
}

/// Takes one of the core's `Event`s as JSON. `false`: not one of them, or the
/// recording is gone.
#[unsafe(no_mangle)]
extern "system" fn Java_com_ieumoffice_mobile_plugin_voice_RecorderCore_event(
    mut env: JNIEnv,
    _: JClass,
    id: jlong,
    json: JString,
) -> jboolean {
    safely(JNI_FALSE, || {
        let event = text(&mut env, &json).and_then(|j| serde_json::from_str::<Event>(&j).ok());
        match (driver(id), event) {
            (Some(driver), Some(event)) => {
                driver.event(event);
                JNI_TRUE
            }
            _ => JNI_FALSE,
        }
    })
}

/// The next line from [`Driver::next`], an empty one when nothing came up in
/// time, or `null` when there will be no more.
#[unsafe(no_mangle)]
extern "system" fn Java_com_ieumoffice_mobile_plugin_voice_RecorderCore_next(
    env: JNIEnv,
    _: JClass,
    id: jlong,
    wait_ms: jlong,
) -> jstring {
    safely(ptr::null_mut(), || {
        let Some(driver) = driver(id) else {
            return ptr::null_mut();
        };
        match driver.next(Duration::from_millis(wait_ms.unsigned_abs())) {
            Next::Line(line) => give(&env, &line),
            Next::Nothing => give(&env, ""),
            Next::Ended => ptr::null_mut(),
        }
    })
}

#[unsafe(no_mangle)]
extern "system" fn Java_com_ieumoffice_mobile_plugin_voice_RecorderCore_status(
    env: JNIEnv,
    _: JClass,
    id: jlong,
) -> jstring {
    safely(ptr::null_mut(), || {
        let status = driver(id).and_then(|d| d.status());
        status.map_or(ptr::null_mut(), |s| give(&env, &s))
    })
}

/// Lets go of a recording that has ended.
#[unsafe(no_mangle)]
extern "system" fn Java_com_ieumoffice_mobile_plugin_voice_RecorderCore_forget(
    _: JNIEnv,
    _: JClass,
    id: jlong,
) {
    safely((), || drop(drivers().1.remove(&id)));
}

/// Ends a folder that no recorder writes any more and returns its
/// `session.json`, or throws like `start`.
#[unsafe(no_mangle)]
extern "system" fn Java_com_ieumoffice_mobile_plugin_voice_RecorderCore_recover(
    mut env: JNIEnv,
    _: JClass,
    dir: JString,
) -> jstring {
    let done = safely(Err("damaged"), || {
        let dir = text(&mut env, &dir).ok_or("damaged")?;
        let session = session::recover(&PathBuf::from(dir)).map_err(|e| word(&e))?;
        serde_json::to_string(&session).map_err(|_| "damaged")
    });
    match done {
        Ok(json) => give(&env, &json),
        Err(why) => {
            let _ = env.throw_new("java/lang/IllegalStateException", why);
            ptr::null_mut()
        }
    }
}

/// Free bytes below which the start screen should warn.
#[unsafe(no_mangle)]
extern "system" fn Java_com_ieumoffice_mobile_plugin_voice_RecorderCore_lowAtStart(
    _: JNIEnv,
    _: JClass,
) -> jlong {
    jlong::try_from(LOW_AT_START).unwrap_or(jlong::MAX)
}
