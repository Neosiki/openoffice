import type { en } from './en'

export const zhTW = {
  title: '變更共用內容',
  lead: '只變更勾選的項目。文件要等你統一後才會改變。',
  isNew: '新增：',
  becomes: '改為',
  from: 'AI 讀取自 {file}',
  changedSince: '提出建議之後，目前的值有了變動。',
  goneSince: '提出建議之後，它已從共用內容中移除。勾選後會重新新增。',
  apply: '變更並檢視待統一的位置',
  add: '加入共用內容',
  dismiss: '忽略',

  applied: '已採用',
  dismissed: '已忽略',
  leftOut: '未採用',
  tickedOnly: '只採用了勾選的項目。',
  unknown: '這項建議只能在提出它的電腦上檢視。',
} satisfies Record<keyof typeof en, string>
