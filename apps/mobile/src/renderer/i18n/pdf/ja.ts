import type { zh } from './zh'
import { ja as view } from './parts/view/ja'
import { ja as edit } from './parts/edit/ja'
import { ja as annot } from './parts/annot/ja'
import { ja as draw } from './parts/draw/ja'
import { ja as sign } from './parts/sign/ja'
import { ja as form } from './parts/form/ja'
import { ja as text } from './parts/text/ja'
import { ja as pages } from './parts/pages/ja'
import { ja as link } from './parts/link/ja'
import { ja as redact } from './parts/redact/ja'
import { ja as ai } from './parts/ai/ja'
import { ja as ink } from './parts/ink/ja'
import { ja as inkEraser } from './parts/inkEraser/ja'
import { ja as inkLasso } from './parts/inkLasso/ja'
import { ja as inkText } from './parts/inkText/ja'
import { ja as inkZoom } from './parts/inkZoom/ja'
import { ja as inkPages } from './parts/inkPages/ja'
import { ja as ocr } from './parts/ocr/ja'
import { ja as look } from './parts/look/ja'
import { ja as marks } from './parts/marks/ja'
import { ja as flow } from './parts/flow/ja'
import { ja as aloud } from './parts/aloud/ja'
import { ja as convert } from './parts/convert/ja'
import { ja as pens } from './parts/pens/ja'
import { ja as tape } from './parts/tape/ja'
import { ja as picture } from './parts/picture/ja'
import { ja as record } from './parts/record/ja'
import { ja as words } from './parts/words/ja'

// Each feature of track T2 fills its own part under ./parts; this file only joins them.
export const ja = {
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
