import { expect, test } from "vitest";
import type { Layout, Screen } from "../src/definition/layout";
import { readDraft, saveDraft } from "../src/terminal/drafts";
import { addModProps, closeSidebar, findSidebarScreen, focusSession, isSessionFocused, openSidebar } from "../src/ui/sidebar-state";

const list: Screen = { type: "block", id: "list", content: { mod: "tabs", props: { a: 1 } } };

test("each terminal keeps its own draft, and an emptied one is gone", () => {
  saveDraft("c:t1", "one");
  saveDraft("c:t2", "two");
  saveDraft("c:t1", "");
  expect([readDraft("c:t1"), readDraft("c:t2"), readDraft("c:t3")]).toEqual(["", "two", ""]);
});

test("the sidebar shows the layout's first tab, or its only screen", () => {
  const tabs: Layout = { root: { type: "tabs", id: "main", children: [{ id: "tabs", title: "Tabs", icon: "list", screen: list }] } };
  expect(findSidebarScreen(tabs)).toEqual({ ...list, title: "Tabs" });
  expect(findSidebarScreen({ root: list })).toEqual(list);
  expect(findSidebarScreen({ root: { type: "tabs", id: "main", children: [] } })).toBeNull();
});

test("added props reach every mod and keep the ones it had", () => {
  const column: Screen = { type: "column", id: "c", children: [list] };
  expect(addModProps(column, { current: "c:t1" })).toEqual({ ...column, children: [{ ...list, content: { mod: "tabs", props: { a: 1, current: "c:t1" } } }] });
});

test("leaving a terminal screen closes its sidebar, and a new one in front stays in front", () => {
  const leaveFirst = focusSession();
  openSidebar();
  const leaveSecond = focusSession();
  leaveFirst();
  expect([isSessionFocused(), closeSidebar()]).toEqual([true, false]);
  leaveSecond();
  expect(isSessionFocused()).toBe(false);
});
