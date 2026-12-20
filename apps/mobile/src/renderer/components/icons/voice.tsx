// Icons of the voice notes: the set of the approved mock-up, on the 24-unit grid of SvgIcon.
import fileVoiceSvg from '../../editors/voice/assets/file-voice.svg'
import { SvgIcon, type IconProps } from './svgIcon'
import type { DocTypeIconMap } from './types'

export const voiceDocTypeIcons: DocTypeIconMap = {
  voicenote: fileVoiceSvg,
}

export function IconVoiceMic(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <path d="M12 3.5a3 3 0 0 1 3 3v5a3 3 0 0 1-6 0v-5a3 3 0 0 1 3-3z" />
      <path d="M6 11a6 6 0 0 0 12 0M12 17v3.5" />
    </SvgIcon>
  )
}

export function IconVoicePause(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <path d="M8.5 5.5v13M15.5 5.5v13" />
    </SvgIcon>
  )
}

export function IconVoiceStop(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <path d="M7 7h10v10H7z" />
    </SvgIcon>
  )
}

export function IconVoiceFlag(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <path d="M6.5 20.5v-17M6.5 4.5h11l-2.5 4 2.5 4h-11" />
    </SvgIcon>
  )
}

export function IconVoiceTrash(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <path d="M4.5 6.5h15M9.5 6.5V4h5v2.5M6.5 6.5l1 13.5h9l1-13.5" />
    </SvgIcon>
  )
}
