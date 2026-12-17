// ===============================================================
// src/components/BottomNav.tsx
//
// The fixed bottom bar. It sits under the screens (never scrolls with
// them) and changes with where the person is:
//   - Customer / visitor areas:  Home · Saved · Requests · Account
//   - Vendor dashboard areas:    Dashboard · Products · Services · Insights · Account
// Hidden on the login / sign-up screens and while the keyboard is open.
//
// Tapping a tab starts that area fresh (so the back button always has
// somewhere sensible to go: customer tabs go back to Home, vendor tabs
// go back to the Dashboard) instead of piling up screens.
// ===============================================================

import { useEffect, useState } from "react";
import { View, Text, TouchableOpacity, StyleSheet, Keyboard, Modal, Pressable, Alert } from "react-native";
import { FontAwesome6 } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { navigationRef } from "../navigation/navigationRef";
import { supabase } from "../lib/supabase";
import { colors } from "../theme/colors";

const HIDDEN_ON = ["AccountType", "VendorLogin", "CustomerLogin", "CustomerSignup", "LoggedIn"];

const VENDOR_ROUTES = ["DashboardHome", "Products", "Services", "Insights", "Portfolio", "VisitRequestsReceived", "ProfileEdit", "Settings"];

type Tab = { key: string; label: string; icon: string };

const CUSTOMER_TABS: Tab[] = [
  { key: "home", label: "Home", icon: "house" },
  { key: "saved", label: "Saved", icon: "heart" },
  { key: "requests", label: "Requests", icon: "inbox" },
  { key: "account", label: "Account", icon: "user" },
];
const VENDOR_TABS: Tab[] = [
  { key: "dashboard", label: "Dashboard", icon: "gauge" },
  { key: "products", label: "Products", icon: "box" },
  { key: "services", label: "Services", icon: "screwdriver-wrench" },
  { key: "insights", label: "Insights", icon: "chart-line" },
  { key: "vaccount", label: "Account", icon: "user" },
];

function activeCustomerTab(route: string): string {
  if (route === "Favorites") return "saved";
  if (["MyInquiries", "MyVisitRequests", "MyQuoteRequests"].includes(route)) return "requests";
  if (["CustomerDashboard", "MyReviews", "SearchHistory", "RecentlyViewed"].includes(route)) return "account";
  return "home";
}
function activeVendorTab(route: string): string {
  if (route === "DashboardHome") return "dashboard";
  if (route === "Products") return "products";
  if (route === "Services") return "services";
  if (route === "Insights") return "insights";
  return "vaccount";
}

// Start an area fresh: back goes to `base` (or nowhere, if the target is the base).
function startAt(base: string, target?: string) {
  if (!navigationRef.isReady()) return;
  const routes: any[] = target && target !== base ? [{ name: base }, { name: target }] : [{ name: base }];
  navigationRef.reset({ index: routes.length - 1, routes });
}

type Sheet = null | "requests" | "vendorAccount";

