import type { zh } from './zh'
import { cs as view } from './parts/view/cs'
import { cs as edit } from './parts/edit/cs'
import { cs as annot } from './parts/annot/cs'
import { cs as draw } from './parts/draw/cs'
import { cs as sign } from './parts/sign/cs'
import { cs as form } from './parts/form/cs'
import { cs as text } from './parts/text/cs'
import { cs as pages } from './parts/pages/cs'
import { cs as link } from './parts/link/cs'
import { cs as redact } from './parts/redact/cs'
import { cs as ai } from './parts/ai/cs'
import { cs as ink } from './parts/ink/cs'
import { cs as inkEraser } from './parts/inkEraser/cs'
import { cs as inkLasso } from './parts/inkLasso/cs'
import { cs as inkText } from './parts/inkText/cs'
import { cs as inkZoom } from './parts/inkZoom/cs'
import { cs as inkPages } from './parts/inkPages/cs'
import { cs as ocr } from './parts/ocr/cs'
import { cs as look } from './parts/look/cs'
import { cs as marks } from './parts/marks/cs'
import { cs as flow } from './parts/flow/cs'
import { cs as aloud } from './parts/aloud/cs'
import { cs as convert } from './parts/convert/cs'
import { cs as pens } from './parts/pens/cs'
import { cs as tape } from './parts/tape/cs'
import { cs as picture } from './parts/picture/cs'
import { cs as record } from './parts/record/cs'
import { cs as words } from './parts/words/cs'

// Each feature of track T2 fills its own part under ./parts; this file only joins them.
export const cs = {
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
