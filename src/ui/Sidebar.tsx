// The agents list over a terminal: swipe right on the terminal to open it,
// swipe left, tap beside it, or press Back to close it.
import { useEffect, useMemo, useState } from "react";
import { BackHandler, Keyboard, Pressable, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { GestureDetector, usePanGesture, type PanGestureConfig } from "react-native-gesture-handler";
import Animated, { ReduceMotion, useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { scheduleOnRN } from "react-native-worklets";
import { useDefinition } from "../definition/controller";
import { useAppData } from "../mods/app-data";
import { VisibleContext } from "../mods/visible";
import { LayoutView } from "./mods/LayoutView";
import { ModBlock } from "./mods/ModBlock";
import { addModProps, closeSidebar, findSidebarScreen } from "./sidebar-state";

const SLIDE = { duration: 200, reduceMotion: ReduceMotion.System };

export function Sidebar({ open, terminal }: { open: boolean; terminal: string }) {
  const def = useDefinition();
  const { theme: t } = useAppData();
  const insets = useSafeAreaInsets();
  const width = Math.min(useWindowDimensions().width * 0.88, 420);
  // How much of it shows, 0 to 1.
  const shown = useSharedValue(0);
  // The list starts on the first open and then keeps running, so later opens are instant.
  const [isStarted, setStarted] = useState(false);

  const layout = def.layouts[def.settings.layout] ?? def.layouts.main;
  const screen = useMemo(() => {
    const found = layout ? findSidebarScreen(layout) : null;
    return found && addModProps(found, { current: terminal });
  }, [layout, terminal]);
  const isShowing = open && screen !== null;
  const isOpen = useSharedValue(isShowing);

  useEffect(() => {
    isOpen.set(isShowing);
    shown.set(withTiming(isShowing ? 1 : 0, SLIDE));
    if (!isShowing) return;
    setStarted(true);
    Keyboard.dismiss();
    const sub = BackHandler.addEventListener("hardwareBackPress", closeSidebar);
    return () => sub.remove();
  }, [isShowing, isOpen, shown]);

  const panConfig = useMemo(
    (): PanGestureConfig => ({
      enabled: isOpen,
      activeOffsetX: -12,
      failOffsetX: 12,
      failOffsetY: [-12, 12],
      onUpdate: (e) => {
        "worklet";
        shown.set(Math.max(0, Math.min(1, 1 + e.translationX / width)));
      },
      onDeactivate: (e) => {
        "worklet";
        const isClosing = !e.canceled && (e.translationX < -width / 3 || e.velocityX < -500);
        // It may have been closed another way during the drag.
        shown.set(withTiming(isOpen.get() && !isClosing ? 1 : 0, SLIDE));
        if (isClosing) scheduleOnRN(closeSidebar);
      },
    }),
    [isOpen, shown, width],
  );
  const pan = usePanGesture(panConfig);

  const backdropStyle = useAnimatedStyle(() => ({ opacity: shown.get() }));
  const panelStyle = useAnimatedStyle(() => ({ transform: [{ translateX: (shown.get() - 1) * width }] }));

  if (!isStarted || !screen) return null;

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents={open ? "auto" : "none"} accessibilityElementsHidden={!open} importantForAccessibility={open ? "auto" : "no-hide-descendants"}>
      <Animated.View style={[StyleSheet.absoluteFill, styles.backdrop, backdropStyle]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={closeSidebar} accessibilityRole="button" accessibilityLabel="Close the sidebar" />
      </Animated.View>
      <GestureDetector gesture={pan}>
        <Animated.View style={[styles.panel, { width, backgroundColor: t.background, borderColor: t.border, paddingBottom: insets.bottom }, panelStyle]}>
          <VisibleContext.Provider value={open}>
            <View style={[styles.header, { borderColor: t.border }]}>
              <Text style={[styles.title, { color: t.foreground }]} numberOfLines={1}>
                {screen.title ?? ""}
              </Text>
              {screen.header && <ModBlock mod={screen.header.mod} props={screen.header.props ?? {}} copyId="sidebar/header" />}
            </View>
            <LayoutView node={screen} screen="sidebar" />
          </VisibleContext.Provider>
        </Animated.View>
      </GestureDetector>
    </View>
  );
}

const styles = StyleSheet.create({
  backdrop: { backgroundColor: "rgba(0,0,0,0.5)" },
  panel: { position: "absolute", top: 0, bottom: 0, left: 0, borderRightWidth: StyleSheet.hairlineWidth },
  header: { minHeight: 48, flexDirection: "row", alignItems: "center", paddingLeft: 16, paddingRight: 8, borderBottomWidth: StyleSheet.hairlineWidth },
  title: { flex: 1, fontSize: 17, fontWeight: "600" },
});
