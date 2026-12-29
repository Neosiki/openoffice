import type { zh } from './zh'
import { he as view } from './parts/view/he'
import { he as edit } from './parts/edit/he'
import { he as annot } from './parts/annot/he'
import { he as draw } from './parts/draw/he'
import { he as sign } from './parts/sign/he'
import { he as form } from './parts/form/he'
import { he as text } from './parts/text/he'
import { he as pages } from './parts/pages/he'
import { he as link } from './parts/link/he'
import { he as redact } from './parts/redact/he'
import { he as ai } from './parts/ai/he'
import { he as ink } from './parts/ink/he'
import { he as inkEraser } from './parts/inkEraser/he'
import { he as inkLasso } from './parts/inkLasso/he'
import { he as inkText } from './parts/inkText/he'
import { he as inkZoom } from './parts/inkZoom/he'
import { he as inkPages } from './parts/inkPages/he'
import { he as ocr } from './parts/ocr/he'
import { he as look } from './parts/look/he'
import { he as marks } from './parts/marks/he'
import { he as flow } from './parts/flow/he'
import { he as aloud } from './parts/aloud/he'
import { he as convert } from './parts/convert/he'
import { he as pens } from './parts/pens/he'
import { he as tape } from './parts/tape/he'
import { he as picture } from './parts/picture/he'
import { he as record } from './parts/record/he'
import { he as words } from './parts/words/he'

// Each feature of track T2 fills its own part under ./parts; this file only joins them.
export const he = {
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
