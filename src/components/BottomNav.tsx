// ===============================================================
// src/components/BottomNav.tsx
//
// The fixed bottom bar. It sits under the screens (never scrolls with
// them). Which version shows depends on HOW THE PERSON IS USING THE APP,
// not on the single screen they are on:
//   - Vendor mode:              Home · Dashboard · Products · Services · Account
//   - Customer / visitor mode:  Home · Saved · Requests · Account
// Vendor mode starts when they open a vendor screen (e.g. after a vendor
// login) and stays, even on Home or Search. Customer mode starts when
// they open a customer screen. The mode is remembered on the phone and
// cleared when they log out. Hidden on the login / sign-up screens and
// while the keyboard is open.
//
// Tapping a tab starts that area fresh (so the back button always has
// somewhere sensible to go: customer tabs go back to Home, vendor tabs
// go back to the Dashboard) instead of piling up screens.
// ===============================================================

import { useEffect, useState } from "react";
import { View, Text, TouchableOpacity, StyleSheet, Keyboard, Modal, Pressable, Alert } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { FontAwesome6 } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { navigationRef } from "../navigation/navigationRef";
import { supabase } from "../lib/supabase";
import { colors } from "../theme/colors";
import { useNotifications, refreshNotifications, clearNotifications } from "../lib/notifications";

const MODE_KEY = "spotlight_nav_mode";
const HIDDEN_ON = ["AccountType", "VendorLogin", "CustomerLogin", "CustomerSignup", "LoggedIn"];

const VENDOR_ROUTES = ["DashboardHome", "Products", "Services", "Insights", "Portfolio", "VisitRequestsReceived", "ProfileEdit", "Settings"];
const CUSTOMER_ROUTES = ["CustomerDashboard", "Favorites", "MyReviews", "RecentlyViewed", "MyInquiries", "MyVisitRequests", "MyQuoteRequests", "SearchHistory"];

type Mode = "vendor" | "customer";
type Tab = { key: string; label: string; icon: string };

const CUSTOMER_TABS: Tab[] = [
  { key: "home", label: "Home", icon: "house" },
  { key: "saved", label: "Saved", icon: "heart" },
  { key: "requests", label: "Requests", icon: "inbox" },
  { key: "account", label: "Account", icon: "user" },
];
const VENDOR_TABS: Tab[] = [
  { key: "vhome", label: "Home", icon: "house" },
  { key: "dashboard", label: "Dashboard", icon: "gauge" },
  { key: "products", label: "Products", icon: "box" },
  { key: "services", label: "Services", icon: "screwdriver-wrench" },
  { key: "vaccount", label: "Account", icon: "user" },
];

