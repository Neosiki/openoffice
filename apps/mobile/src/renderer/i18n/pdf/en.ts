import type { zh } from './zh'
import { en as view } from './parts/view/en'
import { en as edit } from './parts/edit/en'
import { en as annot } from './parts/annot/en'
import { en as draw } from './parts/draw/en'
import { en as sign } from './parts/sign/en'
import { en as form } from './parts/form/en'
import { en as text } from './parts/text/en'
import { en as pages } from './parts/pages/en'
import { en as link } from './parts/link/en'
import { en as redact } from './parts/redact/en'
import { en as ai } from './parts/ai/en'
import { en as ink } from './parts/ink/en'
import { en as inkEraser } from './parts/inkEraser/en'
import { en as inkLasso } from './parts/inkLasso/en'
import { en as inkText } from './parts/inkText/en'
import { en as inkZoom } from './parts/inkZoom/en'
import { en as inkPages } from './parts/inkPages/en'
import { en as ocr } from './parts/ocr/en'
import { en as look } from './parts/look/en'
import { en as marks } from './parts/marks/en'
import { en as flow } from './parts/flow/en'
import { en as aloud } from './parts/aloud/en'
import { en as convert } from './parts/convert/en'
import { en as pens } from './parts/pens/en'
import { en as tape } from './parts/tape/en'
import { en as picture } from './parts/picture/en'
import { en as record } from './parts/record/en'
import { en as words } from './parts/words/en'

// Each feature of track T2 fills its own part under ./parts; this file only joins them.
export const en = {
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
