//! The models of a computer (`packages/speech/src/models.ts`): one that tells voices
//! apart, and one that writes down speech for every few languages. A phone fetches
//! those of the languages it is asked for. Each is pinned by the commit it is in and
//! by its hash. The platform side fetches them into `<file>.part` and goes on there
//! after a break; what does not hash to the pinned value is never used.

use std::fs::{self, File};
use std::io::{self, Read};
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard, PoisonError};

use serde_json::{Value, json};
use sha2::{Digest, Sha256};

pub struct Model {
    pub file: &'static str,
    url: &'static str,
    /// A copy, asked when the first place does not answer. Empty: there is none.
    mirror: &'static str,
    pub bytes: u64,
    pub sha256: &'static str,
    /// What it writes down. Empty: it does something else.
    pub languages: &'static [&'static str],
}

/// Who speaks when: Nemotron 3 Diarization (OpenMDW-1.1).
pub const DIARIZE: Model = Model {
    file: "Nemotron-3-Diarization-Q8_0.gguf",
    url: "https://huggingface.co/handy-computer/Nemotron-3-Diarization-gguf/resolve/dfb4385f5adcd8a108821404b787dbf3835b4590/Nemotron-3-Diarization-Q8_0.gguf",
    mirror: "https://github.com/pblsketch/ieumoffice-models/releases/download/voice-models-1/Nemotron-3-Diarization-Q8_0.gguf",
    bytes: 108_664_384,
    sha256: "8bb6dbb3de10c94f2b413e83e0219f6a7c4a86e3a9be3074e2b46e17b9770028",
    languages: &[],
};

/// What is said, in the languages of one file: TinyASR (Apache-2.0).
macro_rules! pack {
    (mirrored $name:literal, $languages:expr, $bytes:literal, $sha256:literal) => {
        pack!(@
            $name,
            concat!(
                "https://raw.githubusercontent.com/dkaraush/tinyasr/c2e03f26442ab2e4b9e14c3919a85eede2f86d84/models/",
                $name,
                ".tzf.gz"
            ),
            $languages,
            $bytes,
            $sha256
        )
    };
    (@ $name:literal, $mirror:expr, $languages:expr, $bytes:literal, $sha256:literal) => {
        Model {
            file: concat!("tinyasr-", $name, ".tzf.gz"),
            url: concat!(
                "https://huggingface.co/TelegramMessenger/TinyASR/resolve/0b8ad96c026b90e3d47e20fa2b3d7b0c87a68239/models/",
                $name,
                ".tzf.gz"
            ),
            mirror: $mirror,
            bytes: $bytes,
            sha256: $sha256,
            languages: &$languages,
        }
    };
    ($name:literal, $languages:expr, $bytes:literal, $sha256:literal) => {
        pack!(@ $name, "", $languages, $bytes, $sha256)
    };
}

