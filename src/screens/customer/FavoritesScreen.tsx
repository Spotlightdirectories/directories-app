// ===============================================================
// src/screens/customer/FavoritesScreen.tsx
//
// "Saved" -- businesses, products and services the customer has saved,
// reading the same customer_favorites table the Save button on
// Vendor Profile already writes to. Includes an unfavorite action
// right from the list, not just view-only.
// ===============================================================

import { useEffect, useState, useCallback } from "react";
import { View, Text, FlatList, TouchableOpacity, StyleSheet, ActivityIndicator, Image, Alert } from "react-native";
import { FontAwesome6 } from "@expo/vector-icons";
import { useNavigation, useFocusEffect } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import type { RootStackParamList } from "../../navigation/RootNavigator";
import { supabase } from "../../lib/supabase";
import { usePullRefresh } from "../../lib/usePullRefresh";
import SpotlightMark from "../../components/SpotlightMark";
import AccountMenu from "../../components/AccountMenu";
import VerifiedBadge from "../../components/VerifiedBadge";
import FounderBadge from "../../components/FounderBadge";
import { colors } from "../../theme/colors";
import ThumbImage from "../../components/ThumbImage";

type Nav = NativeStackNavigationProp<RootStackParamList, "Favorites">;

type FavoriteVendor = {
  favoriteId: string;
  id: string;
  slug: string;
  name: string;
  logo_url: string | null;
  categoryLine: string;
  verification_status: string;
  average_rating: number;
  reviews_count: number;
};

type SavedItem = {
  savedId: string;
  kind: "product" | "service";
  slug: string;
  name: string;
  image: string | null;
  priceText: string;
  vendorSlug: string;
  vendorName: string;
};

type Tab = "businesses" | "products" | "services";

function Badge({ status }: { status: string }) {
  return <VerifiedBadge status={status} size={16} />;
}

