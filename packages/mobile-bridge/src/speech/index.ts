/**
 * Reading text aloud with the phone's own voices.
 *
 * The text stays on the phone. A voice that needs the network, or that is not installed, is neither
 * listed nor used, and a language without any other one is told as `no-voice`.
 *
 * The phone gets a few sentences at a time (`IeumSpeechPlugin`). The rest of them, the place in the
 * text and how to go on from there are kept on this side (`SpeechReader`): Android cannot pause, and
 * no phone changes the speed of what it was given.
 */
export * from './bridge'
export * from './reader'
export * from './voices'
