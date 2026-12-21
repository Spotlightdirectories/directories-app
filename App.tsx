import { useState } from "react";
import { View } from "react-native";
import { StatusBar } from "expo-status-bar";
import { NavigationContainer } from "@react-navigation/native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import OfflineBanner from "./src/components/OfflineBanner";
import RootNavigator from "./src/navigation/RootNavigator";
import { navigationRef } from "./src/navigation/navigationRef";
import BottomNav from "./src/components/BottomNav";
import AnimatedIntro from "./src/components/AnimatedIntro";
import * as SplashScreen from "expo-splash-screen";

// Keep the phone's still start-up screen up until our animated one is ready.
SplashScreen.preventAutoHideAsync().catch(() => {});

export default function App() {
  // The name of the screen being shown, so the bottom bar knows which version to show.
  const [routeName, setRouteName] = useState<string | null>(null);
  const [introDone, setIntroDone] = useState(false);
  const update = () => setRouteName(navigationRef.getCurrentRoute()?.name ?? null);

  return (
    <SafeAreaProvider>
      <View style={{ flex: 1, backgroundColor: "#000" }}>
        <OfflineBanner />
        <View style={{ flex: 1 }}>
          <NavigationContainer ref={navigationRef} onReady={update} onStateChange={update}>
            <RootNavigator />
            <StatusBar style="light" />
          </NavigationContainer>
        </View>
        <BottomNav routeName={routeName} />
        {!introDone && <AnimatedIntro onDone={() => setIntroDone(true)} />}
      </View>
    </SafeAreaProvider>
  );
}
