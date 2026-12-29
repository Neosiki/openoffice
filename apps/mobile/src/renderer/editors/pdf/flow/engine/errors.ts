/** `code` of the error for a page of a document that is not open (the worker was stopped since) */
export const FLOW_CLOSED = 'EFLOWCLOSED'

export class FlowClosedError extends Error {
  readonly code = FLOW_CLOSED
  constructor() {
    super('the text flow of this document is not open')
    this.name = 'FlowClosedError'
  }
}
