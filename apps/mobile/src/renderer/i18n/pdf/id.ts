import type { zh } from './zh'
import { id as view } from './parts/view/id'
import { id as edit } from './parts/edit/id'
import { id as annot } from './parts/annot/id'
import { id as draw } from './parts/draw/id'
import { id as sign } from './parts/sign/id'
import { id as form } from './parts/form/id'
import { id as text } from './parts/text/id'
import { id as pages } from './parts/pages/id'
import { id as link } from './parts/link/id'
import { id as redact } from './parts/redact/id'
import { id as ai } from './parts/ai/id'
import { id as ink } from './parts/ink/id'
import { id as inkEraser } from './parts/inkEraser/id'
import { id as inkLasso } from './parts/inkLasso/id'
import { id as inkText } from './parts/inkText/id'
import { id as inkZoom } from './parts/inkZoom/id'
import { id as inkPages } from './parts/inkPages/id'
import { id as ocr } from './parts/ocr/id'
import { id as look } from './parts/look/id'
import { id as marks } from './parts/marks/id'
import { id as flow } from './parts/flow/id'
import { id as aloud } from './parts/aloud/id'
import { id as convert } from './parts/convert/id'
import { id as pens } from './parts/pens/id'
import { id as tape } from './parts/tape/id'
import { id as picture } from './parts/picture/id'
import { id as record } from './parts/record/id'
import { id as words } from './parts/words/id'

// Each feature of track T2 fills its own part under ./parts; this file only joins them.
export const id = {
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
