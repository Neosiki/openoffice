import type { zh } from './zh'
import { vi as view } from './parts/view/vi'
import { vi as edit } from './parts/edit/vi'
import { vi as annot } from './parts/annot/vi'
import { vi as draw } from './parts/draw/vi'
import { vi as sign } from './parts/sign/vi'
import { vi as form } from './parts/form/vi'
import { vi as text } from './parts/text/vi'
import { vi as pages } from './parts/pages/vi'
import { vi as link } from './parts/link/vi'
import { vi as redact } from './parts/redact/vi'
import { vi as ai } from './parts/ai/vi'
import { vi as ink } from './parts/ink/vi'
import { vi as inkEraser } from './parts/inkEraser/vi'
import { vi as inkLasso } from './parts/inkLasso/vi'
import { vi as inkText } from './parts/inkText/vi'
import { vi as inkZoom } from './parts/inkZoom/vi'
import { vi as inkPages } from './parts/inkPages/vi'
import { vi as ocr } from './parts/ocr/vi'
import { vi as look } from './parts/look/vi'
import { vi as marks } from './parts/marks/vi'
import { vi as flow } from './parts/flow/vi'
import { vi as aloud } from './parts/aloud/vi'
import { vi as convert } from './parts/convert/vi'
import { vi as pens } from './parts/pens/vi'
import { vi as tape } from './parts/tape/vi'
import { vi as picture } from './parts/picture/vi'
import { vi as record } from './parts/record/vi'
import { vi as words } from './parts/words/vi'

// Each feature of track T2 fills its own part under ./parts; this file only joins them.
export const vi = {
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
