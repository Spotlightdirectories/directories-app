// ===============================================================
// src/components/SaveItemButton.tsx
//
// Heart "Save / Saved" button for a product or a service. Saves to
// customer_saved_items (businesses still use customer_favorites).
// - Not logged in  -> sends the person to customer login.
// - Vendor-only    -> explains a customer account is needed.
// ===============================================================

import { useEffect, useState } from "react";
import { Text, TouchableOpacity, StyleSheet, Alert } from "react-native";
import { FontAwesome6 } from "@expo/vector-icons";
import { supabase } from "../lib/supabase";
import { navigationRef } from "../navigation/navigationRef";
import { colors } from "../theme/colors";

type Props = { kind: "product" | "service"; itemId: string };

export default function SaveItemButton({ kind, itemId }: Props) {
  const col = kind === "product" ? "product_id" : "service_id";
  const [customerId, setCustomerId] = useState<string | null>(null);
  const [hasSession, setHasSession] = useState(false);
  const [ready, setReady] = useState(false);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const { data: { session } } = await supabase.auth.getSession();
        if (!session) { if (!cancelled) { setHasSession(false); setReady(true); } return; }
        if (!cancelled) setHasSession(true);
        const { data: c } = await supabase.from("customers").select("id").eq("auth_user_id", session.user.id).maybeSingle();
        if (cancelled) return;
        if (!c) { setReady(true); return; }
        setCustomerId(c.id);
        const { data: row } = await supabase.from("customer_saved_items").select("id").eq("customer_id", c.id).eq(col, itemId).maybeSingle();
        if (cancelled) return;
        setSaved(!!row);
        setReady(true);
      } catch {
        if (!cancelled) setReady(true);
      }
    })();
    return () => { cancelled = true; };
  }, [itemId, col]);

  async function toggle() {
    if (busy) return;
    if (!ready) return;
    if (!hasSession) {
      if (navigationRef.isReady()) (navigationRef as any).navigate("CustomerLogin", { reason: "continue" });
      return;
    }
    if (!customerId) {
      Alert.alert("Customer account needed", "Please log in with a customer account to save items. You can switch from the login screen.");
      return;
    }
    setBusy(true);
    const wasSaved = saved;
    setSaved(!wasSaved); // instant feedback
    let failed = false;
    if (wasSaved) {
      const { error } = await supabase.from("customer_saved_items").delete().eq("customer_id", customerId).eq(col, itemId);
      failed = !!error;
    } else {
      const { error } = await supabase.from("customer_saved_items").insert({ customer_id: customerId, [col]: itemId });
      failed = !!error && (error as any).code !== "23505"; // already saved is fine
    }
    if (failed) { setSaved(wasSaved); Alert.alert("Couldn't update", "Please check your connection and try again."); }
    setBusy(false);
  }

  return (
    <TouchableOpacity style={styles.btn} onPress={toggle} disabled={busy}>
      <FontAwesome6 name="heart" size={15} color={saved ? colors.primary : colors.white} solid={saved} />
      <Text style={styles.text}>{saved ? "Saved" : "Save"}</Text>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  btn: { flexDirection: "row", alignItems: "center", gap: 6, alignSelf: "flex-start", backgroundColor: "#141414", borderWidth: 1, borderColor: colors.border, borderRadius: 8, paddingVertical: 8, paddingHorizontal: 14, marginTop: 10 },
  text: { color: colors.white, fontSize: 12, fontWeight: "600" },
});
