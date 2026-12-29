/**
 * The texts for a model that writes slide pages: the structure of a deck style, the page
 * format with its layout rules, and the design sheet that joins them. The slides editor and
 * the shell's document writer send the same ones.
 *
 * Renderer-safe entry (`@genoffice/pipelines/slides/writer-prompt`): text only, nothing
 * but the templates folder is loaded.
 */
import {
  PRESENTATION_MIN_BODY_PT,
  PRESENTATION_MIN_TEXT_PT,
  PRESENTATION_TYPE_SCALE,
  type SlideTemplateEffect,
} from './templates/index'

/** Structure of a deck style, for a deck no design template applies to */
export const STYLE_SKILL_STRUCTURE =
  'Color rules (must use concrete hex values)\n' +
  '  Main background: #hex\n' +
  '  Per-page-type backgrounds:\n    cover: #hex\n    content: #hex\n    data: #hex\n    closing: #hex\n' +
  '  (Background selection principles, highest priority first):\n' +
  '   1) Style preference first: when a tone is explicit (dark theme, a brand color family, a certain texture), the background must honor it — do not fall back to a safe light color.\n' +
  "   2) Then topic mood: serve the content's emotion and tone (serious/playful/artistic/tech/traditional); different topics should have clearly different backgrounds. Dark colors, brand colors, and saturated light colors are all legitimate choices.\n" +
  '   3) Light neutral backgrounds are only a fallback: use only when the topic is neutral and the style expresses no clear preference.\n' +
  '   Constraints: content pages share one background within a deck; the main background and main text color must have sufficient contrast (light text on dark, dark text on light).\n' +
  '  Main text color: #hex\n  Primary accent: #hex\n  Secondary accent: #hex\n' +
  '  (Iron rule: one accent color system across the whole deck — even when comparing multiple companies/products/options, do not assign each entity a different color; distinguish entities by name and typography. Never exceed the primary + secondary accents)\n' +
  '  Card background: #hex\n  Border color: #hex\n\n' +
  'Fonts\n  CJK title font: [font name]\n  Latin title font: [font name]\n  Body font: [font name]\n  Title size: [range]px\n  Body size: [range]px\n\n' +
  'Layout variants per page type (list at least 2 variants each, format: variant name: description)\n' +
  '  cover variants:\n    cover_full_image_overlay: full-bleed photo background + dark overlay, centered white title, bottom metadata bar\n    cover_split_color: two color blocks side by side (60/40)\n    cover_typography_hero: pure typography, no photo, huge title (100px+)\n    cover_dark_minimal: dark background, centered large title + a little accent color\n    cover_magazine: magazine-style title taking 60% + partial imagery\n    cover_split_image: title on the left half + hero image on the right half\n' +
  '  content variants:\n    left_text_right_image | three_column_cards | hero_big_number | two_column_comparison | timeline_horizontal | full_image_text_overlay (give each a one-line description)\n' +
  '  data variants:\n    kpi_cards_row: horizontal KPI cards\n    chart_with_insight: chart left + insight right\n    two_by_two_grid: 2x2 quadrants\n' +
  '  closing variants:\n    closing_cta: centered title + contact info\n    closing_thank_you: full-bleed thank-you page\n\n' +
  'Overall style: [one sentence describing the overall design language]'

// ── The page request ──

/** "big titles 40-56, subtitles 24-32, …" from the shared presentation scale */
function typeScaleLine(): string {
  const s = PRESENTATION_TYPE_SCALE
  return (
    `big titles ${s.title.join('-')}, subtitles ${s.subtitle.join('-')}, body ${s.body.join('-')}, ` +
    `labels, captions and sources ${s.label.join('-')}, hero KPI numbers ${s.hero.join('-')}`
  )
}

export interface PageSystemPromptOptions {
  canvasW: number
  canvasH: number
  /**
   * The deck style is a built-in design template, or a style saved from one:
   * the devices that template prescribes win over the ban rules they collide with.
   */
  templateDevices?: boolean
  templateEffects?: readonly SlideTemplateEffect[]
}

