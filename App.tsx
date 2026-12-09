import React, { useEffect, useState } from "react";
import { Alert, Button, SafeAreaView, ScrollView, Text, TextInput, View } from "react-native";
import { StatusBar } from "expo-status-bar";
import { supabase } from "./src/supabase";
import { chooseEvidence } from "./src/capture";

export default function App() {
  const [email, setEmail] = useState("");
  const [userId, setUserId] = useState<string | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [status, setStatus] = useState("Connect your Supabase project to begin.");

  useEffect(() => {
    if (!supabase) return;
    supabase.auth.getSession().then(({ data }) => setUserId(data.session?.user.id ?? null));
    const { data } = supabase.auth.onAuthStateChange((_event, session) => setUserId(session?.user.id ?? null));
    return () => data.subscription.unsubscribe();
  }, []);

  async function login() {
    if (!supabase) return Alert.alert("Setup required", "Add your Supabase URL and anon key to apps/mobile/.env.");
    const { error } = await supabase.auth.signInWithOtp({ email: email.trim() });
    setStatus(error ? error.message : "Check your email for the sign-in link. Open it on this device.");
  }

  async function pick() {
    try {
      const items = await chooseEvidence();
      setSelected(items.map((item) => item.uri));
      setStatus(`${items.length} file(s) selected. Mobile upload is the next implementation step.`);
    } catch (e) {
      setStatus(e instanceof Error ? e.message : "Could not open media picker.");
    }
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: "#080d18" }}>
      <StatusBar style="light" />
      <ScrollView contentContainerStyle={{ padding: 24, gap: 18 }}>
        <Text style={{ color: "#d6b35d", fontWeight: "900", letterSpacing: 3 }}>REALITY OS</Text>
        <Text style={{ color: "white", fontSize: 34, fontWeight: "800" }}>Reality Passport</Text>
        <Text style={{ color: "#9aaac2", lineHeight: 22 }}>Capture the physical world. Build a history of what changes.</Text>
        {!userId ? (
          <View style={{ gap: 12 }}>
            <TextInput value={email} onChangeText={setEmail} placeholder="Email address" placeholderTextColor="#9aaac2" autoCapitalize="none" keyboardType="email-address" style={{ color: "white", borderColor: "#344866", borderWidth: 1, borderRadius: 10, padding: 14 }} />
            <Button title="Send sign-in link" onPress={login} />
          </View>
        ) : (
          <View style={{ gap: 14 }}>
            <Text style={{ color: "#b8e6d3" }}>Signed in. Your account is connected.</Text>
            <Button title="Choose photos or videos" onPress={pick} />
            <Text style={{ color: "#9aaac2" }}>{selected.length} file(s) selected</Text>
            <Button title="Sign out" onPress={() => supabase?.auth.signOut()} />
          </View>
        )}
        <Text style={{ color: "#d6b35d" }}>{status}</Text>
        <Text style={{ color: "#73839a", fontSize: 12 }}>Mobile capture shell. Complete authenticated upload and observation creation after the web flow is validated.</Text>
      </ScrollView>
    </SafeAreaView>
  );
}
