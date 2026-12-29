/**
 * A box that shrinks its text to fit does so while it is typed in, by the steps PowerPoint takes
 * (shrinkSteps). The text keeps the sizes it was opened with: how it shows is in a style sheet beside
 * it, so that nothing of this is in what is committed, copied or undone. The commit works the ratio
 * out from the text itself (refitText) and comes to the same step, but for how the browser breaks lines.
 */
import { shrinkSteps, type TextShrink } from '@genoffice/pptx-render'

/** What a height in whole pixels may be off by */
const SLACK_PX = 0.5

const isBlank = (p: Element): boolean =>
  !p.textContent?.trim() && !p.querySelector('[data-equation],[data-field],img')

/** The lines of a paragraph `cut` closer, where they were opened `opened` closer; null = they hold */
function lineHeight(p: HTMLElement, cut: number, opened: number): number | null {
  const { lineSpacingPt, lineSpacingPct, linePct, lineRatio } = p.dataset
  const height = parseFloat(p.style.lineHeight)
  if (!height || !lineRatio || lineSpacingPt || cut === opened) return null
  const share = Number(lineSpacingPct ?? linePct ?? 100) / 100
  return height * Math.max(0.1, (share - cut) / Math.max(0.1, share - opened))
}

export class LiveFit {
  private readonly sheet = new CSSStyleSheet()
  private readonly steps: TextShrink[]
  private at: number
  private frame = 0
  private readonly observer: MutationObserver

  /** `room`: how high the text with its insets may be. `opened`: the ratio its sizes were shown at */
  constructor(
    private readonly root: HTMLElement,
    private readonly room: number,
    private readonly opened: TextShrink,
    title: boolean,
  ) {
    this.steps = shrinkSteps(title)
    const off = (s: TextShrink) =>
      Math.abs(s.fontScale - opened.fontScale) + Math.abs(s.lnSpcReduction - opened.lnSpcReduction)
    this.at = this.steps.reduce((best, s, i) => (off(s) < off(this.steps[best]!) ? i : best), 0)
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, this.sheet]
    this.observer = new MutationObserver(() => {
      if (!this.frame) this.frame = requestAnimationFrame(() => this.fit())
    })
    this.observer.observe(root, {
      attributes: true,
      characterData: true,
      childList: true,
      subtree: true,
    })
  }

  close(): void {
    this.observer.disconnect()
    cancelAnimationFrame(this.frame)
    document.adoptedStyleSheets = document.adoptedStyleSheets.filter((s) => s !== this.sheet)
  }

  private show({ fontScale, lnSpcReduction }: TextShrink): void {
    const zoom = fontScale / this.opened.fontScale
    const rules = [`.slide-text-editor > div { zoom: ${zoom}; }`]
    ;[...this.root.children].forEach((p, i) => {
      const height =
        p instanceof HTMLElement && lineHeight(p, lnSpcReduction, this.opened.lnSpcReduction)
      if (height)
        rules.push(
          `.slide-text-editor > div:nth-child(${i + 1}) { line-height: ${height}px !important; }`,
        )
    })
    this.sheet.replaceSync(rules.join('\n'))
  }

  /** Blank lines at the end do not count */
  private fits(step: TextShrink): boolean {
    this.show(step)
    const { root } = this
    let over = root.offsetHeight - this.room
    for (
      let p = root.lastElementChild;
      over > SLACK_PX && p && isBlank(p);
      p = p.previousElementSibling
    )
      over -= (p as HTMLElement).offsetHeight * (step.fontScale / this.opened.fontScale)
    return over <= SLACK_PX
  }

  /** The first step the text fits at. It is next to the last one found, so the search starts there. */
  private fit(): void {
    this.frame = 0
    const { steps } = this
    let at = this.at
    if (this.fits(steps[at]!)) while (at > 0 && this.fits(steps[at - 1]!)) at--
    else while (at < steps.length - 1 && !this.fits(steps[++at]!));
    this.at = at
    this.show(steps[at]!)
  }
}
