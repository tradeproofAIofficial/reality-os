import React, { useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator, Alert, Image, Linking, Pressable, SafeAreaView, ScrollView, Share,
  Text, TextInput, View,
} from "react-native";
import * as ImagePicker from "expo-image-picker";
import { sha256 } from "js-sha256";
import { StatusBar } from "expo-status-bar";
import { supabase } from "./lib/supabase";

type AssetType = "property" | "vehicle" | "object" | "equipment" | "location" | "inventory" | "other";
type Asset = { id: string; name: string; asset_type: AssetType; description: string | null; created_at: string };
type Evidence = { id: string; original_filename: string; mime_type: string; byte_size: number; sha256_hex: string; url?: string };
type Observation = { id: string; notes: string | null; server_received_at: string; evidence: Evidence[] };
type ServiceRecord = { id: string; service_date: string; odometer_miles: number | null; service_type: string; parts: string | null; labor_notes: string | null; shop_name: string | null; technician_name: string | null; invoice_reference: string | null; total_cost: number | null };

const GOLD = "#D6B35D";
const BG = "#080D18";
const PANEL = "#111B2B";
const MUTED = "#9AAAC2";
const TYPES: AssetType[] = ["property", "vehicle", "object", "equipment", "location", "inventory", "other"];

function Action({ title, onPress, secondary = false, disabled = false }: {
  title: string; onPress: () => void; secondary?: boolean; disabled?: boolean;
}) {
  return (
    <Pressable disabled={disabled} onPress={onPress} style={{
      backgroundColor: secondary ? "#1A2940" : GOLD, paddingVertical: 13, paddingHorizontal: 16,
      borderRadius: 11, alignItems: "center", opacity: disabled ? 0.45 : 1,
      borderWidth: secondary ? 1 : 0, borderColor: "#344866",
    }}>
      <Text style={{ color: secondary ? "#E7EDF7" : "#111722", fontWeight: "800" }}>{title}</Text>
    </Pressable>
  );
}

