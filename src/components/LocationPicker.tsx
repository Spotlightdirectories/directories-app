// ===============================================================
// src/components/LocationPicker.tsx
//
// "Available at" picker for a product or service (same as the
// website's vendor dashboard). Shown only when the business has at
// least one extra branch.
//   value === null  -> available at every location (default)
//   value === [...] -> only those: 0 = head office, other numbers = branch id
// ===============================================================

import { useEffect, useState } from "react";
import { View, Text, TouchableOpacity, StyleSheet } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { supabase } from "../lib/supabase";
import { colors } from "../theme/colors";

type BranchRow = { id: number; branch_name: string | null; state: string | null; lga: string | null };

export default function LocationPicker({
  vendorId, vendorName, value, onChange,
}: {
  vendorId: string;
  vendorName: string;
  value: number[] | null;
  onChange: (next: number[] | null) => void;
}) {
  const [branches, setBranches] = useState<BranchRow[]>([]);

  useEffect(() => {
    let alive = true;
    (async () => {
      const { data } = await supabase
        .from("branches").select("id, branch_name, state, lga")
        .eq("vendor_id", vendorId).order("id", { ascending: true });
      if (alive) setBranches((data as BranchRow[]) || []);
    })();
    return () => { alive = false; };
  }, [vendorId]);

  if (branches.length === 0) return null;

  const everywhere = value === null;
  const selected = value || [];
  const toggle = (id: number) =>
    onChange(selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id]);

  const Row = ({ on, label, onPress, box }: { on: boolean; label: string; onPress: () => void; box?: boolean }) => (
    <TouchableOpacity style={styles.row} onPress={onPress} activeOpacity={0.7}>
      <Ionicons
        name={box ? (on ? "checkbox" : "square-outline") : (on ? "radio-button-on" : "radio-button-off")}
        size={20} color={on ? colors.primary : colors.textSecondary}
      />
      <Text style={styles.rowText}>{label}</Text>
    </TouchableOpacity>
  );

  return (
    <View style={{ marginTop: 16 }}>
      <Text style={styles.label}>Available at</Text>
      <Row on={everywhere} label="All my locations" onPress={() => onChange(null)} />
      <Row on={!everywhere} label="Only some locations" onPress={() => onChange(value ?? [])} />
      {!everywhere && (
        <View style={{ marginLeft: 28 }}>
          <Row box on={selected.includes(0)} label={`${vendorName} (head office)`} onPress={() => toggle(0)} />
          {branches.map((b) => (
            <Row
              box key={b.id} on={selected.includes(b.id)} onPress={() => toggle(b.id)}
              label={`${b.branch_name || "Branch"}${b.lga || b.state ? ` — ${[b.lga, b.state].filter(Boolean).join(", ")}` : ""}`}
            />
          ))}
        </View>
      )}
      <Text style={styles.hint}>Customers searching in a place will only see this where it is available.</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  label: { color: colors.textSecondary, fontSize: 12, marginBottom: 6 },
  row: { flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 7 },
  rowText: { color: colors.white, fontSize: 14, flexShrink: 1 },
  hint: { color: colors.textSecondary, fontSize: 11, marginTop: 4 },
});
