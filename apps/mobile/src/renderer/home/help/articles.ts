// The short how-to articles of Settings > Help (track T6, spec 3.11), in the order shown.
import { hasVoiceNotes } from '../../editors/voice/released'
import type { MobileStringKey } from '../../i18n'

export type HelpArticleId =
  | 'open'
  | 'edit'
  | 'recovery'
  | 'share'
  | 'flow'
  | 'study'
  | 'ink'
  | 'scanText'
  | 'ai'
  | 'voice'
  | 'drive'

export interface HelpArticle {
  readonly id: HelpArticleId
  readonly titleKey: MobileStringKey
  /** One string key per paragraph. */
  readonly bodyKeys: readonly MobileStringKey[]
}

/** Only where Google Drive is (`readDriveState`). */
export const DRIVE_ARTICLE: HelpArticle = {
  id: 'drive',
  titleKey: 'driveTitle',
  bodyKeys: ['driveHelp1', 'driveHelp2', 'driveHelp3', 'driveHelp4'],
}

export const HELP_ARTICLES: readonly HelpArticle[] = [
  {
    id: 'open',
    titleKey: 'homeHelpOpenTitle',
    bodyKeys: ['homeHelpOpenBody1', 'homeHelpOpenBody2', 'homeHelpOpenBody3', 'homeHelpOpenBody4'],
  },
  {
    id: 'edit',
    titleKey: 'homeHelpEditTitle',
    bodyKeys: ['homeHelpEditBody1', 'homeHelpEditBody2', 'homeHelpEditBody3', 'homeHelpEditBody4'],
  },
  {
    id: 'recovery',
    titleKey: 'homeHelpRecoveryTitle',
    bodyKeys: [
      'homeHelpRecoveryBody1',
      'homeHelpRecoveryBody2',
      'homeHelpRecoveryBody3',
      'homeHelpRecoveryBody4',
    ],
  },
  {
    id: 'share',
    titleKey: 'homeHelpShareTitle',
    bodyKeys: ['homeHelpShareBody1', 'homeHelpShareBody2', 'homeHelpShareBody3'],
  },
  {
    id: 'flow',
    titleKey: 'homeHelpFlowTitle',
    bodyKeys: ['homeHelpFlowBody1', 'homeHelpFlowBody2', 'homeHelpFlowBody3'],
  },
  {
    id: 'study',
    titleKey: 'homeHelpStudyTitle',
    bodyKeys: [
      'homeHelpStudyBody1',
      'homeHelpStudyBody2',
      // beside the pages, on wide windows
      'homeHelpStudyBody11',
      'homeHelpStudyBody3',
      'homeHelpStudyBody4',
      'homeHelpStudyBody5',
      'homeHelpStudyBody6',
      // recording comes with the voice notes
      ...(hasVoiceNotes ? (['homeHelpStudyBody7', 'homeHelpStudyBody8'] as const) : []),
      'homeHelpStudyBody9',
      'homeHelpStudyBody10',
    ],
  },
  {
    id: 'ink',
    titleKey: 'homeHelpInkTitle',
    bodyKeys: [
      'homeHelpInkBody1',
      'homeHelpInkBody2',
      'homeHelpInkBody3',
      'homeHelpInkBody4',
      'homeHelpInkBody5',
      'homeHelpInkBody6',
      'homeHelpInkBody7',
      'homeHelpInkBody15',
      'homeHelpInkBody8',
      'homeHelpInkBody9',
      'homeHelpInkBody10',
      'homeHelpInkBody11',
      'homeHelpInkBody12',
      'homeHelpInkBody14',
      'homeHelpInkBody13',
    ],
  },
  {
    id: 'scanText',
    titleKey: 'homeHelpScanTextTitle',
    bodyKeys: [
      'homeHelpScanTextBody1',
      'homeHelpScanTextBody2',
      'homeHelpScanTextBody3',
      'homeHelpScanTextBody4',
    ],
  },
  {
    id: 'ai',
    titleKey: 'homeHelpAiTitle',
    bodyKeys: ['homeHelpAiBody1', 'homeHelpAiBody2', 'homeHelpAiBody3'],
  },
  ...(hasVoiceNotes
    ? [
        {
          id: 'voice',
          titleKey: 'voiceKindLabel',
          bodyKeys: ['voiceHelp1', 'voiceHelp2', 'voiceHelp3', 'voiceHelp4', 'voiceHelp5'],
        } as const,
      ]
    : []),
]
