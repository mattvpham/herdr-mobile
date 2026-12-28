/**
 * Clipboard text as it may go to a terminal: newlines as Enter, and no control
 * characters, which could end a bracketed paste early and run what follows.
 */
export const cleanPaste = (text: string) => text.replace(/\r?\n/g, "\r").replace(/[\x00-\x08\x0a-\x0c\x0e-\x1f\x7f-\x9f]/g, "");