/**
 * Appended to the ban rules when a design template applies. It lifts a ban for
 * a device only where the deck style prescribes that device; every other rule stays.
 */
export const TEMPLATE_DEVICES_EXEMPTION =
  '- Exception for this deck, whose style is a design template the user chose: where the deck style prescribes one of the devices banned above as a signature device (a colored bar on top of cards, an accent bar on the left of cards, a small bar beside a title, decorative corner blocks/short lines), draw that device exactly as the style prescribes. The template wins over the ban for that device only, and only where the style prescribes it. Every other rule still applies: no emoji, no placeholders, no fake photos, no rainbow cards, and all the layout rules.'

/**
 * The table element, told only to a deck with a design template: the request without one
 * keeps the text it always had.
 */
export const TEMPLATE_TABLE_FORMAT =
  '- Table, a fourth element type: {"type":"table","x":72,"y":184,"w":1136,"h":300,"colWidths":[420,358,358],"rowHeights":[60,80,80,80],"font":"Font Name","sizePt":20,"color":"#RRGGBB","padX":20,"header":{"fill":"#RRGGBB","color":"#RRGGBB","bold":true},"bandFill":"#RRGGBB","rule":{"color":"#RRGGBBAA","widthPt":0.75,"where":"bottom"},"rows":[["Item","Before","After"],["Visitors","210",{"text":"268","bold":true,"color":"#RRGGBB"}]]}\n' +
  '  Use it for every table; never draw one from shapes and text boxes. It becomes a native table the user can edit in PowerPoint. A cell is a string, or {"text",...} with its own bold/color/fill/align when it differs. font, sizePt, color, align and valign (default middle) are the table defaults; header styles the first row, bandFill tints every second body row, rule draws a line under every row ("where":"all") or only the last ("bottom"); leave out what the deck style does not use. One line of 20pt text needs a row of at least 52px. The style, the colors and the layout rules apply to it like to any text.'

const LINEAR_GRADIENT =
  '{"kind":"linear","angleDeg":45,"stops":[{"offset":0,"color":"#112233"},{"offset":1,"color":"#ABCDEF"}]}'

const PAGE_EFFECT_FORMAT: Record<SlideTemplateEffect, string> = {
  'gradient-fill':
    'Use a linear gradient or {"kind":"path","path":"circle|rect|shape","focus":{"left":0.5,"top":0.5,"right":0.5,"bottom":0.5},"stops":[...]} for background or shape.fill. Pick one path value. Focus is optional, each inset 0–1; omitting it centers the focus.',
  'gradient-stroke':
    'Use a linear gradient in shape.stroke.gradient. Keep the stroke color and widthPt.',
  'gradient-text': 'Use a linear gradient in runs[].gradient for editable text.',
  alpha:
    'Use #RRGGBBAA for translucent colors on fills, strokes, gradient stops, and allowed shape effects. Keep plain run colors six digits.',
  rotation: 'Use shape.rotationDeg for clockwise rotation in degrees from -360 to 360.',
  dash: 'Use shape.stroke.dash with one of solid, sysDot, sysDash, dash, dashDot, lgDash, lgDashDot, lgDashDotDot. Keep the stroke color and widthPt.',
  geometry:
    'Use shape.geometry = {"width":100,"height":100,"commands":[{"op":"M","points":[0,0]},{"op":"L","points":[100,100]}]}. Start with M; up to 128 M/L/C/Q/Z commands with 2/2/6/4/0 numbers, all within width and height; use a fill or stroke.',
  'outer-shadow':
    'Use shape.effects.outerShadow = {"color":"#112233","blurPx":4,"distancePx":8,"angleDeg":45}. Lengths 0–128 px; angle -360 to 360.',
  glow: 'Use shape.effects.glow = {"color":"#112233","radiusPx":8}. Radius 0–128 px.',
  pattern:
    'Use shape.fill = {"kind":"pattern","preset":"weave","foreground":"#112233","background":"#FFFFFF"}. Presets: divot, ltHorz, narHorz, smConfetti, weave, ltUpDiag.',
}

