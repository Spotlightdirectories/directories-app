// ===============================================================
// src/components/AnimatedIntro.tsx
//
// Short animated start-up screen. The phone's own (still) start-up
// screen shows the Spotlight bulb on a dark background; this picks up
// from the exact same picture, gives the bulb a gentle pulse, then
// fades away to reveal the app. Plays once per app launch (~1.6 sec).
// ===============================================================

import { useEffect, useRef } from "react";
import { Animated, Easing, Image, StyleSheet, View } from "react-native";
import * as SplashScreen from "expo-splash-screen";

export default function AnimatedIntro({ onDone }: { onDone: () => void }) {
  const scale = useRef(new Animated.Value(1)).current;
  const fade = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    // Hide the phone's still start-up screen only once this one is drawn,
    // so there is no flash between the two.
    const hide = setTimeout(() => { SplashScreen.hideAsync().catch(() => {}); }, 50);
    Animated.sequence([
      Animated.timing(scale, { toValue: 1.12, duration: 600, easing: Easing.out(Easing.quad), useNativeDriver: true }),
      Animated.timing(scale, { toValue: 1, duration: 450, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
      Animated.timing(fade, { toValue: 0, duration: 350, useNativeDriver: true }),
    ]).start(() => onDone());
    return () => clearTimeout(hide);
  }, []);

  return (
    <Animated.View style={[StyleSheet.absoluteFill, styles.wrap, { opacity: fade }]} pointerEvents="none">
      <View style={styles.center}>
        <Animated.Image
          source={require("../../assets/splash-icon.png")}
          style={[styles.logo, { transform: [{ scale }] }]}
          resizeMode="contain"
        />
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrap: { backgroundColor: "#0F0F0F", zIndex: 999, elevation: 999 },
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  logo: { width: 200, height: 200 },
});
