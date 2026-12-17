// A handle on the app's navigation so the bottom bar (which lives outside the
// screens) can move between them.
import { createNavigationContainerRef } from "@react-navigation/native";
import type { RootStackParamList } from "./RootNavigator";

export const navigationRef = createNavigationContainerRef<RootStackParamList>();