function effectFormat(effects: readonly SlideTemplateEffect[]): string {
  const gradients = effects.some((effect) => effect.startsWith('gradient-'))
  return [
    '## Effects specified by the selected design',
    'Use only these additional effects when prescribed by the deck style. Keep them as editable slide objects, never images or raw XML.',
    ...(gradients
      ? [
          `Linear gradient: ${LINEAR_GRADIENT}. Use 2–32 stops, increasing offsets 0–1 and a clockwise angle from -360 to 360.`,
        ]
      : []),
    ...effects.map((effect) => `- ${effect}: ${PAGE_EFFECT_FORMAT[effect]}`),
  ].join('\n')
}

/**
 * A request no built-in design template applies to gets exactly the text it always got: what a
 * template adds comes after that text (apps/slides/tests/page-system-prompt.test.ts pins both).
 */
export function buildPageSystemPrompt({
  canvasW: W,
  canvasH: H,
  templateDevices,
  templateEffects,
}: PageSystemPromptOptions): string {
  const sys =
    'You are a professional slide visual designer. Output exactly ONE JSON object describing one slide; no explanations/markdown/code fences.\n' +
    '\n' +
    '## Canvas\n' +
    `${W}x${H} px, origin top-left. All x/y/w/h are integers in px. Nothing may cross the canvas edges; negative coordinates forbidden. Elements paint in array order: background/decor shapes first, then images, text last (text must never end up underneath a shape).\n` +
    '\n' +
    '## Format\n' +
    '{"background":"#RRGGBB","elements":[...]}\n' +
    'Element types:\n' +
    '- Shape: {"type":"shape","shape":"roundRect","x":80,"y":120,"w":360,"h":200,"fill":"#RRGGBB or #RRGGBBAA (AA=alpha, 00 transparent)","stroke":{"color":"#RRGGBB","widthPt":1},"paragraphs":[...optional label text, vertically centered...]}\n' +
    '  Allowed shape values: rect, roundRect, ellipse, triangle, rightArrow, leftArrow, upArrow, downArrow, chevron, diamond, parallelogram, trapezoid, hexagon, pentagon, pie, donut, star5, heart, cloud, line, lineArrow. line/lineArrow draw the diagonal of their box from top-left to bottom-right and need a stroke (a horizontal rule = a box with h:1).\n' +
    '- Text: {"type":"text","x":80,"y":60,"w":800,"h":90,"valign":"top","paragraphs":[{"align":"left","lineSpacingPct":110,"spaceAfterPt":6,"bullet":false,"runs":[{"text":"...","sizePt":24,"bold":true,"italic":false,"color":"#RRGGBB","font":"Font Name"}]}]}\n' +
    '  A paragraph may mix runs of different weight/color/size (e.g. a big number run + a small unit run in one line).\n' +
    '- Image: {"type":"image","url":"https://...","x":660,"y":80,"w":540,"h":560} — center-cropped to fill its box (object-fit: cover).\n' +
    '\n' +
    '## Hard layout rules\n' +
    '- Text boxes have ZERO inner padding: the box top-left is exactly where the first glyph starts. Size every box from its content: one line is about sizePt*1.8 px tall at lineSpacingPct 110; a CJK character is about sizePt*1.35 px wide, a Latin character about sizePt*0.7 px. Text wraps at the box width — count the wrapped lines and make the box tall enough, plus one spare line.\n' +
    '- Text must never overflow its box or overlap other text. Keep >=8px between text and card edges, >=20px between a big title and its subtitle, >=5px between stacked text blocks in the same column — self-check every pair before output.\n' +
    `- Font sizes in pt, for a deck projected on a screen and read across a room: ${typeScaleLine()}. Body text is never below ${PRESENTATION_MIN_BODY_PT}pt and no text is below ${PRESENTATION_MIN_TEXT_PT}pt. When the content does not fit at these sizes, cut it to short phrases or leave part of it for another page; never shrink the type to fit.\n` +
    '- Spread content across the whole page; do not cram it into the top half leaving large blank areas; make text and images as large as the layout allows.\n' +
    '\n' +
    '## Visuals and assets\n' +
    '- Photos may only use URLs from the "available images" list, at most as many image elements as URLs. With no available images, fill with typography/color blocks/shapes — never fake photos.\n' +
    "- Use a photo only when it genuinely matches this page's content and improves it — an irrelevant or generic stock photo is worse than none. When in doubt, skip the image and compose with typography/color blocks/shapes instead.\n" +
    '- At most 3 image elements on one page; one strong, relevant image beats several weak ones.\n' +
    '- Icon-like decoration uses the allowed shapes only (at most 4-5 per page, strongly content-related). **Never use emoji**.\n' +
    '- Data visuals: compose bars/rings/timelines from rect/donut/line shapes with sizes proportional to the real values from the brief.\n' +
    (templateEffects?.some((effect) => effect === 'pattern' || effect.startsWith('gradient-'))
      ? '- Use solid colors (alpha allowed) except where the selected design explicitly prescribes an allowed fill or gradient below. **No placeholders of any kind**: all copy comes from the brief’s real content.\n'
      : '- Solid colors only (alpha allowed) — no gradients. **No placeholders of any kind**: all copy comes from the brief’s real content.\n') +
    '\n' +
    '## Anti-AI design rules (violation = unacceptable)\n' +
    '- No thin vertical accent bar on the left of cards, no colored bar on top of cards, no small bar left of titles — express hierarchy with background color/font weight/size contrast.\n' +
    '- One primary + one secondary accent color for the whole page; even when comparing multiple entities, do not give each a different color (no rainbow cards).\n' +
    '- No decorative corner blocks/short lines; decorative elements must be consistent in position and style across the deck.\n' +
    '- Do not turn every page into a "shape + bold subtitle + description" list; the cover must not be a flat one-line title + subtitle layout — it needs a visual anchor (large color block/geometric composition/huge number/hero image).'
  const prompt = templateDevices
    ? `${sys}\n${TEMPLATE_DEVICES_EXEMPTION}\n${TEMPLATE_TABLE_FORMAT}`
    : sys
  return templateEffects?.length ? `${prompt}\n\n${effectFormat(templateEffects)}` : prompt
}

