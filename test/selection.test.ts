import { afterEach, beforeEach, expect, test } from "vitest";
import { selectedText, type Selection } from "../src/terminal/quote";
import { TERMINAL_HTML } from "../src/terminal/terminal-html.generated";

const COLS = 20;
const ROWS = 5;
type Terminal = { write(data: string, callback: () => void): void; buffer: { active: { viewportY: number } } };
type TouchSelection = {
  isOn(): boolean;
  clear(): void;
  press(x: number, y: number): boolean;
  grab(x: number, y: number): boolean;
  isDragging(): boolean;
  drag(x: number, y: number): void;
  cancel(): void;
  drop(): void;
};
declare const attachSelection: (term: Terminal, options: { onChange(selected: Selection | null): void }) => TouchSelection;

function loadPageScript(code: string) {
  const module = { exports: {} as Record<string, unknown> };
  new Function("module", "exports", code)(module, module.exports);
  return module.exports;
}

const g = globalThis as Record<string, unknown>;
const saved = { document: g.document, window: g.window, self: g.self };
const makeElement = () => {
  const style: Record<string, string> = {};
  const getBoundingClientRect = () => {
    const [left, top, size] = [style.left, style.top, style.width].map(parseFloat);
    return { left, top, right: left + size, bottom: top + size };
  };
  return { style, remove() {}, getBoundingClientRect };
};

beforeEach(() => {
  g.window ??= globalThis;
  g.self ??= globalThis;
  g.document = { createElement: makeElement };
});
afterEach(() => {
  for (const [name, value] of Object.entries(saved)) {
    if (value === undefined) delete g[name];
    else g[name] = value;
  }
});

/** A terminal showing `text`, whose cells are 10 by 10 pixels. */
async function openTerminal(text: string) {
  const scripts = TERMINAL_HTML.split("<script>").slice(1).map((s) => s.split("</script>")[0]);
  const Ctor = loadPageScript(scripts[0]).Terminal as new (options: object) => Terminal;
  loadPageScript(scripts[4]);
  const term = new Ctor({ cols: COLS, rows: ROWS, allowProposedApi: true });
  const box = { left: 0, top: 0, right: COLS * 10, bottom: ROWS * 10, width: COLS * 10, height: ROWS * 10 };
  const screen = { offsetWidth: box.width, offsetHeight: box.height, getBoundingClientRect: () => box, appendChild() {} };
  Object.defineProperty(term, "element", { value: { querySelector: () => screen } });
  // Only draws the highlight, and needs a real page.
  Object.assign(term, { select() {}, clearSelection() {} });
  await new Promise<void>((done) => term.write(text, done));
  const changes: (Selection | null)[] = [];
  const selection = attachSelection(term, { onChange: (selected) => changes.push(selected) });
  const readLast = () => {
    const last = changes.at(-1);
    return last ? selectedText(last) : null;
  };
  return { selection, changes, readLast };
}

const at = (cell: number) => cell * 10 + 5;

test("a press selects the word under it, and nothing on an empty row", async () => {
  const { selection, readLast } = await openTerminal("one two three");
  expect(selection.press(at(5), at(0))).toBe(true);
  expect(readLast()).toBe("two");
  selection.clear();
  expect(readLast()).toBe(null);
  expect(selection.press(at(5), at(3))).toBe(false);
  expect(selection.isOn()).toBe(false);
});

test("dragging either way keeps the pressed word", async () => {
  const { selection, readLast } = await openTerminal("one two three");
  selection.press(at(5), at(0));
  selection.drag(at(12), at(0));
  selection.drop();
  expect(readLast()).toBe("two three");
  selection.press(at(5), at(0));
  selection.drag(at(0), at(0));
  selection.drop();
  expect(readLast()).toBe("one two");
});

test("a touch the system takes away leaves the selection as it was before it", async () => {
  const { selection, readLast } = await openTerminal("one two three");
  selection.press(at(5), at(0));
  selection.cancel();
  expect(selection.isOn()).toBe(false);
  expect(readLast()).toBe(null);
  selection.press(at(5), at(0));
  selection.drop();
  selection.cancel();
  expect(readLast()).toBe("two");
  // The handle at the end of "two".
  expect(selection.grab(80, 20)).toBe(true);
  selection.drag(at(12), at(0));
  selection.cancel();
  expect(selection.isDragging()).toBe(false);
  // It is back in its place, and letting go reports the range.
  expect(selection.grab(80, 20)).toBe(true);
  selection.drop();
  expect(readLast()).toBe("two");
});

test("pressing another word goes straight to it, so held output stays held", async () => {
  const { selection, changes, readLast } = await openTerminal("one two three");
  selection.press(at(5), at(0));
  selection.drop();
  selection.press(at(10), at(0));
  expect(readLast()).toBe("three");
  expect(changes).not.toContain(null);
});

test("rows that the terminal wrapped come back as one line", async () => {
  const { selection, readLast } = await openTerminal("the first words here wrap around");
  selection.press(at(0), at(0));
  selection.drag(at(11), at(1));
  selection.drop();
  expect(readLast()).toBe("the first words here wrap around");
});

test("takes a wide character whole from either of its cells", async () => {
  const { selection, readLast } = await openTerminal("ab あいう");
  selection.press(at(8), at(0));
  expect(readLast()).toBe("あいう");
  selection.press(at(0), at(0));
  selection.drag(at(3), at(0));
  selection.drop();
  expect(readLast()).toBe("ab あ");
});

test("a drag that ends on a wide character's second cell still takes it", async () => {
  const { selection, readLast } = await openTerminal("あいう cd");
  selection.press(at(7), at(0));
  selection.drag(at(1), at(0));
  selection.drop();
  expect(readLast()).toBe("あいう cd");
});

test("a wide space ends a word", async () => {
  const { selection, readLast } = await openTerminal("ab\u3000cd");
  selection.press(at(4), at(0));
  expect(readLast()).toBe("cd");
});