export default function App() {
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [userId, setUserId] = useState<string | null>(null);
  const [assets, setAssets] = useState<Asset[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [observations, setObservations] = useState<Observation[]>([]);
  const [serviceRecords, setServiceRecords] = useState<ServiceRecord[]>([]);
  const [serviceDate, setServiceDate] = useState(new Date().toISOString().slice(0, 10));
  const [odometerMiles, setOdometerMiles] = useState("");
  const [serviceType, setServiceType] = useState("Maintenance");
  const [serviceParts, setServiceParts] = useState("");
  const [serviceLabor, setServiceLabor] = useState("");
  const [serviceShop, setServiceShop] = useState("");
  const [serviceTechnician, setServiceTechnician] = useState("");
  const [serviceInvoice, setServiceInvoice] = useState("");
  const [serviceCost, setServiceCost] = useState("");
  const [passportSearch, setPassportSearch] = useState("");
  const [editingAsset, setEditingAsset] = useState(false);
  const [editName, setEditName] = useState("");
  const [editDescription, setEditDescription] = useState("");
  const [newName, setNewName] = useState("");
  const [newDescription, setNewDescription] = useState("");
  const [newType, setNewType] = useState<AssetType>("vehicle");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("Your private record of the physical world.");
  const [codeSent, setCodeSent] = useState(false);

  const selectedAsset = useMemo(() => assets.find((a) => a.id === selectedId) ?? null, [assets, selectedId]);
  const filteredAssets = useMemo(() => {
    const query = passportSearch.trim().toLowerCase();
    if (!query) return assets;
    return assets.filter((asset) => [asset.name, asset.asset_type, asset.description ?? ""]
      .some((value) => value.toLowerCase().includes(query)));
  }, [assets, passportSearch]);

  useEffect(() => {
    if (!supabase) return;
    supabase.auth.getSession().then(({ data }) => setUserId(data.session?.user.id ?? null));
    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      setUserId(session?.user.id ?? null);
    });
    return () => data.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (userId) void loadAssets();
    else { setAssets([]); setSelectedId(null); setObservations([]); }
  }, [userId]);

  useEffect(() => {
    if (selectedId) {
      void loadObservations(selectedId);
      void loadServiceRecords(selectedId);
      const current = assets.find((asset) => asset.id === selectedId);
      setEditName(current?.name ?? "");
      setEditDescription(current?.description ?? "");
      setEditingAsset(false);
    } else { setObservations([]); setServiceRecords([]); }
  }, [selectedId]);

  async function refreshAll() {
    setBusy(true);
    await loadAssets();
    if (selectedId) {
      await loadObservations(selectedId);
      await loadServiceRecords(selectedId);
    }
    setBusy(false);
    setStatus("Your Reality Passports and latest history are up to date.");
  }

  async function loadAssets() {
    if (!supabase) return;
    const { data, error } = await supabase.from("assets")
      .select("id,name,asset_type,description,created_at")
      .order("created_at", { ascending: false });
    if (error) { setStatus(error.message); return; }
    const rows = (data ?? []) as Asset[];
    setAssets(rows);
    if (!selectedId && rows.length) setSelectedId(rows[0].id);
  }

  async function loadObservations(assetId: string) {
    if (!supabase) return;
    const { data, error } = await supabase.from("observations")
      .select("id,notes,server_received_at")
      .eq("asset_id", assetId)
      .order("server_received_at", { ascending: false });
    if (error) { setStatus(error.message); return; }
    const rows: Observation[] = [];
    for (const item of data ?? []) {
      const { data: files } = await supabase.from("evidence_files")
        .select("id,original_filename,mime_type,byte_size,sha256_hex,storage_path")
        .eq("observation_id", item.id);
      const evidence: Evidence[] = [];
      for (const file of files ?? []) {
        const { data: signed } = await supabase.storage.from("reality-evidence")
          .createSignedUrl(file.storage_path, 3600);
        evidence.push({ ...file, url: signed?.signedUrl });
      }
      rows.push({ ...item, evidence });
    }
    setObservations(rows);
  }

  async function loadServiceRecords(assetId: string) {
    if (!supabase) return;
    const { data, error } = await supabase.from("automotive_service_records")
      .select("id,service_date,odometer_miles,service_type,parts,labor_notes,shop_name,technician_name,invoice_reference,total_cost")
      .eq("asset_id", assetId)
      .order("service_date", { ascending: false });
    if (error) {
      setStatus(error.message);
      setServiceRecords([]);
      return;
    }
    setServiceRecords((data ?? []) as ServiceRecord[]);
  }

  async function saveServiceRecord() {
    if (!supabase || !userId || !selectedAsset) return;
    if (selectedAsset.asset_type !== "vehicle") {
      setStatus("Service records are available on vehicle passports.");
      return;
    }
    if (!serviceType.trim()) {
      setStatus("Enter the service or repair type.");
      return;
    }
    const mileage = odometerMiles.trim() ? Number(odometerMiles) : null;
    if (mileage !== null && (!Number.isInteger(mileage) || mileage < 0)) {
      setStatus("Enter a valid whole-number odometer reading.");
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(serviceDate) || Number.isNaN(Date.parse(serviceDate)) || new Date(serviceDate).toISOString().slice(0, 10) !== serviceDate) {
      setStatus("Enter a real service date as YYYY-MM-DD.");
      return;
    }
    const cost = serviceCost.trim() ? Number(serviceCost) : null;
    if (cost !== null && (!Number.isFinite(cost) || cost < 0 || Math.round(cost * 100) !== cost * 100)) {
      setStatus("Enter a valid nonnegative cost with no more than two decimal places.");
      return;
    }
    setBusy(true);
    const { error } = await supabase.from("automotive_service_records").insert({
      asset_id: selectedAsset.id,
      owner_id: userId,
      service_date: serviceDate,
      odometer_miles: mileage,
      service_type: serviceType.trim(),
      parts: serviceParts.trim() || null,
      labor_notes: serviceLabor.trim() || null,
      shop_name: serviceShop.trim() || null,
      technician_name: serviceTechnician.trim() || null,
      invoice_reference: serviceInvoice.trim() || null,
      total_cost: cost,
    });
    setBusy(false);
    if (error) {
      setStatus(error.message);
      return;
    }
    setOdometerMiles("");
    setServiceParts("");
    setServiceLabor("");
    setServiceShop("");
    setServiceTechnician("");
    setServiceInvoice("");
    setServiceCost("");
    await loadServiceRecords(selectedAsset.id);
    setStatus("Automotive service record saved.");
  }

  async function sendCode() {
    if (!supabase) { setStatus("Setup required: add the Supabase values to apps/mobile/.env."); return; }
    if (!email.trim()) { setStatus("Enter your email address."); return; }
    setBusy(true);
    const { error } = await supabase.auth.signInWithOtp({ email: email.trim() });
    setBusy(false);
    if (error) setStatus(error.message);
    else { setCodeSent(true); setStatus("A sign-in code was sent. Enter the code from your email."); }
  }

  async function verifyCode() {
    if (!supabase) return;
    setBusy(true);
    const { error } = await supabase.auth.verifyOtp({ email: email.trim(), token: code.trim(), type: "email" });
    setBusy(false);
    setStatus(error ? error.message : "Signed in.");
  }

  async function updateAsset() {
    if (!supabase || !selectedAsset || !editName.trim()) {
      setStatus("Enter a name before saving passport details.");
      return;
    }
    setBusy(true);
    const { error } = await supabase.from("assets").update({
      name: editName.trim(),
      description: editDescription.trim() || null,
    }).eq("id", selectedAsset.id);
    setBusy(false);
    if (error) { setStatus(error.message); return; }
    await loadAssets();
    setEditingAsset(false);
    setStatus("Passport details updated.");
  }

  async function createAsset() {
    if (!supabase || !userId || !newName.trim()) { setStatus("Enter a name for this Reality Passport."); return; }
    setBusy(true);
    const { data, error } = await supabase.from("assets").insert({
      owner_id: userId, name: newName.trim(), asset_type: newType,
      description: newDescription.trim() || null,
    }).select("id").single();
    setBusy(false);
    if (error) { setStatus(error.message); return; }
    setNewName(""); setNewDescription("");
    await loadAssets();
    setSelectedId(data.id);
    setStatus("Reality Passport created.");
  }

  async function chooseFiles(camera: boolean) {
    if (camera) {
      const permission = await ImagePicker.requestCameraPermissionsAsync();
      if (!permission.granted) { setStatus("Camera permission is required to take a new photo."); return; }
    } else {
      const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) { setStatus("Photo library permission is required to select evidence."); return; }
    }
    const result = camera
      ? await ImagePicker.launchCameraAsync({ mediaTypes: ["images"], quality: 0.85 })
      : await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images", "videos"], allowsMultipleSelection: true, selectionLimit: 10, quality: 0.85 });
    if (result.canceled || !result.assets.length) return;
    await saveObservation(result.assets, camera);
  }

  async function saveObservation(files: ImagePicker.ImagePickerAsset[], capturedWithCamera: boolean) {
    if (!supabase || !userId || !selectedAsset) return;
    const maxFileBytes = 50 * 1024 * 1024;
    if (files.length > 10) {
      setStatus("Choose no more than 10 files in one observation.");
      return;
    }
    if (files.some((file) => typeof file.fileSize === "number" && file.fileSize > maxFileBytes)) {
      setStatus("One or more files exceed the 50 MB per-file limit. Choose smaller files and try again.");
      return;
    }
    setBusy(true);
    setStatus("Saving observation…");
    const { data: observation, error: observationError } = await supabase.from("observations")
      .insert({
        asset_id: selectedAsset.id, owner_id: userId, notes: notes.trim() || null,
        capture_method: files.some((f) => f.type === "video") ? "video" : capturedWithCamera ? "camera" : "upload",
      }).select("id").single();
    if (observationError) { setBusy(false); setStatus(observationError.message); return; }

    const uploadedPaths: string[] = [];
    for (const file of files) {
      try {
        const response = await fetch(file.uri);
        const buffer = await response.arrayBuffer();
        if (buffer.byteLength > maxFileBytes) {
          throw new Error("A selected file exceeds the 50 MB limit. The incomplete observation was removed; please choose a smaller file.");
        }
        const bytes = new Uint8Array(buffer);
        const mime = file.mimeType || (file.type === "video" ? "video/mp4" : "image/jpeg");
        const original = file.fileName || `evidence-${Date.now()}${file.type === "video" ? ".mp4" : ".jpg"}`;
        const safeName = original.replace(/[^a-zA-Z0-9._-]/g, "_");
        const storagePath = `${userId}/${selectedAsset.id}/${observation.id}/${Date.now()}_${safeName}`;
        const digest = sha256(bytes);
        const { error: uploadError } = await supabase.storage.from("reality-evidence")
          .upload(storagePath, bytes, { contentType: mime, upsert: false });
        if (uploadError) throw uploadError;
        uploadedPaths.push(storagePath);
        const { error: metadataError } = await supabase.from("evidence_files").insert({
          observation_id: observation.id, asset_id: selectedAsset.id, owner_id: userId,
          storage_path: storagePath, original_filename: original, mime_type: mime,
          byte_size: bytes.byteLength, sha256_hex: digest,
        });
        if (metadataError) throw metadataError;
      } catch (error) {
        // Roll back this observation so a failed multi-file upload does not leave
        // a misleading partial record or orphaned evidence objects.
        await supabase.from("evidence_files").delete().eq("observation_id", observation.id);
        if (uploadedPaths.length) {
          await supabase.storage.from("reality-evidence").remove(uploadedPaths);
        }
        await supabase.from("observations").delete().eq("id", observation.id);
        setStatus(error instanceof Error ? error.message : "Evidence upload failed. The incomplete observation was removed; please try again.");
        setBusy(false);
        return;
      }
    }
    setNotes("");
    await loadObservations(selectedAsset.id);
    setBusy(false);
    setStatus("Observation and evidence saved. The server receipt time is recorded; the hash helps detect later file changes.");
  }

  async function openEvidence(url?: string) {
    if (!url) return;
    try {
      await Linking.openURL(url);
    } catch {
      setStatus("This evidence could not be opened on this device. Refresh the passport and try again.");
    }
  }

  async function shareServiceHistory() {
    if (!selectedAsset || selectedAsset.asset_type !== "vehicle") return;
    const ordered = [...serviceRecords].sort((a, b) => b.service_date.localeCompare(a.service_date));
    const lines = [
      "REALITY OS — VEHICLE SERVICE HISTORY",
      selectedAsset.name,
      `Report prepared: ${new Date().toLocaleString()}`,
      "",
      ...ordered.flatMap((record) => [
        `${record.service_date} — ${record.service_type}`,
        record.odometer_miles !== null ? `Odometer: ${record.odometer_miles.toLocaleString()} miles` : "",
        record.parts ? `Parts: ${record.parts}` : "",
        record.shop_name ? `Shop: ${record.shop_name}` : "",
        record.technician_name ? `Technician: ${record.technician_name}` : "",
        record.invoice_reference ? `Invoice / work order: ${record.invoice_reference}` : "",
        record.total_cost !== null ? `Total cost: ${Number(record.total_cost).toFixed(2)}` : "",
        record.labor_notes ? `Work notes: ${record.labor_notes}` : "",
        "",
      ].filter(Boolean)),
      ordered.length ? "" : "No service records have been added.",
      "Record status: Entries are owner-submitted records unless separately identified as professionally verified.",
      "This report is a record summary, not a mechanical inspection, safety certification, or warranty.",
    ];
    try {
      await Share.share({ title: `${selectedAsset.name} service history`, message: lines.join("\\n") });
    } catch {
      setStatus("The service history could not be shared on this device.");
    }
  }

  async function deleteAccount() {
    const client = supabase;
    if (!client || !userId) return;
    Alert.alert(
      "Request account deletion?",
      "This will submit a formal deletion request for your REALITY OS account. Your account remains active until the request is processed.",
      [
        { text: "Cancel", style: "cancel" },
        { text: "Submit request", style: "destructive", onPress: async () => {
          setBusy(true);
          const { data: userData } = await client.auth.getUser();
          const accountEmail = userData.user?.email;
          if (!accountEmail) { setBusy(false); setStatus("We could not verify your account email. Please contact support."); return; }
          const { error } = await client.from("account_deletion_requests").insert({ user_id: userId, email: accountEmail });
          setBusy(false);
          if (error) { setStatus(error.message); return; }
          setStatus("Your deletion request has been submitted. Your account remains active until it is processed.");
          await client.auth.signOut();
        } },
      ],
    );
  }

  if (!userId) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: BG }}>
        <StatusBar style="light" />
        <ScrollView contentContainerStyle={{ flexGrow: 1, justifyContent: "center", padding: 24, gap: 18 }}>
          <Text style={{ color: GOLD, fontWeight: "900", letterSpacing: 4 }}>REALITY OS</Text>
          <Text style={{ color: "white", fontSize: 36, fontWeight: "900" }}>Your world's history, organized.</Text>
          <Text style={{ color: MUTED, fontSize: 16, lineHeight: 24 }}>Create private Reality Passports for vehicles, properties, equipment, and the things that matter.</Text>
          <View style={{ backgroundColor: PANEL, padding: 18, borderRadius: 16, gap: 12, borderColor: "#263954", borderWidth: 1 }}>
            <Text style={{ color: "white", fontSize: 18, fontWeight: "800" }}>Sign in securely</Text>
            <TextInput value={email} onChangeText={setEmail} placeholder="Email address" placeholderTextColor={MUTED} keyboardType="email-address" autoCapitalize="none" style={{ color: "white", borderColor: "#344866", borderWidth: 1, borderRadius: 10, padding: 14 }} />
            {codeSent && <TextInput value={code} onChangeText={setCode} placeholder="Email verification code" placeholderTextColor={MUTED} keyboardType="number-pad" style={{ color: "white", borderColor: "#344866", borderWidth: 1, borderRadius: 10, padding: 14 }} />}
            <Action title={busy ? "Please wait…" : codeSent ? "Verify code" : "Email me a sign-in code"} onPress={codeSent ? verifyCode : sendCode} disabled={busy} />
            {codeSent && <Pressable onPress={sendCode}><Text style={{ color: GOLD, textAlign: "center" }}>Send another code</Text></Pressable>}
          </View>
          <Text style={{ color: MUTED, fontSize: 13 }}>{status}</Text>
          <Text style={{ color: "#71829A", fontSize: 11, lineHeight: 17 }}>Private by default. AI-generated findings and professional attestations are kept distinct from user-submitted evidence.</Text>
        </ScrollView>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: BG }}>
      <StatusBar style="light" />
      <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 48, gap: 18 }}>
        <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
          <View>
            <Text style={{ color: GOLD, fontWeight: "900", letterSpacing: 3 }}>REALITY OS</Text>
            <Text style={{ color: "white", fontSize: 26, fontWeight: "900", marginTop: 5 }}>Reality Passports</Text>
          </View>
          <View style={{ flexDirection: "row", gap: 14, alignItems: "center" }}><Pressable onPress={refreshAll} disabled={busy}><Text style={{ color: GOLD, fontWeight: "800" }}>Refresh</Text></Pressable><Pressable onPress={() => supabase?.auth.signOut()}><Text style={{ color: MUTED, fontWeight: "700" }}>Sign out</Text></Pressable></View>
        </View>

        <View style={{ backgroundColor: PANEL, borderRadius: 16, padding: 16, borderWidth: 1, borderColor: "#263954", gap: 12 }}>
          <Text style={{ color: "white", fontSize: 18, fontWeight: "800" }}>Create a Passport</Text>
          <TextInput value={newName} onChangeText={setNewName} placeholder="Name (e.g. 2014 Honda Pilot)" placeholderTextColor={MUTED} style={{ color: "white", borderColor: "#344866", borderWidth: 1, borderRadius: 10, padding: 12 }} />
          <TextInput value={newDescription} onChangeText={setNewDescription} placeholder="Description (optional)" placeholderTextColor={MUTED} multiline style={{ color: "white", borderColor: "#344866", borderWidth: 1, borderRadius: 10, padding: 12, minHeight: 54 }} />
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
            {TYPES.map((type) => (
              <Pressable key={type} onPress={() => setNewType(type)} style={{ backgroundColor: newType === type ? GOLD : "#1A2940", borderRadius: 20, paddingVertical: 8, paddingHorizontal: 12 }}>
                <Text style={{ color: newType === type ? "#111722" : "white", fontWeight: "700", textTransform: "capitalize" }}>{type}</Text>
              </Pressable>
            ))}
          </ScrollView>
          <Action title="Create Reality Passport" onPress={createAsset} disabled={busy} />
        </View>

        <View style={{ gap: 10 }}>
          <Text style={{ color: "white", fontSize: 18, fontWeight: "800" }}>Your Passports ({assets.length})</Text>
          {assets.length > 0 && <TextInput value={passportSearch} onChangeText={setPassportSearch} placeholder="Search name, type, or description" placeholderTextColor={MUTED} autoCapitalize="none" returnKeyType="search" style={{ color: "white", borderColor: "#344866", borderWidth: 1, borderRadius: 10, padding: 12 }} />}
          {assets.length === 0 && <Text style={{ color: MUTED }}>Your passports will appear here after you create one.</Text>}
          {assets.length > 0 && filteredAssets.length === 0 && <Text style={{ color: MUTED }}>No passports match that search.</Text>}
          {filteredAssets.map((asset) => (
            <Pressable key={asset.id} onPress={() => setSelectedId(asset.id)} style={{ backgroundColor: selectedId === asset.id ? "#1C2C44" : PANEL, borderWidth: 1, borderColor: selectedId === asset.id ? GOLD : "#263954", borderRadius: 13, padding: 14 }}>
              <Text style={{ color: "white", fontWeight: "800", fontSize: 16 }}>{asset.name}</Text>
              <Text style={{ color: MUTED, marginTop: 4, textTransform: "capitalize" }}>{asset.asset_type} · Added {new Date(asset.created_at).toLocaleDateString()}</Text>
            </Pressable>
          ))}
        </View>

        {selectedAsset && (
          <View style={{ backgroundColor: PANEL, borderRadius: 16, padding: 16, borderWidth: 1, borderColor: "#263954", gap: 12 }}>
            <Text style={{ color: GOLD, fontWeight: "800", letterSpacing: 1 }}>PASSPORT HISTORY</Text>
            <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
              <Text style={{ color: "white", fontSize: 21, fontWeight: "900", flex: 1 }}>{selectedAsset.name}</Text>
              <Pressable onPress={() => { setEditName(selectedAsset.name); setEditDescription(selectedAsset.description ?? ""); setEditingAsset((value) => !value); }}>
                <Text style={{ color: GOLD, fontWeight: "800" }}>{editingAsset ? "Close edit" : "Edit details"}</Text>
              </Pressable>
            </View>
            {editingAsset && (
              <View style={{ backgroundColor: "#0B1423", borderRadius: 12, padding: 12, gap: 10 }}>
                <TextInput value={editName} onChangeText={setEditName} placeholder="Passport name" placeholderTextColor={MUTED} style={{ color: "white", borderColor: "#344866", borderWidth: 1, borderRadius: 10, padding: 12 }} />
                <TextInput value={editDescription} onChangeText={setEditDescription} placeholder="Description" placeholderTextColor={MUTED} multiline style={{ color: "white", borderColor: "#344866", borderWidth: 1, borderRadius: 10, padding: 12, minHeight: 64 }} />
                <Action title={busy ? "Saving…" : "Save passport details"} onPress={updateAsset} disabled={busy} />
              </View>
            )}
            {selectedAsset.asset_type === "vehicle" && (
              <View style={{ backgroundColor: "#0B1423", borderRadius: 12, padding: 13, gap: 10 }}>
                <Text style={{ color: GOLD, fontSize: 16, fontWeight: "900" }}>SERVICE & REPAIR RECORD</Text>
                <Text style={{ color: MUTED, fontSize: 12 }}>Add a dated maintenance or repair entry to this vehicle's history.</Text>
                <TextInput value={serviceDate} onChangeText={setServiceDate} placeholder="Service date (YYYY-MM-DD)" placeholderTextColor={MUTED} style={{ color: "white", borderColor: "#344866", borderWidth: 1, borderRadius: 10, padding: 11 }} />
                <TextInput value={odometerMiles} onChangeText={setOdometerMiles} placeholder="Odometer mileage (optional)" placeholderTextColor={MUTED} keyboardType="number-pad" style={{ color: "white", borderColor: "#344866", borderWidth: 1, borderRadius: 10, padding: 11 }} />
                <TextInput value={serviceType} onChangeText={setServiceType} placeholder="Service type (e.g. oil change, brakes)" placeholderTextColor={MUTED} style={{ color: "white", borderColor: "#344866", borderWidth: 1, borderRadius: 10, padding: 11 }} />
                <TextInput value={serviceParts} onChangeText={setServiceParts} placeholder="Parts used (optional)" placeholderTextColor={MUTED} multiline style={{ color: "white", borderColor: "#344866", borderWidth: 1, borderRadius: 10, padding: 11 }} />
                <TextInput value={serviceShop} onChangeText={setServiceShop} placeholder="Repair shop / service provider (optional)" placeholderTextColor={MUTED} style={{ color: "white", borderColor: "#344866", borderWidth: 1, borderRadius: 10, padding: 11 }} />
                <TextInput value={serviceTechnician} onChangeText={setServiceTechnician} placeholder="Technician name (optional)" placeholderTextColor={MUTED} style={{ color: "white", borderColor: "#344866", borderWidth: 1, borderRadius: 10, padding: 11 }} />
                <TextInput value={serviceInvoice} onChangeText={setServiceInvoice} placeholder="Invoice / work-order number (optional)" placeholderTextColor={MUTED} style={{ color: "white", borderColor: "#344866", borderWidth: 1, borderRadius: 10, padding: 11 }} />
                <TextInput value={serviceCost} onChangeText={setServiceCost} placeholder="Total cost in USD (optional)" placeholderTextColor={MUTED} keyboardType="decimal-pad" style={{ color: "white", borderColor: "#344866", borderWidth: 1, borderRadius: 10, padding: 11 }} />
                <TextInput value={serviceLabor} onChangeText={setServiceLabor} placeholder="Work / technician notes (optional)" placeholderTextColor={MUTED} multiline style={{ color: "white", borderColor: "#344866", borderWidth: 1, borderRadius: 10, padding: 11, minHeight: 60, textAlignVertical: "top" }} />
                <Action title={busy ? "Saving…" : "Save service record"} onPress={saveServiceRecord} disabled={busy} />
                <Text style={{ color: MUTED, fontWeight: "700" }}>{serviceRecords.length} service record(s)</Text>
                <Action title="Share vehicle service history" onPress={shareServiceHistory} secondary disabled={busy} />
                {serviceRecords.map((record) => (
                  <View key={record.id} style={{ borderTopWidth: 1, borderTopColor: "#344866", paddingTop: 10, gap: 4 }}>
                    <Text style={{ color: GOLD, fontWeight: "800" }}>{record.service_date} · {record.service_type}</Text>
                    {record.odometer_miles !== null && <Text style={{ color: "white", fontSize: 12 }}>{record.odometer_miles.toLocaleString()} miles</Text>}
                    {!!record.parts && <Text style={{ color: MUTED, fontSize: 12 }}>Parts: {record.parts}</Text>}
                    {!!record.shop_name && <Text style={{ color: MUTED, fontSize: 12 }}>Shop: {record.shop_name}</Text>}
                    {!!record.technician_name && <Text style={{ color: MUTED, fontSize: 12 }}>Technician: {record.technician_name}</Text>}
                    {!!record.invoice_reference && <Text style={{ color: MUTED, fontSize: 12 }}>Invoice / work order: {record.invoice_reference}</Text>}
                    {record.total_cost !== null && <Text style={{ color: MUTED, fontSize: 12 }}>Total cost: ${Number(record.total_cost).toFixed(2)}</Text>}
                    {!!record.labor_notes && <Text style={{ color: MUTED, fontSize: 12 }}>Work notes: {record.labor_notes}</Text>}
                  </View>
                ))}
              </View>
            )}
            <TextInput value={notes} onChangeText={setNotes} placeholder="What would you like to record?" placeholderTextColor={MUTED} multiline style={{ color: "white", borderColor: "#344866", borderWidth: 1, borderRadius: 10, padding: 12, minHeight: 76, textAlignVertical: "top" }} />
            <View style={{ flexDirection: "row", gap: 10 }}>
              <View style={{ flex: 1 }}><Action title="Take photo" onPress={() => chooseFiles(true)} disabled={busy} /></View>
              <View style={{ flex: 1 }}><Action title="Add media" onPress={() => chooseFiles(false)} secondary disabled={busy} /></View>
            </View>
            {busy && <ActivityIndicator color={GOLD} />}
            <Text style={{ color: MUTED, fontWeight: "700" }}>{observations.length} recorded observation(s)</Text>
            {observations.map((item) => (
              <View key={item.id} style={{ borderTopWidth: 1, borderTopColor: "#344866", paddingTop: 12, gap: 8 }}>
                <Text style={{ color: GOLD, fontSize: 12 }}>{new Date(item.server_received_at).toLocaleString()}</Text>
                <Text style={{ color: "white" }}>{item.notes || "Evidence record"}</Text>
                {item.evidence.map((file) => (
                  <View key={file.id} style={{ gap: 5 }}>
                    {file.url && file.mime_type.startsWith("image/") && <Pressable onPress={() => openEvidence(file.url)}><Image source={{ uri: file.url }} style={{ width: "100%", height: 180, borderRadius: 10 }} resizeMode="cover" /></Pressable>}
                    {file.url && <Pressable onPress={() => openEvidence(file.url)} style={{ backgroundColor: "#1A2940", borderRadius: 9, paddingVertical: 10, paddingHorizontal: 12, alignSelf: "flex-start" }}><Text style={{ color: GOLD, fontWeight: "800" }}>{file.mime_type.startsWith("video/") ? "Open video" : "Open full-size image"}</Text></Pressable>}
                    <Text style={{ color: MUTED, fontSize: 12 }}>{file.original_filename} · {(file.byte_size / 1024 / 1024).toFixed(2)} MB</Text>
                    <Text style={{ color: "#71829A", fontSize: 10 }}>SHA-256: {file.sha256_hex.slice(0, 24)}…</Text>
                  </View>
                ))}
              </View>
            ))}
          </View>
        )}

        <View style={{ gap: 8 }}>
          <Text style={{ color: MUTED, fontSize: 12, lineHeight: 18 }}>{status}</Text>
          <Pressable onPress={deleteAccount}><Text style={{ color: "#D6B35D", fontSize: 12, textDecorationLine: "underline" }}>Request account deletion</Text></Pressable>
          <Text style={{ color: "#71829A", fontSize: 10, lineHeight: 15 }}>Evidence timestamps record server receipt. File hashes help detect later changes but do not independently prove capture time, location, authorship, or ownership. AI output is not a professional inspection or appraisal.</Text>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}