#[rustfmt::skip]
pub const TRANSCRIBE: [Model; 16] = [
    pack!("ar", ["ar"], 31_288_180, "ab77dcb6a17fd2b4b0d0ecf1534f6b1147ab28dbabcd6e5a4c4340bdd5eeb4e3"),
    pack!(mirrored "el", ["el"], 35_845_004, "d3f8672c1908d2bcc34c92ee33b32ea89deea0c0e94559b923d5b4a7f3cc2361"),
    pack!(mirrored "en-es-it-pt", ["en", "es", "it", "pt"], 32_201_841, "7f2dcfcf16abd076769291aff538afa48ae08697c1ec69b90c7b9896f28b2e20"),
    pack!(mirrored "en-ru-uk", ["ru"], 33_400_935, "5215d4e6c90b9c119f1267862d83833ba5b6ea9c28c5df4ebefe4265e26f2f53"),
    pack!(mirrored "fr-de", ["fr", "de"], 32_274_593, "bad824503ae2250abab9004e36e863746e540209e01200a2294314e185a6b226"),
    pack!(mirrored "he", ["he"], 37_799_563, "dcda824d137c690816796803af6dfccaab82beb3a1d9387e446803b12aa2d365"),
    pack!("hi-mr-ur", ["hi"], 31_845_582, "e3e961db0dfb0fc7508b70015280a1e7aae97d5a458840ca08b7d475e59a94ed"),
    pack!("id-ms", ["id", "ms"], 31_307_736, "5f4dc3a9a59b4ffbac3dfcef3cbd487c1859cb3967f38c1400e7a85230ae7eac"),
    pack!(mirrored "ja", ["ja"], 38_764_152, "a45ae9ceefd835f445129186d305162ee40a2c7603b2c8bd762e4a51cbb303d7"),
    pack!(mirrored "ko", ["ko"], 37_771_646, "90628502ceb88b0d06f7d47a0d01f2a2c5be7ff5df940050c8a58837396a24f0"),
    pack!(mirrored "nl-sv-no-da-is-af", ["nl"], 38_278_216, "f3953e13b986071c11fc333ae6d9ca973fc0a67e9364fb5203e4ac7082e8d234"),
    pack!("pl-cs-sk", ["pl", "cs"], 31_813_763, "66ecf9a7b787e9dc77e8b1eb56357e38f309101ea8c531825b34961f8da891fd"),
    pack!("th-lo", ["th"], 36_804_870, "0293cfe94a3a344c308365e348570427d6436f7bcc737da961d69eedc4c2b7d8"),
    pack!("tr-az", ["tr"], 31_313_496, "8c24de3262e4615cb0734a32be7ebf9e48eaddf60d9a9bfd4f95d16bb0691a78"),
    pack!("vi", ["vi"], 36_794_068, "57435cb0ccc03aabd571b15fe550dcb5474f7abc75d4e7f541aaa7d5cf6d25fe"),
    pack!("zh", ["zh", "zh-Hant"], 37_248_428, "533cd1ccf30fc6f4e0308dfa81f80f0323bacc51a927c1850a24e7a8e176bb59"),
];

/// Files of earlier versions of the app (1.0.8 to 1.0.9). Nothing uses them: they go when a model
/// that writes down speech has come, or with all the others.
const FORMER: [&str; 3] = [
    "cohere-transcribe-2.0-nano-Q8_0.gguf",
    "cohere-transcribe-2.0-nano-Q5_K_M.gguf",
    "silero-vad-v6.2-F32.gguf",
];

fn all() -> impl Iterator<Item = &'static Model> {
    std::iter::once(&DIARIZE).chain(&TRANSCRIBE)
}

/// The model's code for a language of the app or a note (`en-GB` is `en`, `zh-TW` is `zh-Hant`), or
/// `None` when no model knows it and for `auto`.
pub fn language(code: &str) -> Option<&'static str> {
    let code = code.to_lowercase().replace('_', "-");
    let (base, place) = code.split_once('-').unwrap_or((&code, ""));
    let traditional = ["tw", "hk", "mo", "hant"]
        .iter()
        .any(|p| place.starts_with(p));
    let base = if base == "zh" && traditional {
        "zh-Hant"
    } else {
        base
    };
    let mut known = TRANSCRIBE.iter().flat_map(|model| model.languages);
    known.find(|language| **language == base).copied()
}

/// The model that writes down this language, by the code [`language`] gives.
pub fn transcribe(language: &str) -> Option<&'static Model> {
    TRANSCRIBE
        .iter()
        .find(|model| model.languages.contains(&language))
}

fn size(path: &Path) -> Option<u64> {
    fs::metadata(path)
        .ok()
        .filter(fs::Metadata::is_file)
        .map(|m| m.len())
}

/// What became of a fetched file, and what to do next. The phones get the number.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[repr(i32)]
pub enum Accepted {
    Taken = 0,
    /// It was not the right one, and is gone: the next place is asked.
    Next = 1,
    /// It was the right one, and could not be put in its place: the disk.
    Unwritten = 2,
    /// It was not the right one, and had gone on from bytes that were there before. Those may be
    /// another place's, or wrong themselves: the same place once more, from nothing.
    Again = 3,
    /// It came wrong twice: nothing more is asked.
    Damaged = 4,
}