function activeCustomerTab(route: string): string {
  if (route === "Favorites") return "saved";
  if (["MyInquiries", "MyVisitRequests", "MyQuoteRequests"].includes(route)) return "requests";
  if (["CustomerDashboard", "MyReviews", "SearchHistory", "RecentlyViewed", "Notifications"].includes(route)) return "account";
  return "home";
}
function activeVendorTab(route: string): string {
  if (route === "DashboardHome") return "dashboard";
  if (route === "Products") return "products";
  if (route === "Services") return "services";
  if (VENDOR_ROUTES.includes(route) || route === "Notifications") return "vaccount"; // Insights, Portfolio, Profile, Settings, Requests, Notifications
  return "vhome";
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
  const [mode, setMode] = useState<Mode>("customer");
  const [hasCustomer, setHasCustomer] = useState(false);
  const notif = useNotifications();

  useEffect(() => {
    const a = Keyboard.addListener("keyboardDidShow", () => setKeyboardUp(true));
    const b = Keyboard.addListener("keyboardDidHide", () => setKeyboardUp(false));
    return () => { a.remove(); b.remove(); };
  }, []);

  // Logging out (anywhere in the app) resets the mode.
  useEffect(() => {
    const { data } = supabase.auth.onAuthStateChange((event) => {
      if (event === "SIGNED_OUT") {
        clearNotifications();
        setMode("customer");
        AsyncStorage.removeItem(MODE_KEY).catch(() => {});
      }
    });
    return () => data.subscription.unsubscribe();
  }, []);

  // Keep the red count fresh as people move around (at most once a minute).
  useEffect(() => {
    if (routeName && routeName !== "Notifications" && !HIDDEN_ON.includes(routeName)) refreshNotifications();
  }, [routeName]);

  // Work out the mode whenever the screen changes.
  useEffect(() => {
    if (!routeName) return;
    let cancelled = false;
    (async () => {
      try {
        const { data: { session } } = await supabase.auth.getSession();
        if (cancelled) return;
        if (!session) { setMode("customer"); AsyncStorage.removeItem(MODE_KEY).catch(() => {}); return; }
        if (VENDOR_ROUTES.includes(routeName)) { setMode("vendor"); AsyncStorage.setItem(MODE_KEY, "vendor").catch(() => {}); return; }
        if (CUSTOMER_ROUTES.includes(routeName)) { setMode("customer"); AsyncStorage.setItem(MODE_KEY, "customer").catch(() => {}); return; }
        // A neutral screen (Home, search, a profile...): keep the remembered mode.
        const stored = await AsyncStorage.getItem(MODE_KEY);
        if (cancelled) return;
        if (stored === "vendor" || stored === "customer") { setMode(stored); return; }
        // Nothing remembered yet (e.g. already logged in before this update): a vendor-only account is a vendor.
        const uid = session.user.id;
        const [{ data: c }, { data: v }] = await Promise.all([
          supabase.from("customers").select("id").eq("auth_user_id", uid).maybeSingle(),
          supabase.from("vendors").select("id").eq("auth_user_id", uid).maybeSingle(),
        ]);
        if (cancelled) return;
        setMode(v && !c ? "vendor" : "customer");
      } catch { /* keep the current mode */ }
    })();
    return () => { cancelled = true; };
  }, [routeName]);

  if (!routeName || HIDDEN_ON.includes(routeName) || keyboardUp) return null;

  const isVendor = mode === "vendor";
  const tabs = isVendor ? VENDOR_TABS : CUSTOMER_TABS;
  const active = isVendor ? activeVendorTab(routeName) : activeCustomerTab(routeName);

  async function who(): Promise<{ session: boolean; customer: boolean; vendor: boolean }> {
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
    const s = await who();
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
    home: "Home", vhome: "Home", saved: "Favorites", account: "CustomerDashboard",
    dashboard: "DashboardHome", products: "Products", services: "Services",
  };

  async function press(key: string) {
    setSheet(null);
    if (ROOT_OF[key] && ROOT_OF[key] === routeName) return;
    switch (key) {
      case "home":
      case "vhome": startAt("Home"); break;
      case "saved":
      case "requests":
      case "account": {
        // Instant: only the local login is checked, no server call before opening.
        let signedIn = false;
        try { const { data: { session } } = await supabase.auth.getSession(); signedIn = !!session; } catch {}
        if (!signedIn) {
          if (navigationRef.isReady()) (navigationRef as any).navigate(key === "account" ? "AccountType" : "CustomerLogin", key === "account" ? undefined : { reason: "continue" });
          break;
        }
        if (key === "saved") startAt("Home", "Favorites");
        else if (key === "requests") setSheet("requests");
        else startAt("Home", "CustomerDashboard");
        break;
      }
      case "dashboard": startAt("DashboardHome"); break;
      case "products": startAt("DashboardHome", "Products"); break;
      case "services": startAt("DashboardHome", "Services"); break;
      case "vaccount": {
        const s = await who();
        setHasCustomer(s.customer);
        setSheet("vendorAccount");
        break;
      }
    }
  }

  async function logout() {
    setSheet(null);
    try { await supabase.auth.signOut(); } catch { /* still leave */ }
    AsyncStorage.removeItem(MODE_KEY).catch(() => {});
    setMode("customer");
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
              <View>
                <FontAwesome6 name={t.icon as any} size={19} color={on ? colors.primary : colors.textSecondary} solid={on} />
                {(t.key === "account" || t.key === "vaccount") && notif.count > 0 && (
                  <View style={styles.badge}><Text style={styles.badgeText}>{notif.count > 9 ? "9+" : notif.count}</Text></View>
                )}
              </View>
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
                {sheetItem(notif.count > 0 ? `Notifications (${notif.count})` : "Notifications", "bell", () => { setSheet(null); startAt("DashboardHome", "Notifications"); })}
                {sheetItem("Edit Profile", "pen", () => { setSheet(null); startAt("DashboardHome", "ProfileEdit"); })}
                {sheetItem("Requests", "inbox", () => { setSheet(null); startAt("DashboardHome", "VisitRequestsReceived"); })}
                {sheetItem("Portfolio", "images", () => { setSheet(null); startAt("DashboardHome", "Portfolio"); })}
                {sheetItem("Business Insights", "chart-line", () => { setSheet(null); startAt("DashboardHome", "Insights"); })}
                {hasCustomer && sheetItem("Switch to customer view", "repeat", () => { setSheet(null); startAt("Home", "CustomerDashboard"); })}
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
  badge: { position: "absolute", top: -6, right: -10, minWidth: 16, height: 16, borderRadius: 8, backgroundColor: "#dc2626", alignItems: "center", justifyContent: "center", paddingHorizontal: 3 },
  badgeText: { color: "#fff", fontSize: 10, fontWeight: "700" },
  backdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.5)", justifyContent: "flex-end" },
  sheet: { backgroundColor: "#141414", borderTopLeftRadius: 16, borderTopRightRadius: 16, borderWidth: 1, borderColor: colors.border, paddingTop: 10, paddingHorizontal: 12 },
  sheetItem: { flexDirection: "row", alignItems: "center", gap: 14, paddingVertical: 14, paddingHorizontal: 12 },
  sheetText: { fontSize: 15, fontWeight: "600" },
});
