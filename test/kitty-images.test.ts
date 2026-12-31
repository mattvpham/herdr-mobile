import { beforeAll, describe, expect, test } from "vitest";
import { TERMINAL_HTML } from "../src/terminal/terminal-html.generated";

type Terminal = {
  write(data: string, callback: () => void): void;
  onData(listener: (data: string) => void): void;
  loadAddon(addon: unknown): void;
};
type ImageAddon = { getImageAtBufferCell(x: number, y: number): unknown };

let TerminalCtor: new (opts: object) => Terminal;
let ImageAddonCtor: new () => ImageAddon;
type Placement = { id: number; x: number; y: number; cols: number; rows: number };
type Pictures = { findPlacements(): Map<string, Placement>; isMissingAt(col: number, row: number): boolean };
declare const attachPictures: (term: Terminal, addon: ImageAddon) => Pictures;

const ID = 4256973960;
const PNG = Buffer.from("not decoded in these tests").toString("base64");
const kitty = (control: string, payload = "") => `\x1b_G${control}${payload ? `;${payload}` : ""}\x1b\\`;

function loadPageScript(code: string) {
  const module = { exports: {} as Record<string, unknown> };
  new Function("module", "exports", code)(module, module.exports);
  return module.exports;
}

function stubBrowserGlobals() {
  const g = globalThis as Record<string, unknown>;
  g.window ??= globalThis;
  g.self ??= globalThis;
  g.ImageData ??= class {
    constructor(
      public data: Uint8ClampedArray,
      public width: number,
      public height: number,
    ) {}
  };
  const bitmap = (width: number, height: number) => ({ width, height, close() {} });
  g.requestAnimationFrame ??= () => 0;
  g.createImageBitmap = async (_src: unknown, ...args: unknown[]) => {
    if (args.length === 4) return bitmap(args[2] as number, args[3] as number);
    const resize = args[0] as { resizeWidth?: number; resizeHeight?: number } | undefined;
    if (resize?.resizeWidth) return bitmap(resize.resizeWidth, resize.resizeHeight ?? 40);
    return bitmap(40, 40);
  };
}

beforeAll(() => {
  stubBrowserGlobals();
  const scripts = TERMINAL_HTML.split("<script>")
    .slice(1)
    .map((s) => s.split("</script>")[0]);
  TerminalCtor = loadPageScript(scripts[0]).Terminal as typeof TerminalCtor;
  ImageAddonCtor = loadPageScript(scripts[2]).ImageAddon as typeof ImageAddonCtor;
  loadPageScript(scripts[3]);
});

async function uploaded() {
  const term = new TerminalCtor({ cols: 20, rows: 10, allowProposedApi: true });
  const addon = new ImageAddonCtor();
  term.loadAddon(addon);
  const replies: string[] = [];
  term.onData((d) => replies.push(d));
  const write = (data: string) => new Promise<void>((resolve) => term.write(data, resolve));
  const shown = () => addon.getImageAtBufferCell(0, 0) !== undefined;
  await write(kitty(`a=T,f=100,q=2,C=1,c=4,r=2,i=${ID}`, PNG));
  expect(shown()).toBe(true);
  return { write, shown, replies };
}

describe("Kitty image deletes", () => {
  test("pi's redraw places the image again after deleting all placements", async () => {
    const t = await uploaded();
    await t.write(kitty("a=d,d=a,q=2"));
    expect(t.shown()).toBe(false);
    await t.write(`\x1b[H${kitty(`a=p,q=2,C=1,c=4,i=${ID},y=10,h=20,r=1`)}`);
    expect(t.shown()).toBe(true);
  });

  test("deleting one image's placements keeps its data", async () => {
    const t = await uploaded();
    await t.write(kitty(`a=d,d=i,i=${ID},q=2`));
    expect(t.shown()).toBe(false);
    await t.write(`\x1b[H${kitty(`a=p,C=1,c=4,r=2,i=${ID}`)}`);
    expect(t.shown()).toBe(true);
    expect(t.replies.join("")).toContain(`i=${ID};OK`);
  });

  test.each([["d=A"], [`d=I,i=${ID}`]])("uppercase %s frees the image data", async (selector) => {
    const t = await uploaded();
    await t.write(kitty(`a=d,${selector},q=2`));
    expect(t.shown()).toBe(false);
    await t.write(`\x1b[H${kitty(`a=p,C=1,c=4,r=2,i=${ID}`)}`);
    expect(t.shown()).toBe(false);
    expect(t.replies.join("")).toContain("ENOENT:image not found");
  });
});