/// How many times a model came wrong, as on a computer: for each model.
const TRIES: u32 = 2;

#[derive(Default)]
struct Tally {
    file: &'static str,
    wrong: u32,
    again: bool,
}

pub struct Models {
    folder: PathBuf,
    tally: Mutex<Tally>,
    /// For the languages of the notes that wait for them, the newest last.
    wanted: Mutex<Vec<&'static Model>>,
}

impl Models {
    pub fn new(voice: &Path) -> Self {
        Self {
            folder: voice.join("models"),
            tally: Mutex::default(),
            wanted: Mutex::default(),
        }
    }

    /// The file, if it is there. It was checked when it came.
    pub fn find(&self, model: &Model) -> Option<PathBuf> {
        let path = self.folder.join(model.file);
        (size(&path) == Some(model.bytes)).then_some(path)
    }

    fn part(&self, model: &Model) -> PathBuf {
        self.folder.join(format!("{}.part", model.file))
    }

    fn wanted(&self) -> MutexGuard<'_, Vec<&'static Model>> {
        self.wanted.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// Whether a note in this language can be written down. Where a model is missing, it is one of
    /// those that [`Models::state`] names from now on.
    pub fn are_ready_for(&self, model: &'static Model) -> bool {
        let mut wanted = self.wanted();
        wanted.retain(|other| other.file != model.file);
        let ready = self.find(&DIARIZE).is_some() && self.find(model).is_some();
        if !ready {
            wanted.push(model);
        }
        ready
    }

    /// What a note in this language says about the models it is written down with.
    pub fn names(transcribe: &Model) -> Value {
        let name = |m: &Model| json!({ "file": m.file, "sha256": m.sha256 });
        json!({ "transcribe": name(transcribe), "diarize": name(&DIARIZE) })
    }

    /// How much of a model is there, also in part.
    fn have(&self, model: &Model) -> u64 {
        if self.find(model).is_some() {
            return model.bytes;
        }
        let part = self.part(model);
        let begun = size(&part).unwrap_or(0);
        if begun > model.bytes {
            let _ = fs::remove_file(&part);
            return 0;
        }
        begun
    }

    /// `{ready, bytes, have, missing: [{url, mirror, part, file, bytes, have}], voices: {bytes, have},
    /// words: [{languages, bytes, have}], kept}`. What comes before `voices` is about the models that
    /// notes wait for. `mirror` is asked only when `url` does not answer, and is empty where there is
    /// none. `kept`: what all of the files take. Makes the folder `part` lies in.
    pub fn state(&self) -> Value {
        let _ = fs::create_dir_all(&self.folder);
        let mut needed = vec![&DIARIZE];
        needed.extend(self.wanted().iter());
        let (mut bytes, mut have) = (0, 0);
        let mut missing = Vec::new();
        for model in needed {
            let begun = self.have(model);
            bytes += model.bytes;
            have += begun;
            if self.find(model).is_none() {
                missing.push(json!({
                    "url": model.url,
                    "mirror": model.mirror,
                    "part": self.part(model),
                    "file": model.file,
                    "bytes": model.bytes,
                    "have": begun,
                }));
            }
        }
        let words = TRANSCRIBE
            .iter()
            .map(|m| json!({ "languages": m.languages, "bytes": m.bytes, "have": self.have(m) }));
        let kept: u64 = self.files().iter().filter_map(|path| size(path)).sum();
        json!({
            "ready": missing.is_empty(), "bytes": bytes, "have": have, "missing": missing,
            "voices": { "bytes": DIARIZE.bytes, "have": self.have(&DIARIZE) },
            "words": words.collect::<Vec<_>>(),
            "kept": kept,
        })
    }

    /// Every file there can be, whole and in part.
    fn files(&self) -> Vec<PathBuf> {
        let names = all().map(|model| model.file).chain(FORMER);
        names
            .flat_map(|name| [name.to_owned(), format!("{name}.part")])
            .map(|name| self.folder.join(name))
            .collect()
    }

    /// A download begins: what came wrong before counts no more, as each time on a computer.
    pub fn begin(&self) {
        *self.tally.lock().unwrap_or_else(PoisonError::into_inner) = Tally::default();
        // A note that was given up since is not waited for: only the one this is for.
        let mut wanted = self.wanted();
        let before = wanted.len().saturating_sub(1);
        wanted.drain(..before);
    }

    /// Takes a fetched file into use. `went_on`: what is there went on from bytes that were there
    /// before this was fetched.
    pub fn accept(&self, file: &str, went_on: bool) -> Accepted {
        let Some(model) = all().find(|m| m.file == file) else {
            return Accepted::Damaged;
        };
        let Some(right) = self.check(model) else {
            return Accepted::Unwritten;
        };
        let mut tally = self.tally.lock().unwrap_or_else(PoisonError::into_inner);
        if tally.file != model.file {
            *tally = Tally {
                file: model.file,
                ..Tally::default()
            };
        }
        if right {
            *tally = Tally::default();
            if !model.languages.is_empty() {
                self.drop_former();
            }
            Accepted::Taken
        } else if went_on && !tally.again {
            tally.again = true;
            Accepted::Again
        } else {
            tally.wrong += 1;
            if tally.wrong >= TRIES {
                // Asked again later, it begins anew.
                *tally = Tally::default();
                Accepted::Damaged
            } else {
                Accepted::Next
            }
        }
    }

    fn drop_former(&self) {
        for name in FORMER {
            let _ = fs::remove_file(self.folder.join(name));
            let _ = fs::remove_file(self.folder.join(format!("{name}.part")));
        }
    }

    /// Whether it was the right one: it is in its place then. A wrong one is gone. `None`: right,
    /// and the disk would not take it.
    fn check(&self, model: &Model) -> Option<bool> {
        let part = self.part(model);
        let right = size(&part) == Some(model.bytes)
            && hash(&part).is_ok_and(|found| found == model.sha256);
        if !right {
            let _ = fs::remove_file(&part);
            return Some(false);
        }
        fs::rename(&part, self.folder.join(model.file))
            .ok()
            .map(|()| true)
    }

    /// Looks again at a model the engine would not take. One that went bad is deleted, so that it is
    /// fetched again. `true`: it was bad.
    pub fn drop_damaged(&self, model: &Model) -> bool {
        let path = self.folder.join(model.file);
        let bad = hash(&path).is_ok_and(|found| found != model.sha256);
        bad && fs::remove_file(&path).is_ok()
    }

    /// Deletes all of it, also what is only half there.
    pub fn remove(&self) -> bool {
        self.wanted().clear();
        let mut gone = true;
        for path in self.files() {
            gone &= !path.exists() || fs::remove_file(path).is_ok();
        }
        gone
    }
}

fn hash(path: &Path) -> io::Result<String> {
    let mut file = File::open(path)?;
    let mut hash = Sha256::new();
    let mut bytes = vec![0; 1 << 20];
    loop {
        let n = file.read(&mut bytes)?;
        if n == 0 {
            break;
        }
        hash.update(&bytes[..n]);
    }
    Ok(hash.finalize().iter().map(|b| format!("{b:02x}")).collect())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_models_are_those_of_the_computer() {
        let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../../../../..");
        let computer = fs::read_to_string(root.join("packages/speech/src/models.ts")).unwrap();
        for pin in [
            DIARIZE.url,
            DIARIZE.mirror,
            DIARIZE.sha256,
            &format!("bytes: {},", DIARIZE.bytes),
        ] {
            assert!(computer.contains(pin), "{pin}");
        }
        let rows = computer.split("  pack(\n").skip(1);
        let rows: Vec<String> = rows
            .map(|row| {
                row.split("),")
                    .next()
                    .unwrap()
                    .replace(char::is_whitespace, "")
            })
            .collect();
        assert_eq!(rows.len(), TRANSCRIBE.len());
        for (model, row) in TRANSCRIBE.iter().zip(rows) {
            let name = model.file.trim_start_matches("tinyasr-");
            let expected = format!(
                "'{}','{}',{},{},'{}',",
                name.trim_end_matches(".tzf.gz"),
                model.languages.concat(),
                model.bytes,
                !model.mirror.is_empty(),
                model.sha256
            );
            assert_eq!(row, expected);
            for url in [model.url, model.mirror]
                .iter()
                .filter(|url| !url.is_empty())
            {
                assert!(url.ends_with(&format!("/models/{name}")));
                let commit = url.split('/').find(|part| part.len() == 40).unwrap();
                assert!(computer.contains(commit));
            }
        }
    }

    fn put(path: &Path, bytes: u64) {
        File::create(path).unwrap().set_len(bytes).unwrap();
    }

    #[test]
    fn a_phone_fetches_the_languages_that_notes_wait_for() {
        let dir = tempfile::tempdir().unwrap();
        let models = Models::new(dir.path());
        let missing = || {
            let state = models.state();
            let files = state["missing"].as_array().unwrap().iter();
            let files: Vec<String> = files
                .map(|m| m["file"].as_str().unwrap().to_owned())
                .collect();
            (files, state["bytes"].as_u64().unwrap())
        };
        let of = |code: &str| transcribe(code).unwrap();
        let (ko, ja) = (of("ko"), of("ja"));
        assert_eq!(missing(), (vec![DIARIZE.file.to_owned()], DIARIZE.bytes));
        assert!(!models.are_ready_for(ko));
        assert!(!models.are_ready_for(ko));
        models.begin();
        let (files, bytes) = missing();
        assert_eq!(files, [DIARIZE.file, ko.file]);
        assert_eq!(bytes, DIARIZE.bytes + ko.bytes);

        // Another note comes while they are fetched.
        assert!(!models.are_ready_for(ja));
        assert_eq!(missing().0, [DIARIZE.file, ko.file, ja.file]);
        put(&models.folder.join(DIARIZE.file), DIARIZE.bytes);
        put(&models.folder.join(ko.file), ko.bytes);
        assert_eq!(missing().0, [ja.file]);
        assert!(models.are_ready_for(ko));
        // That one was given up. The next download is not for it.
        assert!(!models.are_ready_for(of("vi")));
        models.begin();
        assert_eq!(missing().0, [of("vi").file]);

        let state = models.state();
        assert_eq!(state["voices"]["have"], DIARIZE.bytes);
        let words = state["words"].as_array().unwrap();
        let own = |code: &str| {
            let has = |m: &&Value| m["languages"].as_array().unwrap().contains(&code.into());
            words.iter().find(has).unwrap()["have"].clone()
        };
        assert_eq!((own("ko"), own("ja")), (ko.bytes.into(), 0.into()));
        assert_eq!(state["kept"], DIARIZE.bytes + ko.bytes);
        assert!(models.remove());
        assert_eq!(models.state()["kept"], 0);
    }

    #[test]
    fn the_models_of_earlier_versions_go_when_a_new_one_has_come() {
        let dir = tempfile::tempdir().unwrap();
        let models = Models::new(dir.path());
        models.state();
        let former = models.folder.join(FORMER[0]);
        let begun = models.folder.join(format!("{}.part", FORMER[1]));
        for path in [&former, &begun] {
            put(path, 5);
        }
        assert_eq!(models.state()["kept"], 10);
        // Not for a wrong one.
        fs::write(models.part(&TRANSCRIBE[0]), "not it").unwrap();
        assert_eq!(models.accept(TRANSCRIBE[0].file, false), Accepted::Next);
        assert!(former.exists());
        models.drop_former();
        assert!(!former.exists() && !begun.exists());
    }

    #[test]
    fn a_language_is_known_by_its_first_part() {
        assert_eq!(language("zh-TW"), Some("zh-Hant"));
        assert_eq!(language("zh"), Some("zh"));
        assert_eq!(language("zh-CN"), Some("zh"));
        assert_eq!(language("KO"), Some("ko"));
        assert_eq!(language("en_GB"), Some("en"));
        assert_eq!(language("auto"), None);
        assert_eq!(language("sw"), None);
        // Each has one model.
        let known: Vec<_> = TRANSCRIBE.iter().flat_map(|m| m.languages).collect();
        assert_eq!(known.len(), 23);
        for code in known {
            assert!(transcribe(language(code).unwrap()).is_some(), "{code}");
        }
    }

    #[test]
    fn says_what_comes_after_a_wrong_file_for_each_model_on_its_own() {
        let dir = tempfile::tempdir().unwrap();
        let models = Models::new(dir.path());
        fs::create_dir_all(&models.folder).unwrap();
        let wrong = |model: &Model, went_on: bool| {
            fs::write(models.part(model), "not it").unwrap();
            let next = models.accept(model.file, went_on);
            assert!(!models.part(model).exists());
            next
        };
        // One wrong of each asks the next place for each, and does not end the second one.
        assert_eq!(wrong(&TRANSCRIBE[9], false), Accepted::Next);
        assert_eq!(wrong(&DIARIZE, false), Accepted::Next);
        assert_eq!(wrong(&DIARIZE, false), Accepted::Damaged);
        // One that went on from bytes there before is fetched again from nothing first, once.
        assert_eq!(wrong(&TRANSCRIBE[0], true), Accepted::Again);
        assert_eq!(wrong(&TRANSCRIBE[0], true), Accepted::Next);
        assert_eq!(wrong(&TRANSCRIBE[0], false), Accepted::Damaged);
        // Asked again, the copy and a fresh start are tried again.
        assert_eq!(wrong(&TRANSCRIBE[0], true), Accepted::Again);
        assert_eq!(wrong(&TRANSCRIBE[0], false), Accepted::Next);
        models.begin();
        assert_eq!(wrong(&TRANSCRIBE[0], false), Accepted::Next);
        assert_eq!(wrong(&TRANSCRIBE[0], false), Accepted::Damaged);
    }

    #[test]
    fn the_right_file_that_the_disk_does_not_take_is_the_disk() {
        let dir = tempfile::tempdir().unwrap();
        let models = Models::new(dir.path());
        let small = Model {
            file: "a",
            url: "",
            mirror: "",
            bytes: 3,
            sha256: "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
            languages: &[],
        };
        fs::create_dir_all(models.folder.join("a").join("in the way")).unwrap();
        fs::write(models.part(&small), "abc").unwrap();
        assert_eq!(models.check(&small), None);
    }

    #[test]
    fn only_the_right_bytes_are_taken() {
        let dir = tempfile::tempdir().unwrap();
        let models = Models::new(dir.path());
        assert_eq!(models.state()["missing"].as_array().unwrap().len(), 1);
        let small = Model {
            file: "a",
            url: "",
            mirror: "",
            bytes: 3,
            sha256: "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
            languages: &[],
        };
        for (bytes, right) in [("abd", false), ("ab", false), ("abc", true)] {
            fs::write(models.part(&small), bytes).unwrap();
            assert_eq!(models.check(&small), Some(right));
            assert!(!models.part(&small).exists());
            assert_eq!(models.find(&small).is_some(), right);
        }
        assert!(!models.drop_damaged(&small));
        fs::write(models.folder.join("a"), "abx").unwrap();
        assert!(models.drop_damaged(&small));
        assert_eq!(models.accept("../a", false), Accepted::Damaged);

        fs::write(models.part(&DIARIZE), "ab").unwrap();
        let state = models.state();
        assert_eq!(state["have"], 2);
        assert_eq!(state["missing"][0]["have"], 2);
        assert!(models.remove());
        assert!(!models.part(&DIARIZE).exists());
    }
}
