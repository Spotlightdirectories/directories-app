// A small "Report" sheet. A signed-in person picks a reason (and may add a note) and the
// report is saved for the Spotlight team, who are alerted by email. Used on reviews,
// vendor profiles, products and services.
import { useState } from "react";
import { View, Text, TouchableOpacity, StyleSheet, Modal, TextInput, ActivityIndicator, Alert, KeyboardAvoidingView, Platform, ScrollView } from "react-native";
import { supabase } from "../lib/supabase";
import { colors } from "../theme/colors";

export type ReportTargetType = "review" | "vendor" | "product" | "service";

const REASONS: { value: string; label: string }[] = [
  { value: "offensive", label: "Offensive or abusive" },
  { value: "fake_misleading", label: "Fake or misleading" },
  { value: "spam", label: "Spam" },
  { value: "illegal_unsafe", label: "Illegal or unsafe" },
  { value: "other", label: "Other" },
];

type Props = {
  visible: boolean;
  onClose: () => void;
  targetType: ReportTargetType;
  targetId: string;
  vendorId?: string | null;
  // What the person is reporting, e.g. "this review" or "this business".
  what: string;
};

export default function ReportModal({ visible, onClose, targetType, targetId, vendorId, what }: Props) {
  const [reason, setReason] = useState<string>("");
  const [details, setDetails] = useState("");
  const [busy, setBusy] = useState(false);

  function close() {
    setReason("");
    setDetails("");
    onClose();
  }

  async function submit() {
    if (!reason) { Alert.alert("Choose a reason", "Please choose why you are reporting this."); return; }
    setBusy(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.user) {
        Alert.alert("Please log in", "You need to be logged in to send a report.");
        return;
      }
      const { error } = await supabase.from("content_reports").insert({
        reporter_auth_id: session.user.id,
        target_type: targetType,
        target_id: targetId,
        vendor_id: vendorId || null,
        reason,
        details: details.trim() ? details.trim().slice(0, 500) : null,
      });
      if (error) {
        if ((error as any).code === "23505") {
          Alert.alert("Already reported", "Thank you. You have already reported this and our team will look at it.");
          close();
          return;
        }
        Alert.alert("Could not send", "Something went wrong. Please try again.");
        return;
      }
      Alert.alert("Report sent", "Thank you. Our team will review it.");
      close();
    } catch {
      Alert.alert("Could not send", "Something went wrong. Please check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={close}>
      <KeyboardAvoidingView style={styles.overlay} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <View style={styles.sheet}>
          <ScrollView keyboardShouldPersistTaps="handled">
            <Text style={styles.title}>Report {what}</Text>
            <Text style={styles.sub}>Why are you reporting this?</Text>
            {REASONS.map((r) => (
              <TouchableOpacity key={r.value} style={[styles.option, reason === r.value && styles.optionOn]} onPress={() => setReason(r.value)}>
                <View style={[styles.radio, reason === r.value && styles.radioOn]} />
                <Text style={styles.optionText}>{r.label}</Text>
              </TouchableOpacity>
            ))}
            <TextInput
              style={styles.input}
              placeholder="Add details (optional)"
              placeholderTextColor={colors.textSecondary}
              value={details}
              onChangeText={setDetails}
              multiline
              maxLength={500}
            />
            <TouchableOpacity style={[styles.submit, busy && { opacity: 0.6 }]} onPress={submit} disabled={busy}>
              {busy ? <ActivityIndicator color={colors.black} /> : <Text style={styles.submitText}>Send report</Text>}
            </TouchableOpacity>
            <TouchableOpacity onPress={close} disabled={busy}>
              <Text style={styles.cancel}>Cancel</Text>
            </TouchableOpacity>
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

// A small, quiet "Report" link to place under content.
export function ReportLink({ label = "Report", onPress }: { label?: string; onPress: () => void }) {
  return (
    <TouchableOpacity onPress={onPress} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
      <Text style={styles.link}>{label}</Text>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: "rgba(0,0,0,0.6)", justifyContent: "flex-end" },
  sheet: { backgroundColor: colors.dark, borderTopLeftRadius: 16, borderTopRightRadius: 16, padding: 20, maxHeight: "85%", borderWidth: 1, borderColor: colors.border },
  title: { color: colors.white, fontSize: 18, fontWeight: "700" },
  sub: { color: colors.textSecondary, fontSize: 13, marginTop: 6, marginBottom: 12 },
  option: { flexDirection: "row", alignItems: "center", paddingVertical: 12, paddingHorizontal: 12, borderWidth: 1, borderColor: colors.border, borderRadius: 10, marginBottom: 8 },
  optionOn: { borderColor: colors.primary },
  radio: { width: 16, height: 16, borderRadius: 8, borderWidth: 2, borderColor: colors.textSecondary, marginRight: 12 },
  radioOn: { borderColor: colors.primary, backgroundColor: colors.primary },
  optionText: { color: colors.white, fontSize: 14 },
  input: { color: colors.white, borderWidth: 1, borderColor: colors.border, borderRadius: 10, padding: 12, minHeight: 70, textAlignVertical: "top", marginTop: 4, marginBottom: 14 },
  submit: { backgroundColor: colors.primary, borderRadius: 10, paddingVertical: 13, alignItems: "center" },
  submitText: { color: colors.black, fontWeight: "700", fontSize: 14 },
  cancel: { color: colors.textSecondary, textAlign: "center", marginTop: 14, fontSize: 13 },
  link: { color: colors.textSecondary, fontSize: 12, textDecorationLine: "underline" },
});
