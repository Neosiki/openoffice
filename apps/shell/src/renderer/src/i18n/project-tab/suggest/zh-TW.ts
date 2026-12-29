import type { en } from './en'

export const zhTW = {
  title: '文件中重複出現的值',
  titleCount: '文件中重複出現的值：{count}',
  lead: '加入共用內容後，修改其中一個，應用程式就會找出各文件中需要統一的位置。這些值是在這台電腦上找到的。',
  reading: '正在查看文件…',
  none: '沒有其他在多份文件中重複出現的值。',
  take: '加入「{name}」',
  name: '{value} 的名稱',
  used: '{documents} 份文件，{places} 處',
  link: '與 {file} 的「{label}」相同。建立連結後，該儲存格變動時應用程式會通知你。',
  dismiss: '不再顯示',
  dismissed: '「{name}」不會再顯示。',
  more: '再顯示 {count} 個',
  textHint: '地點之類的文字內容可以自行新增。',
  cancel: '取消',
  add: '新增 {count} 個',
} satisfies Record<keyof typeof en, string>
