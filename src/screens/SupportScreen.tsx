// ===============================================================
// src/screens/SupportScreen.tsx
//
// "Contact Support" form, same as the website's Contact Us page: it saves
// the message in the same place (contact_messages), which automatically
// emails support@spotlightdirectories.com. If the person is logged in,
// their name, email and phone are filled in for them.
// ===============================================================

import { useEffect, useState } from "react";
import { View, Text, TextInput, TouchableOpacity, StyleSheet, ActivityIndicator, Alert, Modal, FlatList } from "react-native";
import { useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import type { RootStackParamList } from "../navigation/RootNavigator";
import { supabase } from "../lib/supabase";
import { openWebPage } from "../lib/webHandoff";
import { nigeriaData } from "../lib/nigeria-data";
import KeyboardAwareScroll from "../components/KeyboardAwareScroll";
import SpotlightMark from "../components/SpotlightMark";
import { colors } from "../theme/colors";

type Nav = NativeStackNavigationProp<RootStackParamList, "Support">;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const STATES = Object.keys(nigeriaData);

export default function SupportScreen() {
  const navigation = useNavigation<Nav>();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [stateName, setStateName] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [statePickerOpen, setStatePickerOpen] = useState(false);

  // Fill in what we already know about a logged-in person.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const { data: { session } } = await supabase.auth.getSession();
        if (!session) return;
        const uid = session.user.id;
        const [{ data: v }, { data: c }] = await Promise.all([
          supabase.from("vendors").select("name, email, telephone, state").eq("auth_user_id", uid).maybeSingle(),
          supabase.from("customers").select("name, email, phone").eq("auth_user_id", uid).maybeSingle(),
        ]);
        if (cancelled) return;
        setName((v as any)?.name || (c as any)?.name || "");
        setEmail((v as any)?.email || (c as any)?.email || session.user.email || "");
        setPhone((v as any)?.telephone || (c as any)?.phone || "");
        setStateName((v as any)?.state || "");
      } catch { /* the form still works without prefill */ }
    })();
    return () => { cancelled = true; };
  }, []);

  function goBack() {
    if (navigation.canGoBack()) navigation.goBack();
    else navigation.navigate("Home");
  }

  async function submit() {
    if (!name.trim()) { Alert.alert("Name needed", "Please enter your name."); return; }
    if (!EMAIL_RE.test(email.trim())) { Alert.alert("Email needed", "Please enter a valid email address so we can reply."); return; }
    if (phone.replace(/\D/g, "").length < 7) { Alert.alert("WhatsApp number needed", "Please enter your WhatsApp number so we can reach you."); return; }
    if (!stateName) { Alert.alert("State needed", "Please choose your state."); return; }
    if (message.trim().length < 5) { Alert.alert("Message needed", "Please type your message."); return; }
    setBusy(true);
    try {
      const { error } = await supabase.from("contact_messages").insert({
        name: name.trim().slice(0, 120),
        email: email.trim().slice(0, 200),
        phone: phone.trim().slice(0, 30) || null,
        state: stateName.trim().slice(0, 60) || null,
        message: message.trim().slice(0, 3000),
      });
      if (error) { Alert.alert("Could not send", "Something went wrong. Please try again."); return; }
      setSent(true);
      setMessage("");
    } catch {
      Alert.alert("Could not send", "Please check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <KeyboardAwareScroll style={styles.container} contentContainerStyle={{ padding: 20, paddingTop: 50, paddingBottom: 40 }}>
      <View style={styles.headerRow}>
        <TouchableOpacity onPress={goBack}><Text style={styles.back}>‹ Back</Text></TouchableOpacity>
        <SpotlightMark size={22} />
      </View>
      <Text style={styles.title}>Contact Support</Text>
      <Text style={styles.subtitle}>Need help or have a question? Send us a message and our team will reply by email.</Text>

      {sent ? (
        <View style={styles.successBox}>
          <Text style={styles.successTitle}>Message sent</Text>
          <Text style={styles.successText}>Thank you. We usually respond within a few hours.</Text>
          <TouchableOpacity style={styles.btn} onPress={goBack}>
            <Text style={styles.btnText}>Done</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <>
          <Text style={styles.label}>Your Name</Text>
          <TextInput style={styles.input} value={name} onChangeText={setName} placeholder="Your name" placeholderTextColor={colors.textSecondary} maxLength={120} />

          <Text style={styles.label}>Your email address</Text>
          <TextInput style={styles.input} value={email} onChangeText={setEmail} placeholder="Your email address" placeholderTextColor={colors.textSecondary} keyboardType="email-address" autoCapitalize="none" autoCorrect={false} maxLength={200} />

          <Text style={styles.label}>WhatsApp Number (preferred contact)</Text>
          <TextInput style={styles.input} value={phone} onChangeText={setPhone} placeholder="e.g. 08012345678" placeholderTextColor={colors.textSecondary} keyboardType="phone-pad" maxLength={30} />

          <Text style={styles.label}>Your State</Text>
          <TouchableOpacity style={styles.input} onPress={() => setStatePickerOpen(true)}>
            <Text style={{ color: stateName ? colors.white : colors.textSecondary, fontSize: 14 }}>{stateName || "Select State"}</Text>
          </TouchableOpacity>

          <Text style={styles.label}>Message</Text>
          <TextInput style={[styles.input, styles.multiline]} value={message} onChangeText={setMessage} placeholder="How can we help?" placeholderTextColor={colors.textSecondary} multiline maxLength={3000} />

          <Text style={styles.note}>
            By sending, you agree to our{" "}
            <Text style={styles.link} onPress={() => openWebPage("/privacy")}>Privacy Policy</Text>
            {" "}and understand your information will only be used to respond to your enquiry.
          </Text>

          <TouchableOpacity style={[styles.btn, busy && { opacity: 0.6 }]} onPress={submit} disabled={busy}>
            {busy ? <ActivityIndicator color="#000" /> : <Text style={styles.btnText}>Send Message</Text>}
          </TouchableOpacity>

          <Text style={styles.warn}>We will never ask for your password, bank details, NIN or BVN.</Text>
        </>
      )}

      <Modal visible={statePickerOpen} transparent animationType="slide" onRequestClose={() => setStatePickerOpen(false)}>
        <View style={styles.pickerOverlay}>
          <View style={styles.pickerCard}>
            <Text style={styles.pickerTitle}>Select State</Text>
            <FlatList
              data={STATES}
              keyExtractor={(x) => x}
              renderItem={({ item }) => (
                <TouchableOpacity style={styles.pickerItem} onPress={() => { setStateName(item); setStatePickerOpen(false); }}>
                  <Text style={[styles.pickerItemText, item === stateName && { color: colors.primary, fontWeight: "700" }]}>{item}</Text>
                </TouchableOpacity>
              )}
            />
            <TouchableOpacity onPress={() => setStatePickerOpen(false)}>
              <Text style={styles.pickerCancel}>Cancel</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </KeyboardAwareScroll>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.dark },
  headerRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 12 },
  back: { color: colors.primary, fontSize: 15 },
  title: { color: colors.white, fontSize: 22, fontWeight: "700" },
  subtitle: { color: colors.textSecondary, fontSize: 13, marginTop: 4, marginBottom: 18 },
  label: { color: colors.white, fontSize: 13, fontWeight: "600", marginBottom: 6, marginTop: 12 },
  input: { backgroundColor: "#141414", borderWidth: 1, borderColor: colors.border, borderRadius: 10, color: colors.white, paddingHorizontal: 12, paddingVertical: 11, fontSize: 14 },
  multiline: { minHeight: 120, textAlignVertical: "top" },
  note: { color: colors.textSecondary, fontSize: 12, marginTop: 14, lineHeight: 17 },
  link: { color: colors.primary, fontWeight: "700" },
  btn: { backgroundColor: colors.primary, borderRadius: 10, paddingVertical: 14, alignItems: "center", marginTop: 18 },
  btnText: { color: "#000", fontSize: 15, fontWeight: "700" },
  warn: { color: colors.textSecondary, fontSize: 11, textAlign: "center", marginTop: 14 },
  pickerOverlay: { flex: 1, backgroundColor: "rgba(0,0,0,0.6)", justifyContent: "flex-end" },
  pickerCard: { backgroundColor: "#141414", borderTopLeftRadius: 16, borderTopRightRadius: 16, borderWidth: 1, borderColor: colors.border, padding: 16, maxHeight: "70%" },
  pickerTitle: { color: colors.white, fontSize: 16, fontWeight: "700", marginBottom: 8 },
  pickerItem: { paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: colors.border },
  pickerItemText: { color: colors.white, fontSize: 14 },
  pickerCancel: { color: colors.textSecondary, textAlign: "center", paddingVertical: 14, fontSize: 14 },
  successBox: { backgroundColor: "#141414", borderWidth: 1, borderColor: colors.success, borderRadius: 12, padding: 18, marginTop: 10 },
  successTitle: { color: colors.success, fontSize: 16, fontWeight: "700" },
  successText: { color: colors.white, fontSize: 13, marginTop: 6 },
});
