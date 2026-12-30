// Unsent messages, one per terminal. In memory only: a draft may hold
// something private, so it is never written to the phone's storage.
const drafts = new Map<string, string>();

export const readDraft = (terminal: string) => drafts.get(terminal) ?? "";

export function saveDraft(terminal: string, text: string) {
  if (text) drafts.set(terminal, text);
  else drafts.delete(terminal);
}
