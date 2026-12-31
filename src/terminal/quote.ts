// Terminal text picked by touch, made fit for a message. No React Native
// imports, so tests run in Node.

export type SelectedRow = {
  /** Everything on the row, selected or not. */
  row: string;
  /** The selected part. */
  text: string;
  /** The selection starts after some of the row's text. */
  partial: boolean;
  /** xterm wrapped it from the row above. */
  wrapped: boolean;
};
export type Selection = { rows: SelectedRow[]; cols: number };

/** What Claude puts before a message. */
const MESSAGE_MARK = /^\s*[⏺●]\s+/;
const LIST_MARK = /^\s*(?:[-*+•◦▪]|\d+[.)])\s+/;
/** Starts something of its own, so it never continues the row above. */
const STARTS_OWN = /^\s*(?:[⏺●•◦▪⎿>☐☒✔✻#]|[-*+]\s|\d+[.)]\s|```)/;
const BOX = /[\u2500-\u257f]/;
/** Programs wrap a few columns before the edge. */
const MARGIN = 4;

const indentOf = (row: string) => row.length - row.trimStart().length;
/** The column a row's text starts at, past any marker; its wrapped rows line up there. */
const textColumn = (row: string) => (MESSAGE_MARK.exec(row) ?? LIST_MARK.exec(row))?.[0].length ?? indentOf(row);

/** Whether the program wrapped `prev` into `row`: the next word did not fit, and they line up. */
function continuesRow(prev: string, row: string, cols: number): boolean {
  if (!prev.trim() || !row.trim() || STARTS_OWN.test(row) || BOX.test(prev) || BOX.test(row)) return false;
  if (indentOf(row) !== textColumn(prev)) return false;
  const word = row.trimStart().split(/\s/, 1)[0];
  return prev.trimEnd().length + 1 + word.length > cols - MARGIN;
}

/** The selected text with the terminal's line wrapping and shared indent taken out. */
export function selectedText({ rows, cols }: Selection): string {
  const indents = rows.filter((r) => r.text.trim() && !r.partial && !r.wrapped).map((r) => (MESSAGE_MARK.test(r.row) ? textColumn(r.row) : indentOf(r.row)));
  const shared = indents.length ? Math.min(...indents) : 0;
  const leadingSpaces = new RegExp(`^ {0,${shared}}`);
  const lines: string[] = [];
  rows.forEach(({ row, text, partial, wrapped }, i) => {
    const prev = rows[i - 1];
    if (prev && wrapped) lines[lines.length - 1] += text;
    else if (prev && continuesRow(prev.row, row, cols)) lines[lines.length - 1] += `${lines[lines.length - 1] ? " " : ""}${text.trimStart()}`;
    else if (partial || wrapped) lines.push(text);
    else lines.push(text.replace(MESSAGE_MARK, (mark) => " ".repeat(mark.length)).replace(leadingSpaces, ""));
  });
  return lines.map((line) => line.trimEnd()).join("\n").replace(/^(?:[ \t]*\n)+|\s+$/g, "");
}

/** The draft with the text quoted after it, and an empty line to write under. */
export function addQuote(draft: string, text: string): string {
  const quote = text.split("\n").map((line) => (line ? `> ${line}` : ">")).join("\n");
  const gap = !draft ? "" : draft.endsWith("\n\n") ? "" : draft.endsWith("\n") ? "\n" : "\n\n";
  return `${draft}${gap}${quote}\n\n`;
}
