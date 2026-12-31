import { expect, test } from "vitest";
import { addQuote, selectedText, type SelectedRow } from "../src/terminal/quote";

const COLS = 40;
const wholeRows = (...rows: string[]): SelectedRow[] => rows.map((row) => ({ row, text: row, partial: false, wrapped: false }));
const read = (...rows: string[]) => selectedText({ rows: wholeRows(...rows), cols: COLS });

test("joins the rows that the program wrapped and drops the message mark and indent", () => {
  expect(
    read(
      "⏺ The importer retries each batch three", //
      "  times before it gives up on it.",
      "",
      "  Nothing is lost.",
    ),
  ).toBe("The importer retries each batch three times before it gives up on it.\n\nNothing is lost.");
});

test("keeps list items apart and joins what wraps within one", () => {
  expect(
    read(
      "  - Retry the batch when the connection", //
      "    drops halfway.",
      "  - Skip rows without an employee number",
      "  - Done",
    ),
  ).toBe("- Retry the batch when the connection drops halfway.\n- Skip rows without an employee number\n- Done");
});

test("keeps short rows, code indents and tables as they are", () => {
  expect(read("  if (ready) {", "    send();", "  }")).toBe("if (ready) {\n  send();\n}");
  const table = ["│ one two three four five six seven │ 1 │", "│ two                               │ 2 │"];
  expect(read(...table)).toBe(table.join("\n"));
});

test("starts mid-row, with later rows losing their own indent", () => {
  const [first, ...rest] = wholeRows("⏺ The importer retries each batch three", "  times before it gives up.", "  Short.");
  expect(selectedText({ rows: [{ ...first, text: "each batch three", partial: true }, ...rest], cols: COLS })).toBe(
    "each batch three times before it gives up.\nShort.",
  );
});

test("puts rows that the terminal wrapped back together exactly", () => {
  const rows = [
    { row: "one two ", text: "one two ", partial: false, wrapped: false },
    { row: "three", text: "three", partial: false, wrapped: true },
  ];
  expect(selectedText({ rows, cols: 8 })).toBe("one two three");
});

test("keeps the start of a first row that the terminal wrapped", () => {
  const rows = [
    { row: "continuation", text: "continuation", partial: false, wrapped: true },
    { row: "    indented", text: "    indented", partial: false, wrapped: false },
  ];
  expect(selectedText({ rows, cols: COLS })).toBe("continuation\nindented");
});

test("keeps a message mark selected on its own, and adds no space after an empty first row", () => {
  expect(selectedText({ rows: [{ row: "⏺ Hello", text: "⏺", partial: false, wrapped: false }], cols: COLS })).toBe("⏺");
  const [first, second] = wholeRows("⏺ The importer retries each batch three", "  times before it gives up.");
  expect(selectedText({ rows: [{ ...first, text: "", partial: true }, second], cols: COLS })).toBe("times before it gives up.");
});

test("adds a quote under the draft, ready to write below", () => {
  expect(addQuote("", "one\n\ntwo")).toBe("> one\n>\n> two\n\n");
  expect(addQuote("Look at this", "one")).toBe("Look at this\n\n> one\n\n");
  expect(addQuote(addQuote("", "one"), "two")).toBe("> one\n\n> two\n\n");
});
