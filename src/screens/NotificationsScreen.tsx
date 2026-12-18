// ===============================================================
// src/screens/NotificationsScreen.tsx
//
// "What's new / what needs you" for customers and vendors. Same list
// as the website's bell. Opening the screen tells the database the
// person has looked, so the red count clears. Items about plans or
// verification are information only (no payment links in the app).
// ===============================================================

import { useCallback, useState } from "react";
import { View, Text, FlatList, TouchableOpacity, StyleSheet, ActivityIndicator } from "react-native";
import { FontAwesome6 } from "@expo/vector-icons";
import { useNavigation, useFocusEffect } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import type { RootStackParamList } from "../navigation/RootNavigator";
import { refreshNotifications, markNotificationsSeen, timeAgo, type AppNotification } from "../lib/notifications";
import SpotlightMark from "../components/SpotlightMark";
import { colors } from "../theme/colors";

type Nav = NativeStackNavigationProp<RootStackParamList, "Notifications">;

function routeFor(item: AppNotification): { name: keyof RootStackParamList; params?: any } | null {
  switch (item.target) {
    case "vendor_visit_requests":
    case "vendor_quote_requests": return { name: "VisitRequestsReceived" };
    case "vendor_overview": return { name: "DashboardHome" };
    case "vendor_listings": return { name: "Products" };
    case "vendor_profile": return { name: "ProfileEdit" };
    case "customer_visit_requests": return { name: "MyVisitRequests" };
    case "customer_quote_requests": return { name: "MyQuoteRequests" };
    case "vendor_page": return item.ref ? { name: "VendorProfile", params: { slug: item.ref } } : null;
    default: return null; // verification / plan: information only
  }
}

export default function NotificationsScreen() {
  const navigation = useNavigation<Nav>();
  const [loading, setLoading] = useState(true);
  const [items, setItems] = useState<AppNotification[]>([]);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      (async () => {
        const s = await refreshNotifications(true);
        if (!active) return;
        setItems(s.items); // keep the "new" highlight for this visit
        setLoading(false);
        markNotificationsSeen();
      })();
      return () => { active = false; };
    }, [])
  );

  function handleBack() {
    if (navigation.canGoBack()) navigation.goBack();
    else navigation.reset({ index: 0, routes: [{ name: "Home" }] });
  }

  function open(item: AppNotification) {
    const r = routeFor(item);
    if (r) (navigation as any).navigate(r.name, r.params);
  }

  return (
    <View style={styles.container}>
      <View style={styles.topRow}>
        <TouchableOpacity onPress={handleBack}><Text style={styles.back}>‹ Back</Text></TouchableOpacity>
        <SpotlightMark size={22} />
        <View style={{ width: 50 }} />
      </View>
      <Text style={styles.title}>Notifications</Text>

      {loading ? (
        <View style={styles.center}><ActivityIndicator color={colors.primary} /></View>
      ) : items.length === 0 ? (
        <View style={styles.center}><Text style={styles.empty}>You&apos;re all caught up.</Text></View>
      ) : (
        <FlatList
          data={items}
          keyExtractor={(i) => i.id}
          contentContainerStyle={{ paddingBottom: 100 }}
          renderItem={({ item }) => {
            const tappable = !!routeFor(item);
            return (
              <TouchableOpacity
                activeOpacity={tappable ? 0.7 : 1}
                onPress={() => open(item)}
                style={[styles.row, item.unread && styles.rowUnread]}
              >
                <View style={{ flex: 1 }}>
                  <Text style={styles.rowTitle}>{item.action ? "• " : ""}{item.title}</Text>
                  {!!item.body && <Text style={styles.rowBody}>{item.body}</Text>}
                  {!item.action && <Text style={styles.rowTime}>{timeAgo(item.at)}</Text>}
                </View>
                {tappable && <FontAwesome6 name="chevron-right" size={12} color={colors.textSecondary} />}
              </TouchableOpacity>
            );
          }}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.dark, paddingHorizontal: 16, paddingTop: 50 },
  topRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 14 },
  back: { color: colors.primary, fontSize: 15, fontWeight: "600" },
  title: { color: colors.white, fontSize: 22, fontWeight: "700", marginBottom: 12 },
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  empty: { color: colors.textSecondary, fontSize: 14 },
  row: { flexDirection: "row", alignItems: "center", gap: 10, padding: 14, borderRadius: 10, backgroundColor: "#141414", borderWidth: 1, borderColor: colors.border, marginBottom: 10, borderLeftWidth: 3, borderLeftColor: "transparent" },
  rowUnread: { borderLeftColor: colors.primary, backgroundColor: "#1c1a12" },
  rowTitle: { color: colors.white, fontSize: 14, fontWeight: "700" },
  rowBody: { color: colors.textSecondary, fontSize: 12, marginTop: 3 },
  rowTime: { color: colors.textSecondary, fontSize: 11, marginTop: 4 },
});
