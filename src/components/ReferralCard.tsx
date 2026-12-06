// ===============================================================
// src/components/ReferralCard.tsx
//
// Same card as the website's vendor dashboard:
//  - free vendor (or one who has earned a reward but not both):
//    "X of 5 / 10 fully onboarded" and a Share button for their link
//  - paid vendor (bought a plan, or earned both rewards): a nudge to
//    apply as a partner and earn commission, with a short clear
//    statement before sending them to the website's partner page.
// Uses the phone's built-in share menu, so no new add-on is needed.
// ===============================================================

import { useEffect, useState } from "react";
import { View, Text, StyleSheet, TouchableOpacity, Share, Linking } from "react-native";
import { FontAwesome6 } from "@expo/vector-icons";
import { supabase } from "../lib/supabase";
import { SITE_URL } from "../lib/webHandoff";
import { colors } from "../theme/colors";

type Progress = {
  code: string | null; signed_up: number; qualified: number;
  reward_granted: boolean; eligible_plan: boolean; rewards_given: number;
};

export default function ReferralCard() {
  const [p, setP] = useState<Progress | null>(null);
  const [panel, setPanel] = useState(false);

  useEffect(() => {
    let alive = true;
    (async () => {
      const { data } = await supabase.rpc("get_my_referral_progress").maybeSingle();
      if (alive && data) setP(data as Progress);
    })();
    return () => { alive = false; };
  }, []);

  if (!p || !p.code) return null;

  const rewardsGiven = p.rewards_given || 0;
  const showReward = (p.eligible_plan && rewardsGiven < 2) || (rewardsGiven === 1);

  if (!showReward) {
    // Paid vendor (bought a plan) or both rewards earned: partner nudge.
    return (
      <View style={styles.card}>
        <Text style={styles.label}>Earn money by referring vendors</Text>
        <Text style={styles.heading}>Earn 20% on every paid vendor you refer.</Text>
        {!panel ? (
          <TouchableOpacity style={styles.btn} onPress={() => setPanel(true)}>
            <Text style={styles.btnText}>Become a partner</Text>
          </TouchableOpacity>
        ) : (
          <View>
            <Text style={styles.text}>
              Apply as a partner to earn a commission of 20% on a referred vendor's first payment, and 10% each time their plan renews. Our team reviews applications within 2 to 5 business days.
            </Text>
            <View style={{ flexDirection: "row", gap: 10, marginTop: 12 }}>
              <TouchableOpacity style={[styles.btn, { flex: 1, marginTop: 0 }]} onPress={() => Linking.openURL(`${SITE_URL}/partner-program`)}>
                <Text style={styles.btnText}>Continue to partner sign-up</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[styles.btnGhost, { marginTop: 0 }]} onPress={() => setPanel(false)}>
                <Text style={styles.btnGhostText}>Not now</Text>
              </TouchableOpacity>
            </View>
          </View>
        )}
      </View>
    );
  }

  const target = rewardsGiven >= 1 ? 10 : 5;
  const shown = Math.min(p.qualified, target);
  const waiting = Math.max(p.signed_up - p.qualified, 0);
  const link = `${SITE_URL}/getlisted?vref=${p.code}`;

  async function share() {
    try { await Share.share({ message: `Get your business listed on Spotlight Directories: ${link}` }); } catch { /* ignore */ }
  }

  return (
    <View style={styles.card}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <FontAwesome6 name="gift" size={14} color={colors.primary} />
        <Text style={styles.label}>Invite vendors, earn Standard</Text>
      </View>
      {rewardsGiven === 1 && (
        <Text style={[styles.text, { marginTop: 6 }]}>Your first reward has been approved. Thank you for helping Spotlight grow.</Text>
      )}
      <Text style={styles.heading}>{shown} of {target} fully onboarded</Text>
      <Text style={styles.text}>
        {rewardsGiven === 1
          ? "Invite 5 more vendors who complete all their onboarding steps (10 in total). Each one counts 7 days after they finish, and you earn another 6 months of Standard, added after your first 6 months."
          : "Invite 5 vendors who complete all their onboarding steps. Each one counts 7 days after they finish, and you earn 6 months of the Standard plan free. Invite 5 more after that for another 6 months."}
      </Text>
      <TouchableOpacity style={styles.btn} onPress={share}>
        <Text style={styles.btnText}>Share my link</Text>
      </TouchableOpacity>
      {p.signed_up > 0 && (
        <Text style={styles.small}>
          {p.signed_up} signed up with your link{waiting > 0 ? `, ${waiting} still completing onboarding or within their 7 days after finishing` : ""}.
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: "#141414", borderWidth: 1, borderColor: colors.border, borderRadius: 12, padding: 16, marginBottom: 16 },
  label: { color: colors.textSecondary, fontSize: 11, textTransform: "uppercase" },
  heading: { color: colors.white, fontSize: 17, fontWeight: "800", marginTop: 6, marginBottom: 6 },
  text: { color: colors.white, fontSize: 13, lineHeight: 19 },
  small: { color: colors.textSecondary, fontSize: 12, marginTop: 10 },
  btn: { backgroundColor: colors.primary, borderRadius: 8, paddingVertical: 10, paddingHorizontal: 14, alignItems: "center", marginTop: 12 },
  btnText: { color: colors.black, fontWeight: "700", fontSize: 13 },
  btnGhost: { borderWidth: 1, borderColor: colors.border, borderRadius: 8, paddingVertical: 10, paddingHorizontal: 14, alignItems: "center", marginTop: 12 },
  btnGhostText: { color: colors.textSecondary, fontWeight: "700", fontSize: 13 },
});
