import type { en } from './en'

export const zhTW = {
  changed: '你把「{name}」改成了 {value}。',
  changedMore: '你把「{name}」改成了 {value}，另外還改了 {count} 個值。',
  left: '「{project}」的另外 {documents} 份文件中還有 {places} 處舊內容。',
  linkDiffers: '它與 {file} 的「{label}」不同。',
  linkDiffersFile: '它與 {file} 中的不同。',
  align: '檢視待統一的位置',
  keep: '僅此文件不同',
  openFile: '開啟 {file}',
  close: '關閉',
  line: '此文件中變更的共用內容',
  reach: '按 {key} 可前往此提示。',
} satisfies Record<keyof typeof en, string>
