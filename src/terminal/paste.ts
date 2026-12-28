/**
 * Text without control characters, keeping tabs and newlines. Pasted ones could
 * end a bracketed paste early and run what follows.
 */
export const stripControls = (text: string) => text.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/g, "");

/** Clipboard text as it may go to a terminal: no control characters, newlines as Enter. */
export const cleanPaste = (text: string) => stripControls(text).replace(/\r?\n/g, "\r");
