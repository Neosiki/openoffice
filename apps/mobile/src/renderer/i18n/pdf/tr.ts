import type { zh } from './zh'
import { tr as view } from './parts/view/tr'
import { tr as edit } from './parts/edit/tr'
import { tr as annot } from './parts/annot/tr'
import { tr as draw } from './parts/draw/tr'
import { tr as sign } from './parts/sign/tr'
import { tr as form } from './parts/form/tr'
import { tr as text } from './parts/text/tr'
import { tr as pages } from './parts/pages/tr'
import { tr as link } from './parts/link/tr'
import { tr as redact } from './parts/redact/tr'
import { tr as ai } from './parts/ai/tr'
import { tr as ink } from './parts/ink/tr'
import { tr as inkEraser } from './parts/inkEraser/tr'
import { tr as inkLasso } from './parts/inkLasso/tr'
import { tr as inkText } from './parts/inkText/tr'
import { tr as inkZoom } from './parts/inkZoom/tr'
import { tr as inkPages } from './parts/inkPages/tr'
import { tr as ocr } from './parts/ocr/tr'
import { tr as look } from './parts/look/tr'
import { tr as marks } from './parts/marks/tr'
import { tr as flow } from './parts/flow/tr'
import { tr as aloud } from './parts/aloud/tr'
import { tr as convert } from './parts/convert/tr'
import { tr as pens } from './parts/pens/tr'
import { tr as tape } from './parts/tape/tr'
import { tr as picture } from './parts/picture/tr'
import { tr as record } from './parts/record/tr'
import { tr as words } from './parts/words/tr'

// Each feature of track T2 fills its own part under ./parts; this file only joins them.
export const tr = {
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