export default function BottomNav({ routeName }: { routeName: string | null }) {
  const insets = useSafeAreaInsets();
  const [keyboardUp, setKeyboardUp] = useState(false);
  const [sheet, setSheet] = useState<Sheet>(null);

  useEffect(() => {
    const a = Keyboard.addListener("keyboardDidShow", () => setKeyboardUp(true));
    const b = Keyboard.addListener("keyboardDidHide", () => setKeyboardUp(false));
    return () => { a.remove(); b.remove(); };
  }, []);

  if (!routeName || HIDDEN_ON.includes(routeName) || keyboardUp) return null;

  const isVendor = VENDOR_ROUTES.includes(routeName);
  const tabs = isVendor ? VENDOR_TABS : CUSTOMER_TABS;
  const active = isVendor ? activeVendorTab(routeName) : activeCustomerTab(routeName);

  // Is the person signed in with a customer profile?
  async function customerRowExists(): Promise<{ session: boolean; customer: boolean; vendor: boolean }> {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return { session: false, customer: false, vendor: false };
      const uid = session.user.id;
      const [{ data: c }, { data: v }] = await Promise.all([
        supabase.from("customers").select("id").eq("auth_user_id", uid).maybeSingle(),
        supabase.from("vendors").select("id").eq("auth_user_id", uid).maybeSingle(),
      ]);
      return { session: true, customer: !!c, vendor: !!v };
    } catch {
      return { session: false, customer: false, vendor: false };
    }
  }

  async function needCustomer(): Promise<boolean> {
    const s = await customerRowExists();
    if (s.customer) return true;
    if (!s.session) {
      if (navigationRef.isReady()) (navigationRef as any).navigate("CustomerLogin", { reason: "continue" });
    } else {
      Alert.alert("Customer account needed", "Please log in with a customer account to use this. You can switch from the login screen.");
    }
    return false;
  }

  // Tapping the tab you are already on does nothing (so a search or scroll is not wiped).
  const ROOT_OF: Record<string, string> = {
    home: "Home", saved: "Favorites", account: "CustomerDashboard",
    dashboard: "DashboardHome", products: "Products", services: "Services", insights: "Insights",
  };

  async function press(key: string) {
    setSheet(null);
    if (ROOT_OF[key] && ROOT_OF[key] === routeName) return;
    switch (key) {
      case "home": startAt("Home"); break;
      case "saved": if (await needCustomer()) startAt("Home", "Favorites"); break;
      case "requests": if (await needCustomer()) setSheet("requests"); break;
      case "account": {
        const s = await customerRowExists();
        if (!s.session) { if (navigationRef.isReady()) (navigationRef as any).navigate("AccountType"); break; }
        if (s.customer) startAt("Home", "CustomerDashboard");
        else if (s.vendor) startAt("DashboardHome");
        break;
      }
      case "dashboard": startAt("DashboardHome"); break;
      case "products": startAt("DashboardHome", "Products"); break;
      case "services": startAt("DashboardHome", "Services"); break;
      case "insights": startAt("DashboardHome", "Insights"); break;
      case "vaccount": setSheet("vendorAccount"); break;
    }
  }

  async function logout() {
    setSheet(null);
    try { await supabase.auth.signOut(); } catch { /* still leave */ }
    startAt("Home");
  }

  function sheetItem(label: string, icon: string, onPress: () => void, color: string = colors.white) {
    return (
      <TouchableOpacity key={label} style={styles.sheetItem} onPress={onPress}>
        <FontAwesome6 name={icon as any} size={15} color={color} />
        <Text style={[styles.sheetText, { color }]}>{label}</Text>
      </TouchableOpacity>
    );
  }

  return (
    <>
      <View style={[styles.bar, { paddingBottom: Math.max(insets.bottom, 6) }]}>
        {tabs.map((t) => {
          const on = t.key === active;
          return (
            <TouchableOpacity key={t.key} style={styles.tab} onPress={() => press(t.key)} accessibilityLabel={t.label}>
              <FontAwesome6 name={t.icon as any} size={19} color={on ? colors.primary : colors.textSecondary} solid={on} />
              <Text style={[styles.label, { color: on ? colors.primary : colors.textSecondary }]}>{t.label}</Text>
            </TouchableOpacity>
          );
        })}
      </View>

      <Modal visible={sheet !== null} transparent animationType="fade" onRequestClose={() => setSheet(null)}>
        <Pressable style={styles.backdrop} onPress={() => setSheet(null)}>
          <Pressable style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, 12) + 56 }]} onPress={() => {}}>
            {sheet === "requests" && (
              <>
                {sheetItem("My Inquiries", "comments", () => { setSheet(null); startAt("Home", "MyInquiries"); })}
                {sheetItem("Visit Requests", "shield-heart", () => { setSheet(null); startAt("Home", "MyVisitRequests"); })}
                {sheetItem("Quote Requests", "file-invoice-dollar", () => { setSheet(null); startAt("Home", "MyQuoteRequests"); })}
              </>
            )}
            {sheet === "vendorAccount" && (
              <>
                {sheetItem("Edit Profile", "pen", () => { setSheet(null); startAt("DashboardHome", "ProfileEdit"); })}
                {sheetItem("Visit Requests", "shield-heart", () => { setSheet(null); startAt("DashboardHome", "VisitRequestsReceived"); })}
                {sheetItem("Portfolio", "images", () => { setSheet(null); startAt("DashboardHome", "Portfolio"); })}
                {sheetItem("Settings", "gear", () => { setSheet(null); startAt("DashboardHome", "Settings"); })}
                {sheetItem("Browse Spotlight", "house", () => { setSheet(null); startAt("Home"); })}
                {sheetItem("Log Out", "right-from-bracket", logout, "#ef4444")}
              </>
            )}
          </Pressable>
        </Pressable>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: "row", backgroundColor: "#0f0f0f", borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 8 },
  tab: { flex: 1, alignItems: "center", justifyContent: "center", gap: 3 },
  label: { fontSize: 10, fontWeight: "600" },
  backdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.5)", justifyContent: "flex-end" },
  sheet: { backgroundColor: "#141414", borderTopLeftRadius: 16, borderTopRightRadius: 16, borderWidth: 1, borderColor: colors.border, paddingTop: 10, paddingHorizontal: 12 },
  sheetItem: { flexDirection: "row", alignItems: "center", gap: 14, paddingVertical: 14, paddingHorizontal: 12 },
  sheetText: { fontSize: 15, fontWeight: "600" },
});
