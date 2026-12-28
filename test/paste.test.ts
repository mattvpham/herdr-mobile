import { expect, test } from "vitest";
import { cleanPaste, stripControls } from "../src/terminal/paste";

test("a paste can't end bracketed paste and run a command", () => {
  expect(cleanPaste("ls\x1b[201~\nrm x\n")).toBe("ls[201~\rrm x\r");
  expect(cleanPaste("a\x9b201~\x03b")).toBe("a201~b");
});

test("ordinary text, tabs and accents stay as they are", () => {
  expect(cleanPaste("if x:\r\n\tprint('café 🎉')")).toBe("if x:\r\tprint('café 🎉')");
});

test("a message keeps its newlines and tabs", () => {
  expect(stripControls("one\n\ttwo\x1b[201~")).toBe("one\n\ttwo[201~");
});
