import type { en } from './en'

export const ja = {
  title: 'プロジェクトの会話',
  open: 'プロジェクトの会話を開く',
  collapse: 'プロジェクトの会話をたたむ',
  folderGone:
    'プロジェクトのフォルダーが見つからないため、送信しませんでした。移動した場合は、設定で新しい場所を選んでください。',
} satisfies Record<keyof typeof en, string>
