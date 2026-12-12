// ===============================================================
// src/components/SponsoredVendorsRow.tsx
//
// "Sponsored Vendors" row on the home screen. Same rule as the
// website's Discover page: businesses with an active BUSINESS
// sponsorship, best rated first, at most 10. Shows nothing if there
// are none. (Product and service sponsorships show in search results
// and, later, in the homepage product grid.)
// ===============================================================

import { useEffect, useState } from "react";
import { View, Text, ScrollView, TouchableOpacity, StyleSheet } from "react-native";
import { FontAwesome6 } from "@expo/vector-icons";
import { useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import type { RootStackParamList } from "../navigation/RootNavigator";
import { supabase } from "../lib/supabase";
import { colors } from "../theme/colors";
import ThumbImage from "./ThumbImage";
import VerifiedBadge from "./VerifiedBadge";
import FounderBadge from "./FounderBadge";

type Nav = NativeStackNavigationProp<RootStackParamList>;

type SponsoredVendor = {
  id: string; slug: string; name: string; logo_url: string | null; subcategory: string | null;
  lga: string | null; state: string | null; verification_status: string | null;
  is_founder: boolean | null; average_rating: number | null; reviews_count: number | null;
};

export default function SponsoredVendorsRow() {
  const navigation = useNavigation<Nav>();
  const [vendors, setVendors] = useState<SponsoredVendor[]>([]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const { data: sp } = await supabase
          .from("vendor_sponsorships")
          .select("vendor_id")
          .eq("sponsorship_type", "business")
          .eq("payment_status", "active")
          .gt("expires_at", new Date().toISOString());
        const ids = [...new Set((sp || []).map((s: any) => s.vendor_id))];
        if (ids.length === 0) { if (!cancelled) setVendors([]); return; }
        const { data } = await supabase
          .from("vendors")
          .select("id, slug, name, logo_url, subcategory, lga, state, verification_status, is_founder, average_rating, reviews_count")
          .eq("account_status", "active")
          .in("id", ids)
          .order("average_rating", { ascending: false })
          .limit(10);
        if (!cancelled) setVendors((data as SponsoredVendor[]) || []);
      } catch { /* optional row: stay hidden if it cannot load */ }
    })();
    return () => { cancelled = true; };
  }, []);

  if (vendors.length === 0) return null;

  return (
    <View style={{ marginTop: 18 }}>
      <Text style={styles.heading}>Sponsored Vendors</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10, paddingRight: 4 }}>
        {vendors.map((v) => (
          <TouchableOpacity key={v.id} style={styles.card} onPress={() => navigation.navigate("VendorProfile", { slug: v.slug })}>
            <View style={styles.topRow}>
              <ThumbImage
                uri={v.logo_url || `https://ui-avatars.com/api/?name=${encodeURIComponent(v.name)}&background=e6c200&color=000000&size=128`}
                style={styles.logo}
                resizeMode="cover"
              />
              <View style={{ flex: 1 }}>
                <View style={styles.nameRow}>
                  <Text style={[styles.name, { flexShrink: 1 }]} numberOfLines={1}>{v.name}</Text>
                  <FounderBadge show={!!v.is_founder} size={14} />
                  <VerifiedBadge status={v.verification_status} size={16} />
                </View>
                <Text style={styles.cat} numberOfLines={1}>{v.subcategory || "Vendor"}</Text>
                <View style={styles.ratingRow}>
                  <FontAwesome6 name="star" size={11} color={colors.primary} solid />
                  <Text style={styles.ratingText}>{Number(v.average_rating || 0).toFixed(1)}</Text>
                  <Text style={styles.ratingCount}>({v.reviews_count || 0})</Text>
                </View>
              </View>
            </View>
            {(v.lga || v.state) ? (
              <View style={styles.locRow}>
                <FontAwesome6 name="location-dot" size={11} color={colors.primary} />
                <Text style={styles.loc} numberOfLines={1}>{[v.lga, v.state].filter(Boolean).join(", ")}</Text>
              </View>
            ) : null}
            <Text style={styles.tag}>SPONSORED</Text>
          </TouchableOpacity>
        ))}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  heading: { color: colors.textSecondary, fontSize: 12, textTransform: "uppercase", marginBottom: 8 },
  card: { width: 260, backgroundColor: "#141414", borderWidth: 1, borderColor: colors.border, borderRadius: 10, padding: 12 },
  topRow: { flexDirection: "row", gap: 10 },
  logo: { width: 56, height: 56, borderRadius: 10, backgroundColor: "#0d0d0d" },
  nameRow: { flexDirection: "row", alignItems: "center", gap: 5 },
  name: { color: "#fff", fontSize: 15, fontWeight: "700" },
  cat: { color: colors.textSecondary, fontSize: 12, marginTop: 2 },
  ratingRow: { flexDirection: "row", alignItems: "center", gap: 4, marginTop: 4 },
  ratingText: { color: "#fff", fontSize: 12, fontWeight: "600" },
  ratingCount: { color: colors.textSecondary, fontSize: 11 },
  locRow: { flexDirection: "row", alignItems: "center", gap: 5, marginTop: 10 },
  loc: { color: colors.textSecondary, fontSize: 12, flex: 1 },
  tag: { color: colors.primary, fontSize: 10, fontWeight: "700", marginTop: 8 },
});
