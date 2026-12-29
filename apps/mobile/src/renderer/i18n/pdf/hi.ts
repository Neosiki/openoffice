import type { zh } from './zh'
import { hi as view } from './parts/view/hi'
import { hi as edit } from './parts/edit/hi'
import { hi as annot } from './parts/annot/hi'
import { hi as draw } from './parts/draw/hi'
import { hi as sign } from './parts/sign/hi'
import { hi as form } from './parts/form/hi'
import { hi as text } from './parts/text/hi'
import { hi as pages } from './parts/pages/hi'
import { hi as link } from './parts/link/hi'
import { hi as redact } from './parts/redact/hi'
import { hi as ai } from './parts/ai/hi'
import { hi as ink } from './parts/ink/hi'
import { hi as inkEraser } from './parts/inkEraser/hi'
import { hi as inkLasso } from './parts/inkLasso/hi'
import { hi as inkText } from './parts/inkText/hi'
import { hi as inkZoom } from './parts/inkZoom/hi'
import { hi as inkPages } from './parts/inkPages/hi'
import { hi as ocr } from './parts/ocr/hi'
import { hi as look } from './parts/look/hi'
import { hi as marks } from './parts/marks/hi'
import { hi as flow } from './parts/flow/hi'
import { hi as aloud } from './parts/aloud/hi'
import { hi as convert } from './parts/convert/hi'
import { hi as pens } from './parts/pens/hi'
import { hi as tape } from './parts/tape/hi'
import { hi as picture } from './parts/picture/hi'
import { hi as record } from './parts/record/hi'
import { hi as words } from './parts/words/hi'

// Each feature of track T2 fills its own part under ./parts; this file only joins them.
export const hi = {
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
