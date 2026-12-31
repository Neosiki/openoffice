/**
 * The models that hear: one that tells voices apart, and one that writes down
 * speech for every few languages. They are not in the installer: the app fetches
 * what it needs when the person first has something written down and agrees. Each is
 * pinned by the commit it is in and by its hash; what does not hash to it is
 * never used.
 */

export interface SpeechModel {
  file: string
  url: string
  /** Asked when `url` does not answer: a copy of the same file on GitHub. Empty: there is none. */
  mirror: string
  bytes: number
  sha256: string
}

/** What is said, in the languages of one file: TinyASR (Apache-2.0). */
export interface TranscribeModel extends SpeechModel {
  languages: readonly string[]
}

const COMMITS = {
  huggingFace: '0b8ad96c026b90e3d47e20fa2b3d7b0c87a68239',
  gitHub: 'c2e03f26442ab2e4b9e14c3919a85eede2f86d84',
}

/** `isOnGitHub`: the very same file lies there too. Some are packed again there, to another hash. */
function pack(
  name: string,
  languages: string,
  bytes: number,
  isOnGitHub: boolean,
  sha256: string,
): TranscribeModel {
  const file = `${name}.tzf.gz`
  return {
    file: `tinyasr-${file}`,
    url: `https://huggingface.co/TelegramMessenger/TinyASR/resolve/${COMMITS.huggingFace}/models/${file}`,
    mirror: isOnGitHub
      ? `https://raw.githubusercontent.com/dkaraush/tinyasr/${COMMITS.gitHub}/models/${file}`
      : '',
    bytes,
    sha256,
    languages: languages.split(' '),
  }
}

export const TRANSCRIBE_MODELS: readonly TranscribeModel[] = [
  pack(
    'ar',
    'ar',
    31288180,
    false,
    'ab77dcb6a17fd2b4b0d0ecf1534f6b1147ab28dbabcd6e5a4c4340bdd5eeb4e3',
  ),
  pack(
    'el',
    'el',
    35845004,
    true,
    'd3f8672c1908d2bcc34c92ee33b32ea89deea0c0e94559b923d5b4a7f3cc2361',
  ),
  pack(
    'en-es-it-pt',
    'en es it pt',
    32201841,
    true,
    '7f2dcfcf16abd076769291aff538afa48ae08697c1ec69b90c7b9896f28b2e20',
  ),
  pack(
    'en-ru-uk',
    'ru',
    33400935,
    true,
    '5215d4e6c90b9c119f1267862d83833ba5b6ea9c28c5df4ebefe4265e26f2f53',
  ),
  pack(
    'fr-de',
    'fr de',
    32274593,
    true,
    'bad824503ae2250abab9004e36e863746e540209e01200a2294314e185a6b226',
  ),
  pack(
    'he',
    'he',
    37799563,
    true,
    'dcda824d137c690816796803af6dfccaab82beb3a1d9387e446803b12aa2d365',
  ),
  pack(
    'hi-mr-ur',
    'hi',
    31845582,
    false,
    'e3e961db0dfb0fc7508b70015280a1e7aae97d5a458840ca08b7d475e59a94ed',
  ),
  pack(
    'id-ms',
    'id ms',
    31307736,
    false,
    '5f4dc3a9a59b4ffbac3dfcef3cbd487c1859cb3967f38c1400e7a85230ae7eac',
  ),
  pack(
    'ja',
    'ja',
    38764152,
    true,
    'a45ae9ceefd835f445129186d305162ee40a2c7603b2c8bd762e4a51cbb303d7',
  ),
  pack(
    'ko',
    'ko',
    37771646,
    true,
    '90628502ceb88b0d06f7d47a0d01f2a2c5be7ff5df940050c8a58837396a24f0',
  ),
  pack(
    'nl-sv-no-da-is-af',
    'nl',
    38278216,
    true,
    'f3953e13b986071c11fc333ae6d9ca973fc0a67e9364fb5203e4ac7082e8d234',
  ),
  pack(
    'pl-cs-sk',
    'pl cs',
    31813763,
    false,
    '66ecf9a7b787e9dc77e8b1eb56357e38f309101ea8c531825b34961f8da891fd',
  ),
  pack(
    'th-lo',
    'th',
    36804870,
    false,
    '0293cfe94a3a344c308365e348570427d6436f7bcc737da961d69eedc4c2b7d8',
  ),
  pack(
    'tr-az',
    'tr',
    31313496,
    false,
    '8c24de3262e4615cb0734a32be7ebf9e48eaddf60d9a9bfd4f95d16bb0691a78',
  ),
  pack(
    'vi',
    'vi',
    36794068,
    false,
    '57435cb0ccc03aabd571b15fe550dcb5474f7abc75d4e7f541aaa7d5cf6d25fe',
  ),
  pack(
    'zh',
    'zh zh-Hant',
    37248428,
    false,
    '533cd1ccf30fc6f4e0308dfa81f80f0323bacc51a927c1850a24e7a8e176bb59',
  ),
]

/** Nemotron 3 Diarization (OpenMDW-1.1): who speaks when. */
export const DIARIZE_MODEL: SpeechModel = {
  file: 'Nemotron-3-Diarization-Q8_0.gguf',
  url: 'https://huggingface.co/handy-computer/Nemotron-3-Diarization-gguf/resolve/dfb4385f5adcd8a108821404b787dbf3835b4590/Nemotron-3-Diarization-Q8_0.gguf',
  mirror:
    'https://github.com/pblsketch/ieumoffice-models/releases/download/voice-models-1/Nemotron-3-Diarization-Q8_0.gguf',
  bytes: 108664384,
  sha256: '8bb6dbb3de10c94f2b413e83e0219f6a7c4a86e3a9be3074e2b46e17b9770028',
}

export const SPEECH_MODELS: readonly SpeechModel[] = [...TRANSCRIBE_MODELS, DIARIZE_MODEL]

/** Models of earlier versions of the app. Nothing uses them; they go with the others. */
export const FORMER_MODELS: readonly SpeechModel[] = [
  {
    file: 'cohere-transcribe-2.0-nano-Q5_K_M.gguf',
    url: '',
    mirror: '',
    bytes: 385788960,
    sha256: 'b4777c482d026ef4f9b9df26692e41abf0a214cf4324ebbee86756e97c16286f',
  },
]

/** Every language something can be written down in, by its code. */
export const SPEECH_LANGUAGES: readonly string[] = TRANSCRIBE_MODELS.flatMap(
  ({ languages }) => languages,
).sort()

/**
 * The model's code for a language of the app or a note ('en-GB' is 'en', 'zh-TW' is
 * 'zh-Hant'), or null when no model knows it and for 'auto'.
 */
export function speechLanguage(code: string): string | null {
  if (/^zh[-_](tw|hk|mo|hant)/i.test(code)) return 'zh-Hant'
  const base = code.toLowerCase().split(/[-_]/)[0]
  return SPEECH_LANGUAGES.find((known) => known === base) ?? null
}

/** The model for one of `SPEECH_LANGUAGES`. */
export function transcribeModel(language: string): TranscribeModel {
  const model = TRANSCRIBE_MODELS.find(({ languages }) => languages.includes(language))
  if (!model) throw new RangeError(`no model knows ${language}`)
  return model
}
