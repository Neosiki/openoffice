import type { zh } from './zh'
import { es as view } from './parts/view/es'
import { es as edit } from './parts/edit/es'
import { es as annot } from './parts/annot/es'
import { es as draw } from './parts/draw/es'
import { es as sign } from './parts/sign/es'
import { es as form } from './parts/form/es'
import { es as text } from './parts/text/es'
import { es as pages } from './parts/pages/es'
import { es as link } from './parts/link/es'
import { es as redact } from './parts/redact/es'
import { es as ai } from './parts/ai/es'
import { es as ink } from './parts/ink/es'
import { es as inkEraser } from './parts/inkEraser/es'
import { es as inkLasso } from './parts/inkLasso/es'
import { es as inkText } from './parts/inkText/es'
import { es as inkZoom } from './parts/inkZoom/es'
import { es as inkPages } from './parts/inkPages/es'
import { es as ocr } from './parts/ocr/es'
import { es as look } from './parts/look/es'
import { es as marks } from './parts/marks/es'
import { es as flow } from './parts/flow/es'
import { es as aloud } from './parts/aloud/es'
import { es as convert } from './parts/convert/es'
import { es as pens } from './parts/pens/es'
import { es as tape } from './parts/tape/es'
import { es as picture } from './parts/picture/es'
import { es as record } from './parts/record/es'
import { es as words } from './parts/words/es'

// Each feature of track T2 fills its own part under ./parts; this file only joins them.
export const es = {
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
