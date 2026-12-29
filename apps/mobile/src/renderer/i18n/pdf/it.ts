import type { zh } from './zh'
import { it as view } from './parts/view/it'
import { it as edit } from './parts/edit/it'
import { it as annot } from './parts/annot/it'
import { it as draw } from './parts/draw/it'
import { it as sign } from './parts/sign/it'
import { it as form } from './parts/form/it'
import { it as text } from './parts/text/it'
import { it as pages } from './parts/pages/it'
import { it as link } from './parts/link/it'
import { it as redact } from './parts/redact/it'
import { it as ai } from './parts/ai/it'
import { it as ink } from './parts/ink/it'
import { it as inkEraser } from './parts/inkEraser/it'
import { it as inkLasso } from './parts/inkLasso/it'
import { it as inkText } from './parts/inkText/it'
import { it as inkZoom } from './parts/inkZoom/it'
import { it as inkPages } from './parts/inkPages/it'
import { it as ocr } from './parts/ocr/it'
import { it as look } from './parts/look/it'
import { it as marks } from './parts/marks/it'
import { it as flow } from './parts/flow/it'
import { it as aloud } from './parts/aloud/it'
import { it as convert } from './parts/convert/it'
import { it as pens } from './parts/pens/it'
import { it as tape } from './parts/tape/it'
import { it as picture } from './parts/picture/it'
import { it as record } from './parts/record/it'
import { it as words } from './parts/words/it'

// Each feature of track T2 fills its own part under ./parts; this file only joins them.
export const it = {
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
