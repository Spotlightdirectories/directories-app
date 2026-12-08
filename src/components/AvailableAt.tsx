// "Available at: Head office, Ozoro" line for a product or service page.
// Shows nothing when the item is available at every location.
import { useEffect, useState } from "react";
import { Text } from "react-native";
import { supabase } from "../lib/supabase";
import { colors } from "../theme/colors";

export default function AvailableAt({ vendorId, ids }: { vendorId: string; ids?: number[] | null }) {
  const [names, setNames] = useState<Record<number, string>>({});

  useEffect(() => {
    if (!ids || ids.length === 0) return;
    let alive = true;
    (async () => {
      const { data } = await supabase.from("branches").select("id, branch_name").eq("vendor_id", vendorId);
      if (!alive) return;
      const map: Record<number, string> = {};
      for (const b of (data as { id: number; branch_name: string | null }[]) || []) map[Number(b.id)] = b.branch_name || "Branch";
      setNames(map);
    })();
    return () => { alive = false; };
  }, [vendorId, ids]);

  if (!ids || ids.length === 0) return null;
  const label = ids.map((id) => (id === 0 ? "Head office" : names[id] || "Branch")).join(", ");
  return <Text style={{ color: colors.textSecondary, fontSize: 13, marginTop: 4, marginBottom: 6 }}>Available at: {label}</Text>;
}
