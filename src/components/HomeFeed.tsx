// ===============================================================
// src/components/HomeFeed.tsx
//
// The feed on the home page, under "More Filters": products and
// services together (no vendors), sponsored first. The visitor can
// switch between a GRID (two per row) and a LIST (stacked downward),
// and narrow it with All / Products / Services. It follows the same
// "More Filters" settings (state, LGA, verified only, distance) as the
// rest of the home page. Search results screens are not affected.
// ===============================================================

import { useEffect, useState } from "react";
import { View, Text, TouchableOpacity, StyleSheet, ActivityIndicator } from "react-native";
import { FontAwesome6 } from "@expo/vector-icons";
import { useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import type { RootStackParamList } from "../navigation/RootNavigator";
import { supabase } from "../lib/supabase";
import { applyDistance, formatDistance } from "../lib/distance";
import { colors } from "../theme/colors";
import ThumbImage from "./ThumbImage";
import VerifiedBadge from "./VerifiedBadge";

type Nav = NativeStackNavigationProp<RootStackParamList>;

const DEFAULT_LOGO = "https://spotlightdirectories.com/images/default-vendor-logo.png";
const PAGE = 20;
const MAX = 60;

type FeedItem = {
  key: string; kind: "product" | "service"; name: string; subLabel: string | null;
  vendorName: string; vendorSlug: string; itemSlug: string; image: string | null;
  price: number | null; sponsored: boolean; verification: string | null;
  rating: number; reviews: number; lat: number | null; lng: number | null; distanceKm?: number | null;
};

type Props = {
  state: string | null;
  lga: string | null;
  verifiedOnly: boolean;
  distanceEnabled: boolean;
  userLat: number | null;
  userLng: number | null;
  radius: number;
};

export default function HomeFeed({ state, lga, verifiedOnly, distanceEnabled, userLat, userLng, radius }: Props) {
  const navigation = useNavigation<Nav>();
  const [view, setView] = useState<"grid" | "list">("grid");
  const [kind, setKind] = useState<"all" | "product" | "service">("all");
  const [items, setItems] = useState<FeedItem[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [visible, setVisible] = useState(PAGE);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const params = {
          p_keyword: null, p_category: null, p_subcategory: null,
          p_state: state || null, p_lga: lga || null, p_verified_only: !!verifiedOnly,
          p_subsubcategory: null, p_audience_type: null, p_goods_subgroup: null,
        };
        const [pRes, sRes] = await Promise.all([
          supabase.rpc("search_products", params),
          supabase.rpc("search_services", params),
        ]);
        if (pRes.error && sRes.error) throw pRes.error;
        const products: FeedItem[] = (pRes.data || []).map((p: any) => ({
          key: `product-${p.id}`, kind: "product" as const, name: p.product_name,
          subLabel: p.product_subcategory_label || null,
          vendorName: p.vendor_name, vendorSlug: p.vendor_slug, itemSlug: p.slug,
          image: p.primary_image_url || null, price: p.price ?? null,
          sponsored: !!p.vendor_is_sponsored, verification: p.vendor_verification_status || null,
          rating: Number(p.vendor_average_rating) || 0, reviews: Number(p.vendor_reviews_count) || 0,
          lat: p.vendor_latitude ?? null, lng: p.vendor_longitude ?? null,
        }));
        const services: FeedItem[] = (sRes.data || []).map((s: any) => ({
          key: `service-${s.id}`, kind: "service" as const, name: s.service_name, subLabel: null,
          vendorName: s.vendor_name, vendorSlug: s.vendor_slug, itemSlug: s.slug,
          image: s.representative_image_url || s.vendor_logo_url || null, price: s.starting_price ?? null,
          sponsored: !!s.vendor_is_sponsored, verification: s.vendor_verification_status || null,
          rating: Number(s.vendor_average_rating) || 0, reviews: Number(s.vendor_reviews_count) || 0,
          lat: s.vendor_latitude ?? null, lng: s.vendor_longitude ?? null,
        }));
        let all = applyDistance([...products, ...services], (i) => i.lat, (i) => i.lng, userLat, userLng, radius, distanceEnabled);
        // Sponsored first; everything else keeps the order it came in.
        all = [...all.filter((i) => i.sponsored), ...all.filter((i) => !i.sponsored)];
        if (!cancelled) { setItems(all.slice(0, MAX)); setFailed(false); setVisible(PAGE); }
      } catch {
        if (!cancelled) { setItems([]); setFailed(true); }
      }
    })();
    return () => { cancelled = true; };
  }, [state, lga, verifiedOnly, distanceEnabled, userLat, userLng, radius]);

  function open(i: FeedItem) {
    if (i.kind === "product") navigation.navigate("ProductDetail", { vendorSlug: i.vendorSlug, productSlug: i.itemSlug });
    else navigation.navigate("ServiceDetail", { vendorSlug: i.vendorSlug, serviceSlug: i.itemSlug });
  }

  const filtered = (items || []).filter((i) => kind === "all" || i.kind === kind);
  const shown = filtered.slice(0, visible);

  function renderGridCard(i: FeedItem) {
    return (
      <TouchableOpacity key={i.key} style={styles.gridCard} onPress={() => open(i)}>
        <ThumbImage uri={i.image || DEFAULT_LOGO} style={styles.gridImage} resizeMode="cover" />
        <View style={styles.gridBody}>
          {i.sponsored && <Text style={styles.sponsoredTag}>SPONSORED</Text>}
          <Text style={styles.name} numberOfLines={2}>{i.name}</Text>
          {i.price != null && (
            <Text style={styles.price}>
              {i.kind === "service" ? <Text style={styles.from}>From </Text> : null}₦{Number(i.price).toLocaleString()}
            </Text>
          )}
          <View style={styles.vendorRow}>
            <Text style={[styles.vendor, { flexShrink: 1 }]} numberOfLines={1}>By {i.vendorName}</Text>
            <VerifiedBadge status={i.verification} size={14} />
          </View>
          {distanceEnabled && i.distanceKm != null && (
            <Text style={styles.vendor}>{formatDistance(i.distanceKm)}</Text>
          )}
        </View>
      </TouchableOpacity>
    );
  }

  function renderListCard(i: FeedItem) {
    return (
      <TouchableOpacity key={i.key} style={styles.listCard} onPress={() => open(i)}>
        <ThumbImage uri={i.image || DEFAULT_LOGO} style={styles.listThumb} resizeMode="cover" />
        <View style={{ flex: 1 }}>
          {i.sponsored && <Text style={styles.sponsoredTag}>SPONSORED</Text>}
          {i.subLabel ? <Text style={styles.sub} numberOfLines={1}>{i.subLabel}</Text> : null}
          <Text style={styles.name} numberOfLines={2}>{i.name}</Text>
          <View style={styles.vendorRow}>
            <Text style={[styles.vendor, { flexShrink: 1 }]} numberOfLines={1}>By {i.vendorName}</Text>
            <VerifiedBadge status={i.verification} size={14} />
          </View>
          <View style={styles.ratingRow}>
            <FontAwesome6 name="star" size={11} color={colors.primary} solid />
            <Text style={styles.ratingText}>{i.rating.toFixed(1)}</Text>
            <Text style={styles.ratingCount}>({i.reviews})</Text>
          </View>
          {i.price != null && (
            <Text style={styles.price}>
              {i.kind === "service" ? <Text style={styles.from}>From </Text> : null}₦{Number(i.price).toLocaleString()}
            </Text>
          )}
          {distanceEnabled && i.distanceKm != null && (
            <Text style={styles.vendor}>{formatDistance(i.distanceKm)}</Text>
          )}
        </View>
      </TouchableOpacity>
    );
  }

  return (
    <View style={{ marginTop: 18 }}>
      <View style={styles.headRow}>
        <Text style={styles.heading}>Trending</Text>
        <View style={styles.switchRow}>
          <TouchableOpacity onPress={() => setView("grid")} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }} accessibilityLabel="Grid view">
            <FontAwesome6 name="table-cells-large" size={18} color={view === "grid" ? colors.primary : colors.textSecondary} />
          </TouchableOpacity>
          <TouchableOpacity onPress={() => setView("list")} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }} accessibilityLabel="List view">
            <FontAwesome6 name="list" size={18} color={view === "list" ? colors.primary : colors.textSecondary} />
          </TouchableOpacity>
        </View>
      </View>

      <View style={styles.chips}>
        {([["all", "All"], ["product", "Products"], ["service", "Services"]] as const).map(([k, label]) => (
          <TouchableOpacity key={k} style={[styles.chip, kind === k && styles.chipOn]} onPress={() => { setKind(k); setVisible(PAGE); }}>
            <Text style={[styles.chipText, kind === k && styles.chipTextOn]}>{label}</Text>
          </TouchableOpacity>
        ))}
      </View>

      {items === null ? (
        <ActivityIndicator color={colors.primary} style={{ marginTop: 20 }} />
      ) : failed ? (
        <Text style={styles.empty}>Could not load items. Check your connection and try again.</Text>
      ) : shown.length === 0 ? (
        <Text style={styles.empty}>Nothing to show yet.</Text>
      ) : view === "grid" ? (
        <View style={styles.grid}>{shown.map(renderGridCard)}</View>
      ) : (
        <View>{shown.map(renderListCard)}</View>
      )}

      {filtered.length > shown.length && (
        <TouchableOpacity style={styles.moreBtn} onPress={() => setVisible((v) => v + PAGE)}>
          <Text style={styles.moreText}>Show more</Text>
        </TouchableOpacity>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  headRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 10 },
  heading: { color: colors.white, fontSize: 15, fontWeight: "700" },
  switchRow: { flexDirection: "row", gap: 18, alignItems: "center" },
  chips: { flexDirection: "row", gap: 8, marginBottom: 12 },
  chip: { paddingVertical: 6, paddingHorizontal: 14, borderRadius: 16, borderWidth: 1, borderColor: colors.border },
  chipOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  chipText: { color: colors.textSecondary, fontSize: 12, fontWeight: "600" },
  chipTextOn: { color: colors.black },
  grid: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between" },
  gridCard: { width: "48.5%", backgroundColor: "#141414", borderWidth: 1, borderColor: colors.border, borderRadius: 10, marginBottom: 10, overflow: "hidden" },
  gridImage: { width: "100%", aspectRatio: 1, backgroundColor: "#0d0d0d" },
  gridBody: { padding: 10 },
  listCard: { flexDirection: "row", gap: 12, backgroundColor: "#141414", borderWidth: 1, borderColor: colors.border, borderRadius: 10, padding: 12, marginBottom: 10 },
  listThumb: { width: 84, height: 84, borderRadius: 10, backgroundColor: "#0d0d0d" },
  sponsoredTag: { color: colors.primary, fontSize: 10, fontWeight: "700", marginBottom: 4 },
  sub: { color: colors.textSecondary, fontSize: 11, marginBottom: 2 },
  name: { color: colors.white, fontSize: 14, fontWeight: "700" },
  price: { color: colors.success, fontSize: 13, fontWeight: "600", marginTop: 4 },
  from: { color: colors.textSecondary, fontSize: 10, fontWeight: "600" },
  vendorRow: { flexDirection: "row", alignItems: "center", gap: 5, marginTop: 4 },
  vendor: { color: colors.textSecondary, fontSize: 12, marginTop: 2 },
  ratingRow: { flexDirection: "row", alignItems: "center", gap: 4, marginTop: 4 },
  ratingText: { color: colors.primary, fontSize: 12, fontWeight: "700" },
  ratingCount: { color: colors.textSecondary, fontSize: 11 },
  empty: { color: colors.textSecondary, fontSize: 13, textAlign: "center", marginTop: 16 },
  moreBtn: { alignSelf: "center", paddingVertical: 10, paddingHorizontal: 24, borderWidth: 1, borderColor: colors.border, borderRadius: 10, marginTop: 4 },
  moreText: { color: colors.primary, fontSize: 13, fontWeight: "600" },
});
