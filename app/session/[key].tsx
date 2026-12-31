import Ionicons from "@expo/vector-icons/Ionicons";
import { Stack, router, useIsFocused, useLocalSearchParams } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { fleet, useFleet } from "../../src/fleet-store";
import { useSettings } from "../../src/settings";
import type { Selection } from "../../src/terminal/quote";
import { SelectionBar, TerminalInput, type TerminalInputHandle } from "../../src/terminal/TerminalInput";
import { TerminalView, type TerminalHandle, type TerminalMode } from "../../src/terminal/TerminalView";
import { SessionActions } from "../../src/ui/SessionActions";
import { SheetAction } from "../../src/ui/Sheet";
import { Sidebar } from "../../src/ui/Sidebar";
import { closeSidebar, focusSession, openSidebar, useSidebarOpen } from "../../src/ui/sidebar-state";
import { useKeyboardHeight } from "../../src/ui/keyboard";
import { agentTitle } from "../../src/ui/session-display";
import { colors, space } from "../../src/ui/theme";

// The sidebar outlives a switch to another terminal; everything about one terminal starts over.
export default function SessionScreen() {
  const { key } = useLocalSearchParams<{ key: string }>();
  const isOpen = useSidebarOpen();
  const isFocused = useIsFocused();
  useEffect(() => (isFocused ? focusSession() : undefined), [isFocused]);
  return (
    <View style={styles.screen}>
      <Session key={key} sessionKey={key} />
      <Sidebar open={isOpen && isFocused} terminal={key} />
    </View>
  );
}

function Session({ sessionKey: key }: { sessionKey: string }) {
  const isSidebarOpen = useSidebarOpen();
  useFleet();
  const settings = useSettings();
  // The session stays while its machine reconnects; only the connection comes and goes.
  const session = fleet.snapshot().sessions.find((s) => s.key === key);
  const conn = fleet.route(key)?.conn ?? null;
  const t = session?.terminal;
  const live = t?.state === "live";
  const [view, setView] = useState<TerminalMode>(settings.defaultMode);
  const [actions, setActions] = useState(false);
  const [selected, setSelected] = useState<Selection | null>(null);
  const terminal = useRef<TerminalHandle>(null);
  const input = useRef<TerminalInputHandle>(null);
  const insets = useSafeAreaInsets();
  const keyboard = useKeyboardHeight();

  const back = () => (router.canGoBack() ? router.back() : router.replace("/"));

  const seen = useRef(false);
  const title = useRef("Session");
  if (session) title.current = agentTitle(session);
  const reachable = !!fleet.targetOf(key);
  useEffect(() => {
    if (session) seen.current = true;
    else if (seen.current && reachable) {
      const t = setTimeout(back, 0);
      return () => clearTimeout(t);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [!!session, reachable]);

  const wasLive = useRef(false);
  useEffect(() => {
    if (t?.state === "live") wasLive.current = true;
    else if (wasLive.current && t?.state === "finished") {
      wasLive.current = false;
      const timer = setTimeout(back, 0);
      return () => clearTimeout(timer);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [t?.state]);

  const headerButtons = (
    <View style={styles.header}>
      <Pressable hitSlop={10} onPress={isSidebarOpen ? closeSidebar : openSidebar} accessibilityRole="button" accessibilityLabel={isSidebarOpen ? "Hide the sidebar" : "Open the sidebar"}>
        <Ionicons name="list-outline" size={24} color={colors.text} />
      </Pressable>
      <Pressable hitSlop={10} onPress={() => setActions(true)} disabled={!session} accessibilityRole="button" accessibilityLabel="Session actions">
        <Ionicons name="ellipsis-vertical" size={22} color={colors.text} />
      </Pressable>
    </View>
  );

  return (
    <View style={[styles.screen, { paddingBottom: keyboard }]}>
      <Stack.Screen
        options={{
          title: title.current,
          headerRight: () => headerButtons,
          // See app/index.tsx: no light Liquid Glass pill behind the button on iOS 26.
          unstable_headerRightItems: () => [{ type: "custom", element: headerButtons, hidesSharedBackground: true }],
        }}
      />
      {t && session ? (
        <TerminalView
          ref={terminal}
          conn={conn}
          address={session.address}
          cols={t.cols}
          rows={t.rows}
          pid={t.pid}
          mode={view}
          fontSize={settings.fontSize}
          onTap={() => input.current?.openKeyboard()}
          onSwipeRight={openSidebar}
          onSelect={setSelected}
        />
      ) : (
        <View style={styles.gone}>
          <Text style={styles.muted}>{reachable ? "This session has ended." : "Reconnecting…"}</Text>
        </View>
      )}
      {live && session ? (
        <TerminalInput ref={input} sessionKey={key} terminal={terminal} keyboardHeight={keyboard} selected={selected} />
      ) : (
        <>
          {selected && <SelectionBar selected={selected} terminal={terminal} />}
          <View style={{ height: Math.max(insets.bottom, space.sm) }} />
        </>
      )}
      <SessionActions session={actions ? session ?? null : null} onClose={() => setActions(false)}>
        <SheetAction
          label={view === "fit" ? "Desktop size" : "Phone size"}
          detail={view === "fit" ? "Its own size, scaled down; pinch to zoom" : "Reflow it to fit the phone"}
          onPress={() => {
            setActions(false);
            setView((m) => (m === "fit" ? "full" : "fit"));
          }}
        />
      </SessionActions>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  header: { flexDirection: "row", alignItems: "center", gap: 20 },
  gone: { flex: 1, alignItems: "center", justifyContent: "center" },
  muted: { color: colors.muted },
});
