// Whether the terminal screen's sidebar is open, and what it shows: the
// layout's first screen, the same list the app opens on.
import { useSyncExternalStore } from "react";
import type { Layout, LayoutNode, Screen } from "../definition/layout";

let isOpen = false;
const listeners = new Set<() => void>();

function setOpen(next: boolean) {
  if (isOpen === next) return;
  isOpen = next;
  listeners.forEach((l) => l());
}

export const openSidebar = () => setOpen(true);

/** Closes it; false when it was already closed, as a Back press handler wants. */
export function closeSidebar(): boolean {
  const wasOpen = isOpen;
  setOpen(false);
  return wasOpen;
}

// The terminal screens in front: one, or for a moment two while one replaces another.
const focused = new Set<object>();

/** Marks a terminal screen as in front until the returned function runs, which also closes the sidebar. */
export function focusSession(): () => void {
  const screen = {};
  focused.add(screen);
  return () => {
    focused.delete(screen);
    closeSidebar();
  };
}

export const isSessionFocused = () => focused.size > 0;

export function useSidebarOpen(): boolean {
  return useSyncExternalStore((l) => (listeners.add(l), () => listeners.delete(l)), () => isOpen);
}

export function findSidebarScreen(layout: Layout): Screen | null {
  if (layout.root.type !== "tabs") return layout.root;
  const first = layout.root.children[0];
  return first ? { ...first.screen, title: first.screen.title ?? first.title } : null;
}

/** The same node with these props added to every mod it lays out (not its header). */
export function addModProps<T extends LayoutNode>(node: T, props: Record<string, unknown>): T {
  if (node.type === "block") return { ...node, content: { ...node.content, props: { ...node.content.props, ...props } } };
  return { ...node, children: node.children.map((c) => addModProps(c, props)) };
}