describe("Pictures placed by placeholder cells", () => {
  // Marks 0 to 40 from the protocol; 0487 is one xterm would give its own column.
  const MARKS = [..."\u0305\u030D\u030E\u0310\u0312\u033D\u033E\u033F\u0346\u034A\u034B\u034C\u0350\u0351\u0352\u0357\u035B\u0363\u0364\u0365\u0366\u0367\u0368\u0369\u036A\u036B\u036C\u036D\u036E\u036F\u0483\u0484\u0485\u0486\u0487\u0592\u0593\u0594\u0595\u0597\u0598"];
  const id = 0xb547e5;
  const cells = (row: number, cols: number) =>
    `\x1b[38;2;181;71;229m${Array.from({ length: cols }, (_, col) => `\u{10EEEE}${MARKS[row]}${MARKS[col]}`).join("")}\x1b[0m`;

  function open() {
    const term = new TerminalCtor({ cols: 60, rows: 10, allowProposedApi: true });
    const addon = new ImageAddonCtor();
    term.loadAddon(addon);
    const pictures = attachPictures(term, addon);
    const write = (data: string) => new Promise<void>((resolve) => term.write(data, resolve));
    const replies: string[] = [];
    term.onData((data) => replies.push(data));
    return { addon, pictures, replies, write };
  }

  test("a virtual placement is kept for its cells, not drawn at the cursor", async () => {
    const t = open();
    await t.write(cells(0, 41));
    expect(t.pictures.isMissingAt(40, 0)).toBe(true);
    await t.write(kitty(`a=T,U=1,q=2,f=100,i=${id},c=41,r=2`, PNG));
    expect(t.addon.getImageAtBufferCell(41, 0)).toBeUndefined();
    expect(t.pictures.isMissingAt(40, 0)).toBe(false);
  });

  test("a picture sent in pieces is still virtual", async () => {
    const t = open();
    await t.write(cells(0, 41) + kitty(`a=T,U=1,q=2,f=100,i=${id},c=41,r=2,m=1`, PNG.slice(0, 8)) + kitty("m=0", PNG.slice(8)));
    expect([t.pictures.isMissingAt(0, 0), t.addon.getImageAtBufferCell(41, 0)]).toEqual([false, undefined]);
  });

  test("its cells say where it goes, even when the top is scrolled off", async () => {
    const t = open();
    await t.write(`\x1b[1;3H${cells(1, 41)}|\x1b[2;3H${cells(2, 41)}|`);
    expect([...t.pictures.findPlacements().values()]).toEqual([
      { id, x: 2, y: -1, cols: 41, rows: 3, runs: [{ x: 2, y: 0, n: 41 }, { x: 2, y: 1, n: 41 }] },
    ]);
  });

  test("a virtual placement of a stored picture works and answers OK", async () => {
    const t = open();
    await t.write(cells(0, 41) + kitty(`a=t,f=100,i=${id}`, PNG) + kitty(`a=p,U=1,i=${id},c=41,r=2`));
    expect(t.pictures.isMissingAt(0, 0)).toBe(false);
    expect(t.replies).toEqual([`\x1b_Gi=${id};OK\x1b\\`, `\x1b_Gi=${id};OK\x1b\\`]);
  });

  test("an ordinary picture after a virtual one still draws at the cursor", async () => {
    const t = open();
    await t.write(kitty("a=T,U=1,q=2,f=100,i=1,c=4,r=2", PNG) + kitty("a=T,q=2,f=100", PNG));
    expect(t.addon.getImageAtBufferCell(0, 0)).toBeDefined();
  });
});
