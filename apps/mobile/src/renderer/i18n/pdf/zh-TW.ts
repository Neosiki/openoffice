import type { zh } from './zh'
import { zhTW as view } from './parts/view/zh-TW'
import { zhTW as edit } from './parts/edit/zh-TW'
import { zhTW as annot } from './parts/annot/zh-TW'
import { zhTW as draw } from './parts/draw/zh-TW'
import { zhTW as sign } from './parts/sign/zh-TW'
import { zhTW as form } from './parts/form/zh-TW'
import { zhTW as text } from './parts/text/zh-TW'
import { zhTW as pages } from './parts/pages/zh-TW'
import { zhTW as link } from './parts/link/zh-TW'
import { zhTW as redact } from './parts/redact/zh-TW'
import { zhTW as ai } from './parts/ai/zh-TW'
import { zhTW as ink } from './parts/ink/zh-TW'
import { zhTW as inkEraser } from './parts/inkEraser/zh-TW'
import { zhTW as inkLasso } from './parts/inkLasso/zh-TW'
import { zhTW as inkText } from './parts/inkText/zh-TW'
import { zhTW as inkZoom } from './parts/inkZoom/zh-TW'
import { zhTW as inkPages } from './parts/inkPages/zh-TW'
import { zhTW as ocr } from './parts/ocr/zh-TW'
import { zhTW as look } from './parts/look/zh-TW'
import { zhTW as marks } from './parts/marks/zh-TW'
import { zhTW as flow } from './parts/flow/zh-TW'
import { zhTW as aloud } from './parts/aloud/zh-TW'
import { zhTW as convert } from './parts/convert/zh-TW'
import { zhTW as pens } from './parts/pens/zh-TW'
import { zhTW as tape } from './parts/tape/zh-TW'
import { zhTW as picture } from './parts/picture/zh-TW'
import { zhTW as record } from './parts/record/zh-TW'
import { zhTW as words } from './parts/words/zh-TW'

// Each feature of track T2 fills its own part under ./parts; this file only joins them.
export const zhTW = {
  ...view,
  ...edit,
  ...annot,
  ...draw,
  ...sign,
  ...form,
  ...text,
  ...pages,
  ...link,
  ...redact,
  ...ai,
  ...ink,
  ...inkEraser,
  ...inkLasso,
  ...inkText,
  ...inkZoom,
  ...inkPages,
  ...ocr,
  ...look,
  ...marks,
  ...flow,
  ...aloud,
  ...convert,
  ...pens,
  ...tape,
  ...picture,
  ...record,
  ...words,
} as const satisfies Record<keyof typeof zh, string>
