// Web pages and other apps can open this app by link. A link could show any mod
// with props of its choosing, commands included, so none reaches a screen: the
// app starts at home, or comes forward as it was.
export function redirectSystemPath({ initial }: { path: string; initial: boolean }) {
  return initial ? "/" : null;
}