export default function FavoritesScreen() {
  const navigation = useNavigation<Nav>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [favorites, setFavorites] = useState<FavoriteVendor[]>([]);
  const [customerId, setCustomerId] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("businesses");
  const [products, setProducts] = useState<SavedItem[]>([]);
  const [services, setServices] = useState<SavedItem[]>([]);

  async function load() {
    const { data: { session: __s } } = await supabase.auth.getSession(); const user = __s?.user ?? null;
    if (!user) { setError(true); setLoading(false); return; }

    const { data: customer } = await supabase.from("customers").select("id").eq("auth_user_id", user.id).maybeSingle();
    if (!customer) { setError(true); setLoading(false); return; }
    setCustomerId(customer.id);

    const { data, error: fetchError } = await supabase
      .from("customer_favorites")
      .select("id, vendors(id, slug, name, logo_url, category, subcategory, verification_status, average_rating, reviews_count)")
      .eq("customer_id", customer.id)
      .order("created_at", { ascending: false });

    if (fetchError) {
      setError(true);
    } else {
      const list: FavoriteVendor[] = (data || [])
        .filter((row: any) => row.vendors)
        .map((row: any) => ({ favoriteId: row.id, ...row.vendors, categoryLine: "" }));

      // Categories come from what each vendor actually lists (same logic as web).
      if (list.length > 0) {
        const { data: catRows } = await supabase.rpc("get_vendor_display_categories", { p_vendor_ids: list.map((f) => f.id) });
        const catMap: Record<string, { categories: string[]; total_count: number }> = {};
        (catRows || []).forEach((r: any) => { catMap[r.vendor_id] = r; });
        list.forEach((f) => {
          const r = catMap[f.id];
          if (!r || !r.categories || r.categories.length === 0) return;
          const shown = r.categories.slice(0, 2).join(" • ");
          const more = (r.total_count || r.categories.length) - 2;
          f.categoryLine = more > 0 ? `${shown} • +${more} more` : shown;
        });
      }
      setFavorites(list);
    }

    // Saved products and services
    try {
      const { data: saved } = await supabase
        .from("customer_saved_items")
        .select("id, created_at, vendor_products(id, slug, product_name, price, primary_image_url, vendor_id, hidden_by_plan), vendor_services(id, slug, service_name, starting_price, pricing_mode, representative_image_url, vendor_id, hidden_by_plan, is_active)")
        .eq("customer_id", customer.id)
        .order("created_at", { ascending: false });
      const rows: any[] = saved || [];
      const vendorIds = Array.from(new Set(rows.map((r) => r.vendor_products?.vendor_id || r.vendor_services?.vendor_id).filter(Boolean)));
      const vmap: Record<string, { slug: string; name: string }> = {};
      if (vendorIds.length > 0) {
        const { data: vs } = await supabase.from("vendors").select("id, slug, name").in("id", vendorIds);
        (vs || []).forEach((v: any) => { vmap[v.id] = { slug: v.slug, name: v.name }; });
      }
      const money = (n: any) => "₦" + Number(n || 0).toLocaleString("en-NG", { maximumFractionDigits: 0 });
      const prods: SavedItem[] = [];
      const servs: SavedItem[] = [];
      rows.forEach((r) => {
        const p = r.vendor_products;
        const sv = r.vendor_services;
        if (p && !p.hidden_by_plan && vmap[p.vendor_id]) {
          prods.push({ savedId: r.id, kind: "product", slug: p.slug, name: p.product_name, image: p.primary_image_url || null, priceText: money(p.price), vendorSlug: vmap[p.vendor_id].slug, vendorName: vmap[p.vendor_id].name });
        } else if (sv && !sv.hidden_by_plan && sv.is_active !== false && vmap[sv.vendor_id]) {
          servs.push({ savedId: r.id, kind: "service", slug: sv.slug, name: sv.service_name, image: sv.representative_image_url || null, priceText: sv.pricing_mode === "quote" || sv.starting_price == null ? "Contact for a quote" : "From " + money(sv.starting_price), vendorSlug: vmap[sv.vendor_id].slug, vendorName: vmap[sv.vendor_id].name });
        }
      });
      setProducts(prods);
      setServices(servs);
    } catch {}
    setLoading(false);
  }

  // Refetch every time this screen comes into focus, so removing a
  // favorite from a vendor profile and coming back here stays in sync.
  useFocusEffect(useCallback(() => { load(); }, []));
  const { refreshControl } = usePullRefresh(load);

  async function doRemove(favoriteId: string) {
    setFavorites((prev) => prev.filter((f) => f.favoriteId !== favoriteId));
    await supabase.from("customer_favorites").delete().eq("id", favoriteId);
  }

  async function removeItem(item: SavedItem) {
    if (item.kind === "product") setProducts((prev) => prev.filter((x) => x.savedId !== item.savedId));
    else setServices((prev) => prev.filter((x) => x.savedId !== item.savedId));
    await supabase.from("customer_saved_items").delete().eq("id", item.savedId);
  }

  function confirmRemoveItem(item: SavedItem) {
    Alert.alert("Remove from saved?", `${item.name} will be removed from your saved items.`, [
      { text: "Cancel", style: "cancel" },
      { text: "Remove", style: "destructive", onPress: () => removeItem(item) },
    ]);
  }

  // Ask first, so an accidental tap never silently removes a vendor.
  function removeFavorite(favoriteId: string, vendorName: string) {
    Alert.alert(
      "Remove from favorites?",
      `${vendorName} will be removed from your favorites. You can save it again from the vendor's profile.`,
      [
        { text: "Cancel", style: "cancel" },
        { text: "Remove", style: "destructive", onPress: () => doRemove(favoriteId) },
      ]
    );
  }

  if (loading) {
    return <View style={styles.center}><ActivityIndicator color={colors.primary} /></View>;
  }

  return (
    <View style={styles.container}>
      <View style={styles.topRow}>
        <TouchableOpacity onPress={() => navigation.goBack()}>
          <Text style={styles.back}>‹ Back</Text>
        </TouchableOpacity>
        <SpotlightMark size={22} />
        <AccountMenu />
      </View>
      <Text style={styles.title}>Saved</Text>
      <Text style={styles.subtitle}>Businesses, products and services you've saved</Text>

      <View style={styles.tabs}>
        {([["businesses", "Businesses", favorites.length], ["products", "Products", products.length], ["services", "Services", services.length]] as [Tab, string, number][]).map(([key, label, count]) => (
          <TouchableOpacity key={key} style={[styles.tab, tab === key && styles.tabActive]} onPress={() => setTab(key)}>
            <Text style={[styles.tabText, tab === key && styles.tabTextActive]}>{label} ({count})</Text>
          </TouchableOpacity>
        ))}
      </View>

      {error ? (
        <Text style={styles.empty}>Couldn't load your saved items. Please make sure you are logged in with a customer account.</Text>
      ) : tab === "businesses" ? (
        favorites.length === 0 ? (
          <Text style={styles.empty}>No saved businesses yet. Tap the heart on a business's profile to save it here.</Text>
        ) : (
          <FlatList
            refreshControl={refreshControl}
            data={favorites}
            keyExtractor={(item) => item.favoriteId}
            contentContainerStyle={{ paddingBottom: 90 }}
            renderItem={({ item }) => (
              <TouchableOpacity
                style={styles.card}
                onPress={() => navigation.navigate("VendorProfile", { slug: item.slug })}
              >
                <ThumbImage
                  uri={item.logo_url || "https://spotlightdirectories.com/images/default-vendor-logo.png"}
                  style={styles.logo}
                />
                <View style={{ flex: 1, marginLeft: 12 }}>
                  <View style={styles.nameRow}>
                    <Text style={styles.name} numberOfLines={1}>{item.name}</Text>
                    <FounderBadge slug={item.slug} size={14} />
                    <Badge status={item.verification_status} />
                  </View>
                  {item.categoryLine ? <Text style={styles.category} numberOfLines={2}>{item.categoryLine}</Text> : null}
                  <Text style={styles.rating}>★ {Number(item.average_rating || 0).toFixed(1)} ({item.reviews_count || 0})</Text>
                </View>
                <TouchableOpacity
                  style={styles.removeBtn}
                  onPress={() => removeFavorite(item.favoriteId, item.name)}
                >
                  <FontAwesome6 name="heart-crack" size={13} color={colors.textSecondary} />
                  <Text style={styles.removeBtnText}>Remove</Text>
                </TouchableOpacity>
              </TouchableOpacity>
            )}
          />
        )
      ) : (
        (tab === "products" ? products : services).length === 0 ? (
          <Text style={styles.empty}>{tab === "products" ? "No saved products yet. Tap the heart on a product to save it here." : "No saved services yet. Tap the heart on a service to save it here."}</Text>
        ) : (
          <FlatList
            refreshControl={refreshControl}
            data={tab === "products" ? products : services}
            keyExtractor={(item) => item.savedId}
            contentContainerStyle={{ paddingBottom: 90 }}
            renderItem={({ item }) => (
              <TouchableOpacity
                style={styles.card}
                onPress={() => item.kind === "product"
                  ? navigation.navigate("ProductDetail", { vendorSlug: item.vendorSlug, productSlug: item.slug })
                  : navigation.navigate("ServiceDetail", { vendorSlug: item.vendorSlug, serviceSlug: item.slug })}
              >
                <ThumbImage
                  uri={item.image || "https://spotlightdirectories.com/images/default-vendor-logo.png"}
                  style={styles.logo}
                />
                <View style={{ flex: 1, marginLeft: 12 }}>
                  <Text style={styles.name} numberOfLines={2}>{item.name}</Text>
                  <Text style={styles.category} numberOfLines={1}>By {item.vendorName}</Text>
                  <Text style={styles.rating}>{item.priceText}</Text>
                </View>
                <TouchableOpacity style={styles.removeBtn} onPress={() => confirmRemoveItem(item)}>
                  <FontAwesome6 name="heart-crack" size={13} color={colors.textSecondary} />
                  <Text style={styles.removeBtnText}>Remove</Text>
                </TouchableOpacity>
              </TouchableOpacity>
            )}
          />
        )
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.dark, padding: 20, paddingTop: 50 },
  center: { flex: 1, backgroundColor: colors.dark, alignItems: "center", justifyContent: "center" },
  back: { color: colors.primary, fontSize: 15 },
  topRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 12 },
  title: { color: colors.white, fontSize: 22, fontWeight: "700" },
  subtitle: { color: colors.textSecondary, fontSize: 13, marginTop: 4, marginBottom: 14 },
  tabs: { flexDirection: "row", gap: 8, marginBottom: 16 },
  tab: { paddingVertical: 8, paddingHorizontal: 12, borderRadius: 18, borderWidth: 1, borderColor: colors.border },
  tabActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  tabText: { color: colors.textSecondary, fontSize: 12, fontWeight: "600" },
  tabTextActive: { color: "#000" },
  empty: { color: colors.textSecondary, fontSize: 14, textAlign: "center", marginTop: 40 },
  card: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#141414",
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 10,
    padding: 12,
    marginBottom: 10,
  },
  logo: { width: 48, height: 48, borderRadius: 8, backgroundColor: colors.border },
  nameRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  name: { color: colors.white, fontSize: 14, fontWeight: "600", flexShrink: 1 },
  category: { color: colors.textSecondary, fontSize: 12, marginTop: 2 },
  rating: { color: colors.primary, fontSize: 11, marginTop: 4, fontWeight: "600" },
  removeBtn: { flexDirection: "row", alignItems: "center", gap: 6, marginLeft: 10, paddingVertical: 7, paddingHorizontal: 10, borderRadius: 16, borderWidth: 1, borderColor: colors.border },
  removeBtnText: { color: colors.textSecondary, fontSize: 12, fontWeight: "600" },
});
