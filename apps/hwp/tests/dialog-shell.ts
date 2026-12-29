/**
 * The studio's dialog shell (its ui/dialog.ts ModalDialog) as far as the app's dialogs lean on it:
 * the overlay with a title, the body and the two buttons, and the keys it hands over. For tests in
 * a jsdom document.
 */
export abstract class ModalDialog {
  protected overlay!: HTMLElement
  protected dialog!: HTMLElement
  afterClose?: () => void

  constructor(
    private title: string,
    private width: number,
  ) {}

  protected abstract createBody(): HTMLElement
  protected abstract onConfirm(): boolean | void
  protected onTabKey(_event: KeyboardEvent): boolean {
    return false
  }
  protected onDialogKey(_event: KeyboardEvent): boolean {
    return false
  }
  protected shouldConfirmOnEnter(target: HTMLElement): boolean {
    return !(target instanceof HTMLTextAreaElement)
  }

  protected isTopmostDialog(): boolean {
    const overlays = document.querySelectorAll('.modal-overlay')
    return overlays[overlays.length - 1] === this.overlay
  }

  private keys = (e: KeyboardEvent): void => {
    if (!this.isTopmostDialog()) return
    const target = e.target as HTMLElement
    if (e.key === 'Escape') this.hide()
    else if (e.key === 'Enter' && target.tagName === 'INPUT') {
      if (this.shouldConfirmOnEnter(target)) this.confirm()
    } else if ((e.key === 'Tab' && this.onTabKey(e)) || this.onDialogKey(e)) e.preventDefault()
  }

  private confirm = (): void => {
    if (this.onConfirm() !== false) this.hide()
  }

  show(): void {
    this.overlay = document.createElement('div')
    this.overlay.className = 'modal-overlay'
    this.overlay.innerHTML =
      '<div class="dialog-wrap"><div class="dialog-title"></div><div class="dialog-footer">' +
      '<button class="dialog-btn dialog-btn-primary"></button><button class="dialog-btn"></button>' +
      '</div></div>'
    this.dialog = this.overlay.querySelector('.dialog-wrap')!
    this.dialog.style.width = `${this.width}px`
    this.dialog.querySelector('.dialog-title')!.textContent = this.title
    const footer = this.dialog.querySelector('.dialog-footer')!
    const [main, cancel] = footer.querySelectorAll('button')
    main.addEventListener('click', this.confirm)
    cancel.addEventListener('click', () => this.hide())
    footer.before(this.createBody())
    document.body.append(this.overlay)
    document.addEventListener('keydown', this.keys, true)
    main.focus()
  }

  hide(): void {
    document.removeEventListener('keydown', this.keys, true)
    this.overlay.remove()
    this.afterClose?.()
  }
}
