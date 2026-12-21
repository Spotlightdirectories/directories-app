// ===============================================================
// src/components/AnimatedIntro.tsx
//
// The Spotlight start-up video (3 sec, silent, black background).
// The phone's own start-up screen is plain black, so this picks up
// seamlessly: the video plays, then fades away to reveal the app.
// Safety net: if the video cannot play for any reason, the app is
// shown after a few seconds anyway -- the intro can never block it.
// ===============================================================

import { useEffect, useRef } from "react";
import { Animated, StyleSheet } from "react-native";
import { useVideoPlayer, VideoView } from "expo-video";
import * as SplashScreen from "expo-splash-screen";

export default function AnimatedIntro({ onDone }: { onDone: () => void }) {
  const fade = useRef(new Animated.Value(1)).current;
  const finished = useRef(false);

  const player = useVideoPlayer(require("../../assets/intro.mp4"), (p) => {
    p.muted = true;
    p.loop = false;
    p.play(); // starts as soon as the video is ready
  });

  useEffect(() => {
    const finish = () => {
      if (finished.current) return;
      finished.current = true;
      SplashScreen.hideAsync().catch(() => {});
      Animated.timing(fade, { toValue: 0, duration: 350, useNativeDriver: true }).start(() => onDone());
    };
    const endSub = player.addListener("playToEnd", finish);
    const statusSub = player.addListener("statusChange", ({ status }) => {
      if (status === "readyToPlay") {
        // Video is ready: take down the plain black start-up screen and play.
        SplashScreen.hideAsync().catch(() => {});
      } else if (status === "error") {
        finish();
      }
    });
    // Safety nets: never let the intro hold up the app.
    const hideTimer = setTimeout(() => { SplashScreen.hideAsync().catch(() => {}); }, 1500);
    const endTimer = setTimeout(finish, 5000);
    return () => {
      endSub.remove();
      statusSub.remove();
      clearTimeout(hideTimer);
      clearTimeout(endTimer);
    };
  }, []);

  return (
    <Animated.View style={[StyleSheet.absoluteFill, styles.wrap, { opacity: fade }]} pointerEvents="none">
      <VideoView
        player={player}
        style={StyleSheet.absoluteFill}
        contentFit="contain"
        nativeControls={false}
      />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrap: { backgroundColor: "#000000", zIndex: 999, elevation: 999 },
});
