import type { zh } from './zh'
import { ko as view } from './parts/view/ko'
import { ko as edit } from './parts/edit/ko'
import { ko as annot } from './parts/annot/ko'
import { ko as draw } from './parts/draw/ko'
import { ko as sign } from './parts/sign/ko'
import { ko as form } from './parts/form/ko'
import { ko as text } from './parts/text/ko'
import { ko as pages } from './parts/pages/ko'
import { ko as link } from './parts/link/ko'
import { ko as redact } from './parts/redact/ko'
import { ko as ai } from './parts/ai/ko'
import { ko as ink } from './parts/ink/ko'
import { ko as inkEraser } from './parts/inkEraser/ko'
import { ko as inkLasso } from './parts/inkLasso/ko'
import { ko as inkText } from './parts/inkText/ko'
import { ko as inkZoom } from './parts/inkZoom/ko'
import { ko as inkPages } from './parts/inkPages/ko'
import { ko as ocr } from './parts/ocr/ko'
import { ko as look } from './parts/look/ko'
import { ko as marks } from './parts/marks/ko'
import { ko as flow } from './parts/flow/ko'
import { ko as aloud } from './parts/aloud/ko'
import { ko as convert } from './parts/convert/ko'
import { ko as pens } from './parts/pens/ko'
import { ko as tape } from './parts/tape/ko'
import { ko as picture } from './parts/picture/ko'
import { ko as record } from './parts/record/ko'
import { ko as words } from './parts/words/ko'

// Each feature of track T2 fills its own part under ./parts; this file only joins them.
export const ko = {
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
