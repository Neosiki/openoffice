import { adjustFollowingParticle } from '@genoffice/agent-core/pseudonym-vault'

const PARTICLES: Record<string, string> = {
  '은(는)': '은',
  '을(를)': '을',
  '이(가)': '이',
  '과(와)': '과',
  '(으)로': '으로',
}

/** The Korean particle that follows the sound of the word before it */
export const withParticles = (text: string): string =>
  text.replace(
    /(\S+?)(은\(는\)|을\(를\)|이\(가\)|과\(와\)|\(으\)로)/g,
    (_all, word: string, both: string) => word + adjustFollowingParticle(word, PARTICLES[both]!),
  )
