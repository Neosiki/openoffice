/** An open note (`packages/voice-note/src/doc`) with its files on this computer. */
import { NoteDoc as SharedNoteDoc, type NoteHost, type NoteKey } from '@genoffice/voice-note'
import type { SpeechErrorCode } from '@genoffice/speech'
import { hearer, noteFiles, soundTool, type SpeechForNotes } from './on-disk'
import type { VoiceTool } from './voice-tool'
import { SOUND_FOR_ENGINE, type WorkFolders } from './work-folders'

type Shared = NoteHost<SpeechErrorCode>

export interface DocHost extends Pick<Shared, 'isLive'> {
  folders: WorkFolders
  tool: VoiceTool
  speech: SpeechForNotes
  /**
   * An opened sound file as the engine can read it. What was recorded needs no
   * such step. `scratch` is where a decoded copy may lie; it goes with the folder.
   */
  soundForEngine(
    sound: Parameters<Shared['soundForEngine']>[0],
    scratch: string,
  ): ReturnType<Shared['soundForEngine']>
}

export class NoteDoc extends SharedNoteDoc<SpeechErrorCode> {
  static open(host: DocHost, key: NoteKey): Promise<NoteDoc> {
    const { folders, tool, speech } = host
    return new NoteDoc({
      folders,
      files: noteFiles(folders),
      tool: soundTool(folders, tool),
      hearer: hearer(speech, tool),
      isLive: (folder) => host.isLive(folder),
      soundForEngine: (sound, folder) =>
        host.soundForEngine(sound, folders.file(folder, SOUND_FOR_ENGINE)),
    }).load(key)
  }
}
