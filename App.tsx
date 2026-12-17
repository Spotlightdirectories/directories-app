import { useState } from "react";
import { View } from "react-native";
import { StatusBar } from "expo-status-bar";
import { NavigationContainer } from "@react-navigation/native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import OfflineBanner from "./src/components/OfflineBanner";
import RootNavigator from "./src/navigation/RootNavigator";
import { navigationRef } from "./src/navigation/navigationRef";
import BottomNav from "./src/components/BottomNav";

export default function App() {
  // The name of the screen being shown, so the bottom bar knows which version to show.
  const [routeName, setRouteName] = useState<string | null>(null);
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
      </View>
    </SafeAreaProvider>
  );
}