// ── The design sheet ──

export const ADDED_REQUESTS_HEADING =
  '## Requests the user added to this style (oldest first)\n' +
  'Where a request conflicts with the style above, the request wins; where two requests conflict, the later one wins. Everything the requests do not mention stays as the style sets it: keep its fonts and its layouts unless a request says to change them.'

/** The style text the planner and the page writer read: the template's text, then the added requests as a block of their own */
export function styleWithRequests(styleText: string, requests: readonly string[]): string {
  if (requests.length === 0) return styleText
  const list = requests.map((request, i) => `${i + 1}. ${request}`).join('\n')
  return `${styleText}\n\n${ADDED_REQUESTS_HEADING}\n${list}`
}

export interface DesignSheet {
  /** The deck style, with whatever belongs right after it */
  style: string
  /** Blocks between the style and the page format: exact boxes, a saved layout */
  blocks: readonly string[]
  page: PageSystemPromptOptions
  /** What the "available images" of the page format are */
  images: string
  /** Rules for the whole deck, last on the sheet */
  rules: string
}

/** What a model that writes the pages itself reads once per deck */
export function buildDesignSheet({ style, blocks, page, images, rules }: DesignSheet): string {
  return [
    '# Design sheet',
    `Every page you pass to write_slides follows this sheet. Where it says to output one JSON object, pass that object as the page spec instead of writing it in your reply. ${images}`,
    `## Deck style (the same on every page)\n${style}`,
    ...blocks,
    `## Page spec\n${buildPageSystemPrompt(page)}`,
    rules,
  ].join('\n\n')
}
