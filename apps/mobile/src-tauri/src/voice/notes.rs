//! Note files: the person's documents, the copies that are read, and how a new one is put together.

use super::{failed, refused, write_whole};
use crate::error::{MobileErrorCode, MobileResult};
use crate::storage::{MobileDocFormat, MobileDocSession, MobileFileService, map_fs_error};
use base64::{Engine as _, engine::general_purpose::STANDARD as B64};
use flate2::Crc;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs::{self, File, OpenOptions};
use std::io::{self, Read, Seek, SeekFrom, Write};
use std::path::{Component, Path, PathBuf};
use std::sync::{Arc, Mutex};
use tauri_plugin_ieum_mobile::fs::{
    PickedFile, write_new_uri_from_file, write_uri_from_file,
};
use tauri_plugin_ieum_mobile::recorder::is_session_id;

/// At most this much goes to the web view at once.
const PIECE: u64 = 1 << 20;

/// A copy of a note file. `file` lies in the app's data, like the names the engine is given.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NoteCopy {
    /// Names the document, in this app only.
    pub key: String,
    pub name: String,
    pub file: String,
    pub size: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Place {
    uri: String,
    pub name: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum Compared {
    Same,
    Changed,
    Gone,
}

pub struct Notes {
    /// The app's data.
    data: PathBuf,
    service: Arc<MobileFileService>,
    /// Where the person wants a new note, until it is written there.
    picked: Mutex<HashMap<String, PickedFile>>,
    places: Mutex<()>,
}

impl Notes {
    pub fn new(data: &Path, service: Arc<MobileFileService>) -> Self {
        Self {
            data: data.to_path_buf(),
            service,
            picked: Mutex::default(),
            places: Mutex::default(),
        }
    }

    /// A file of ours that may be read: a copy, one that is being put together, or a sound.
    fn inside(&self, file: &str) -> MobileResult<PathBuf> {
        let path = Path::new(file);
        let plain = path.components().all(|c| matches!(c, Component::Normal(_)));
        let parts: Vec<&str> = file.split('/').collect();
        let ours = match parts[..] {
            ["voice", "open" | "build", _] => true,
            ["voice", "sessions", session, "audio", _] => is_session_id(session),
            _ => false,
        };
        if plain && ours && !file.contains([':', '\\']) {
            Ok(self.data.join(path))
        } else {
            Err(refused("mobile.voice.notAFile"))
        }
    }

    fn fresh(&self, folder: &str) -> MobileResult<(String, PathBuf)> {
        let dir = self.data.join("voice").join(folder);
        fs::create_dir_all(&dir).map_err(failed)?;
        let name = format!("{}.voicenote", uuid::Uuid::new_v4());
        Ok((format!("voice/{folder}/{name}"), dir.join(name)))
    }

    // ---- which document a key means --------------------------------------------

    fn places_file(&self) -> PathBuf {
        self.data.join("voice/places.json")
    }

    fn read_places(&self) -> HashMap<String, Place> {
        fs::read(self.places_file())
            .ok()
            .and_then(|bytes| serde_json::from_slice(&bytes).ok())
            .unwrap_or_default()
    }

    /// The names of the note files this app has seen, by their keys.
    pub fn names(&self) -> HashMap<String, String> {
        let _one = self.places.lock().unwrap();
        let places = self.read_places();
        places.into_iter().map(|(key, p)| (key, p.name)).collect()
    }

    fn remember(&self, key: &str, uri: &str, name: &str) -> MobileResult<()> {
        let _one = self.places.lock().unwrap();
        let mut places = self.read_places();
        let place = Place {
            uri: uri.to_owned(),
            name: name.to_owned(),
        };
        if places.get(key) == Some(&place) {
            return Ok(());
        }
        places.insert(key.to_owned(), place);
        fs::create_dir_all(self.data.join("voice")).map_err(failed)?;
        let json = serde_json::to_vec(&places).map_err(|e| failed(e.into()))?;
        write_whole(&self.places_file(), &json)
    }

    fn place(&self, key: &str) -> MobileResult<Place> {
        let _one = self.places.lock().unwrap();
        self.read_places()
            .remove(key)
            .ok_or_else(|| refused("mobile.voice.gone"))
    }

    /// Whether the document is still there, as far as the app may know.
    pub fn exists(&self, key: &str) -> bool {
        self.place(key)
            .is_ok_and(|place| self.service.bridge().open_persistent_uri(&place.uri).is_ok())
    }

    // ---- reading ---------------------------------------------------------------

    /// Copies the document of a session that is being opened, to read from.
    pub fn open(&self, session_id: &str) -> MobileResult<NoteCopy> {
        let (session, uri) = self.service.session_place(session_id)?;
        if let (Some(uri), false) = (&uri, session.ephemeral) {
            self.remember(&session.doc_key, uri, &session.name)?;
        }
        let (file, path) = self.fresh("open")?;
        let size = self.service.copy_session_to_file(session_id, &path)?;
        Ok(NoteCopy {
            key: session.doc_key,
            name: session.name,
            file,
            size,
        })
    }

    /// Copies a document that is known, open or not.
    pub fn copy(&self, key: &str) -> MobileResult<NoteCopy> {
        let place = self.place(key)?;
        let (file, path) = self.fresh("open")?;
        let bridge = self.service.bridge();
        let size = bridge
            .copy_uri_to_file(&place.uri, &path)
            .map_err(map_fs_error)?;
        Ok(NoteCopy {
            key: key.to_owned(),
            name: place.name,
            file,
            size,
        })
    }

    /// Whether the document is still what the copy is.
    pub fn compare(&self, key: &str, file: &str) -> MobileResult<Compared> {
        let ours = self.inside(file)?;
        let place = self.place(key)?;
        let bridge = self.service.bridge();
        let (_, path) = self.fresh("open")?;
        let copied = bridge.copy_uri_to_file(&place.uri, &path);
        let same = copied.is_ok() && same_bytes(&ours, &path).map_err(failed)?;
        let _ = fs::remove_file(&path);
        match copied {
            Ok(_) if same => Ok(Compared::Same),
            Ok(_) => Ok(Compared::Changed),
            Err(_) if bridge.open_persistent_uri(&place.uri).is_err() => Ok(Compared::Gone),
            Err(e) => Err(map_fs_error(e)),
        }
    }

    pub fn bytes(&self, file: &str, at: u64, length: u64) -> MobileResult<String> {
        if length > PIECE {
            return Err(refused("mobile.voice.tooMuch"));
        }
        let mut bytes = Vec::with_capacity(length as usize);
        part(&self.inside(file)?, at, length)
            .and_then(|mut part| part.read_to_end(&mut bytes))
            .map_err(failed)?;
        Ok(B64.encode(bytes))
    }

    /// The CRC-32 of a part of a file, so that sound is compared without leaving its place.
    pub fn checksum(&self, file: &str, at: u64, length: u64) -> MobileResult<u32> {
        through(
            part(&self.inside(file)?, at, length).map_err(failed)?,
            io::sink(),
        )
    }

    pub fn size(&self, file: &str) -> MobileResult<u64> {
        let meta = fs::metadata(self.inside(file)?).map_err(failed)?;
        Ok(meta.len())
    }

    /// Copies nobody reads any more. What is named stays.
    pub fn forget(&self, keep: &[String]) {
        for folder in ["open", "build"] {
            let dir = self.data.join("voice").join(folder);
            for entry in fs::read_dir(dir).into_iter().flatten().flatten() {
                let name = format!("voice/{folder}/{}", entry.file_name().to_string_lossy());
                if !keep.contains(&name) {
                    let _ = fs::remove_file(entry.path());
                }
            }
        }
    }

    // ---- writing ---------------------------------------------------------------

    /// Begins a note file. What is added goes to its end.
    pub fn build(&self) -> MobileResult<String> {
        let (file, path) = self.fresh("build")?;
        File::create_new(path).map_err(failed)?;
        Ok(file)
    }

    fn end_of(&self, build: &str) -> MobileResult<File> {
        if !build.starts_with("voice/build/") {
            return Err(refused("mobile.voice.notAFile"));
        }
        let path = self.inside(build)?;
        OpenOptions::new().append(true).open(path).map_err(failed)
    }

    pub fn add(&self, build: &str, bytes_base64: &str) -> MobileResult<()> {
        let bytes = B64
            .decode(bytes_base64)
            .map_err(|_| refused("mobile.decode.base64"))?;
        self.end_of(build)?.write_all(&bytes).map_err(failed)
    }

    /// Adds a part of another of our files.
    pub fn add_part(&self, build: &str, file: &str, at: u64, length: u64) -> MobileResult<u32> {
        let from = part(&self.inside(file)?, at, length).map_err(failed)?;
        through(from, self.end_of(build)?)
    }

    /// Asks where a new note is to go, or gives null when the person thinks better of it.
    pub fn pick(&self, name: &str) -> MobileResult<Option<NoteCopy>> {
        let format = MobileDocFormat::Voicenote;
        let picked = match self.service.bridge().create_save_file(name, format.mime()) {
            Ok(picked) => picked,
            Err(e) => {
                let e = map_fs_error(e);
                return match e.code {
                    MobileErrorCode::UserCancelled => Ok(None),
                    _ => Err(e),
                };
            }
        };
        let key = crate::storage::persistent_doc_key(&picked.uri);
        let name = picked.name.clone();
        self.picked.lock().unwrap().insert(key.clone(), picked);
        let (file, size) = (String::new(), 0);
        Ok(Some(NoteCopy {
            key,
            name,
            file,
            size,
        }))
    }

    /// Puts a finished note file in the place of the document, which is read back and compared before
    /// this returns. Otherwise the old one is put back. The build then is the copy to read from.
    pub fn write(&self, key: &str, build: &str) -> MobileResult<NoteCopy> {
        let end = self.end_of(build)?;
        end.sync_all().map_err(failed)?;
        let size = end.metadata().map_err(failed)?.len();
        let path = self.inside(build)?;
        let work = self.service.write_work_dir()?;
        let bridge = self.service.bridge().as_ref();
        // It stays picked until it is written, so that the person is not asked again.
        let picked = self.picked.lock().unwrap().get(key).cloned();
        let name = if let Some(picked) = picked {
            write_new_uri_from_file(bridge, &picked.uri, &path, &work).map_err(map_fs_error)?;
            self.remember(key, &picked.uri, &picked.name)?;
            picked.name
        } else {
            let place = self.place(key)?;
            write_uri_from_file(bridge, &place.uri, &path, &work).map_err(map_fs_error)?;
            place.name
        };
        let (file, copy) = self.fresh("open")?;
        fs::rename(&path, copy).map_err(failed)?;
        Ok(NoteCopy {
            key: key.to_owned(),
            name,
            file,
            size,
        })
    }

    /// Hands a finished note file to another app under `name`. The document stays as it is.
    pub fn share(&self, build: &str, name: &str) -> MobileResult<()> {
        self.end_of(build)?.sync_all().map_err(failed)?;
        let bridge = self.service.bridge();
        let dirs = bridge.native_dirs().map_err(|_| refused("mobile.voice.disk"))?;
        let dir = dirs
            .share_temp_dir
            .join(format!("voice-{}", uuid::Uuid::new_v4()));
        fs::create_dir_all(&dir).map_err(failed)?;
        let name = Path::new(name)
            .file_name()
            .and_then(|name| name.to_str())
            .unwrap_or("voice.voicenote");
        let copy = dir.join(name);
        fs::rename(self.inside(build)?, &copy).map_err(failed)?;
        // Subtitles are no document of the app's.
        let mime = MobileDocFormat::from_known_name(name)
            .map_or("application/x-subrip", MobileDocFormat::mime);
        bridge
            .share_file_from_path(&copy, name, mime)
            .map_err(map_fs_error)
    }

    /// The session goes on in the new document.
    pub fn saved_as(&self, session_id: &str, key: &str) -> MobileResult<MobileDocSession> {
        let picked = self.picked.lock().unwrap().remove(key);
        let picked = picked.ok_or_else(|| refused("mobile.voice.gone"))?;
        self.service.saved_as(session_id, picked)
    }
}

fn part(path: &Path, at: u64, length: u64) -> io::Result<io::Take<File>> {
    let mut file = File::open(path)?;
    let size = file.metadata()?.len();
    if at.checked_add(length).is_none_or(|end| end > size) {
        return Err(io::ErrorKind::UnexpectedEof.into());
    }
    file.seek(SeekFrom::Start(at))?;
    Ok(file.take(length))
}

fn through(mut from: impl Read, mut to: impl Write) -> MobileResult<u32> {
    let mut crc = Crc::new();
    let mut some = vec![0; 1 << 16];
    loop {
        let n = from.read(&mut some).map_err(failed)?;
        if n == 0 {
            break;
        }
        crc.update(&some[..n]);
        to.write_all(&some[..n]).map_err(failed)?;
    }
    Ok(crc.sum())
}

fn same_bytes(a: &Path, b: &Path) -> io::Result<bool> {
    if fs::metadata(a)?.len() != fs::metadata(b)?.len() {
        return Ok(false);
    }
    let (mut a, mut b) = (File::open(a)?, File::open(b)?);
    let (mut x, mut y) = (vec![0; 1 << 16], vec![0; 1 << 16]);
    loop {
        let n = a.read(&mut x)?;
        if n == 0 {
            return Ok(true);
        }
        b.read_exact(&mut y[..n])?;
        if x[..n] != y[..n] {
            return Ok(false);
        }
    }
}
