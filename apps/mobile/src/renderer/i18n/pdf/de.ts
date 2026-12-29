import type { zh } from './zh'
import { de as view } from './parts/view/de'
import { de as edit } from './parts/edit/de'
import { de as annot } from './parts/annot/de'
import { de as draw } from './parts/draw/de'
import { de as sign } from './parts/sign/de'
import { de as form } from './parts/form/de'
import { de as text } from './parts/text/de'
import { de as pages } from './parts/pages/de'
import { de as link } from './parts/link/de'
import { de as redact } from './parts/redact/de'
import { de as ai } from './parts/ai/de'
import { de as ink } from './parts/ink/de'
import { de as inkEraser } from './parts/inkEraser/de'
import { de as inkLasso } from './parts/inkLasso/de'
import { de as inkText } from './parts/inkText/de'
import { de as inkZoom } from './parts/inkZoom/de'
import { de as inkPages } from './parts/inkPages/de'
import { de as ocr } from './parts/ocr/de'
import { de as look } from './parts/look/de'
import { de as marks } from './parts/marks/de'
import { de as flow } from './parts/flow/de'
import { de as aloud } from './parts/aloud/de'
import { de as convert } from './parts/convert/de'
import { de as pens } from './parts/pens/de'
import { de as tape } from './parts/tape/de'
import { de as picture } from './parts/picture/de'
import { de as record } from './parts/record/de'
import { de as words } from './parts/words/de'

// Each feature of track T2 fills its own part under ./parts; this file only joins them.
export const de = {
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
