import { expect, test } from "vitest";
import { redirectSystemPath } from "../app/+native-intent";
import { isSafeLink } from "../src/terminal/links";

test("a link from outside the app never reaches a screen", () => {
  const path = "herdrmobile://screen/1?mod=prompt";
  expect(redirectSystemPath({ path, initial: true })).toBe("/");
  expect(redirectSystemPath({ path, initial: false })).toBe(null);
});

test("terminal links open the web and mail, nothing else", () => {
  for (const url of ["https://example.com", "HTTP://example.com", "mailto:a@example.com"]) expect(isSafeLink(url)).toBe(true);
  for (const url of ["herdrmobile://screen/1?mod=prompt", "file:///sdcard/x", "tel:123", "intent://x", "content://x", " https://x"]) expect(isSafeLink(url)).toBe(false);
});
