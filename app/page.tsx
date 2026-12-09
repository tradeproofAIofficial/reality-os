"use client";

import { ChangeEvent, useEffect, useState } from "react";
import { supabase } from "../lib/supabase";

type Asset = { id: string; name: string; asset_type: string; created_at: string };
type Observation = { id: string; notes: string | null; server_received_at: string; created_at: string };
type Evidence = { id: string; observation_id: string; storage_path: string; original_filename: string; mime_type: string; signedUrl?: string };
type ChangeEventRecord = { id: string; earlier_observation_id: string | null; later_observation_id: string | null; change_summary: string; status: string; created_at: string };
type AIAnalysis = { overall_summary: string; findings: { category: string; description: string; direction: string; confidence: number; earlier_evidence: string; later_evidence: string }[]; limitations: string[]; follow_up_needed: boolean };

async function sha256(file: File) {
  const bytes = await file.arrayBuffer();
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

export default function Home() {
  const [email, setEmail] = useState("");
  const [userId, setUserId] = useState<string | null>(null);
  const [assets, setAssets] = useState<Asset[]>([]);
  const [assetName, setAssetName] = useState("");
  const [assetType, setAssetType] = useState("object");
  const [selectedAsset, setSelectedAsset] = useState("");
  const [notes, setNotes] = useState("");
  const [media, setMedia] = useState<File[]>([]);
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const [observations, setObservations] = useState<Observation[]>([]);
  const [evidence, setEvidence] = useState<Evidence[]>([]);
  const [historyRefresh, setHistoryRefresh] = useState(0);
  const [earlierId, setEarlierId] = useState("");
  const [laterId, setLaterId] = useState("");
  const [changeSummary, setChangeSummary] = useState("");
  const [changeEvents, setChangeEvents] = useState<ChangeEventRecord[]>([]);
  const [aiAnalysis, setAiAnalysis] = useState<AIAnalysis | null>(null);
  const [aiModel, setAiModel] = useState("");
  const [aiBusy, setAiBusy] = useState(false);

  useEffect(() => {
    if (!supabase) return;
    supabase.auth.getSession().then(({ data }) => setUserId(data.session?.user.id ?? null));
    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      setUserId(session?.user.id ?? null);
    });
    return () => listener.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (!supabase || !userId) return;
    supabase.from("assets").select("id,name,asset_type,created_at").order("created_at", { ascending: false })
      .then(({ data, error }) => {
        if (error) setStatus(error.message);
        else {
          const rows = (data ?? []) as Asset[];
          setAssets(rows);
          if (!selectedAsset && rows[0]) setSelectedAsset(rows[0].id);
        }
      });
  }, [userId, selectedAsset]);

  useEffect(() => {
    if (!supabase || !userId || !selectedAsset) { setObservations([]); setEvidence([]); return; }
    let cancelled = false;
    async function loadHistory() {
      const { data: rows, error } = await supabase!.from("observations")
        .select("id,notes,server_received_at,created_at")
        .eq("asset_id", selectedAsset)
        .order("server_received_at", { ascending: false });
      if (cancelled) return;
      if (error) { setStatus(error.message); return; }
      const items = (rows ?? []) as Observation[];
      setObservations(items);
      if (items.length >= 2) {
        setEarlierId((current) => current && items.some((item) => item.id === current) ? current : items[items.length - 1].id);
        setLaterId((current) => current && items.some((item) => item.id === current) ? current : items[0].id);
      } else { setEarlierId(""); setLaterId(""); }
      const { data: changes, error: changesError } = await supabase!.from("change_events").select("id,earlier_observation_id,later_observation_id,change_summary,status,created_at").eq("asset_id", selectedAsset).order("created_at", { ascending: false });
      if (cancelled) return;
      if (changesError) { setStatus(changesError.message); return; }
      setChangeEvents((changes ?? []) as ChangeEventRecord[]);
      if (!items.length) { setEvidence([]); return; }
      const { data: files, error: filesError } = await supabase!.from("evidence_files")
        .select("id,observation_id,storage_path,original_filename,mime_type")
        .in("observation_id", items.map((item) => item.id));
      if (cancelled) return;
      if (filesError) { setStatus(filesError.message); return; }
      const withUrls = await Promise.all((files ?? []).map(async (file) => {
        const { data } = await supabase!.storage.from("reality-evidence").createSignedUrl(file.storage_path, 3600);
        return { ...file, signedUrl: data?.signedUrl } as Evidence;
      }));
      if (!cancelled) setEvidence(withUrls);
    }
    loadHistory();
    return () => { cancelled = true; };
  }, [userId, selectedAsset, historyRefresh]);

  async function saveComparison() {
    if (!supabase || !userId || !selectedAsset) return;
    if (!earlierId || !laterId || earlierId === laterId) return setStatus("Choose two different observations to compare.");
    if (!changeSummary.trim()) return setStatus("Describe the change you observed before saving.");
    setBusy(true); setStatus("Saving documented comparison...");
    const { data, error } = await supabase.from("change_events").insert({ asset_id: selectedAsset, owner_id: userId, earlier_observation_id: earlierId, later_observation_id: laterId, change_summary: changeSummary.trim(), status: "user_confirmed" }).select("id,earlier_observation_id,later_observation_id,change_summary,status,created_at").single();
    if (error) setStatus(error.message);
    else { setChangeEvents((current) => [data as ChangeEventRecord, ...current]); setChangeSummary(""); setStatus("Comparison saved to this Reality Passport."); }
    setBusy(false);
  }

  async function analyzeComparison() {
    if (!supabase) { setStatus("The app connection is not ready. Refresh the page and sign in again."); return; }
    if (!selectedAsset) { setStatus("Select a Reality Passport first."); return; }
    if (!earlierId || !laterId) { setStatus("Choose both an earlier and a later observation."); return; }
    if (earlierId === laterId) { setStatus("Choose two different observations."); return; }
    if (!evidence.some((file) => file.observation_id === earlierId && file.mime_type.startsWith("image/")) || !evidence.some((file) => file.observation_id === laterId && file.mime_type.startsWith("image/"))) { setStatus("Add at least one photo to each selected observation."); return; }
    setAiBusy(true); setAiAnalysis(null); setStatus("AI is reviewing the two photos...");
    const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
    const token = sessionData.session?.access_token;
    if (sessionError || !token) { setStatus("Your sign-in session expired. Sign in again."); setAiBusy(false); return; }
    try {
      const response = await fetch("/api/compare", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ assetId: selectedAsset, earlierObservationId: earlierId, laterObservationId: laterId })
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "AI comparison failed.");
      setAiAnalysis(result.analysis as AIAnalysis);
      setAiModel(result.model || "AI vision model");
      setStatus("AI photo review complete. Check each finding before saving it to the passport.");
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "AI comparison failed. Please try again.");
    } finally { setAiBusy(false); }
  }

  async function saveAIReport() {
    if (!supabase || !userId || !selectedAsset || !aiAnalysis) return;
    const summary = [
      "AI-assisted visual comparison:",
      aiAnalysis.overall_summary,
      ...aiAnalysis.findings.map((finding, index) => `${index + 1}. [${finding.category}; ${finding.direction}; confidence ${Math.round(finding.confidence * 100)}%] ${finding.description}`),
      aiAnalysis.limitations.length ? "Limitations: " + aiAnalysis.limitations.join(" ") : ""
    ].filter(Boolean).join("\\n");
    const confidenceValues = aiAnalysis.findings.map((finding) => Number(finding.confidence)).filter((value) => Number.isFinite(value));
    const confidence = confidenceValues.length ? confidenceValues.reduce((sum, value) => sum + value, 0) / confidenceValues.length : null;
    setBusy(true); setStatus("Saving AI report...");
    const { data, error } = await supabase.from("change_events").insert({
      asset_id: selectedAsset, owner_id: userId, earlier_observation_id: earlierId,
      later_observation_id: laterId, change_summary: summary, confidence,
      analysis_model: aiModel, status: "ai_suggested"
    }).select("id,earlier_observation_id,later_observation_id,change_summary,status,created_at").single();
    if (error) setStatus(error.message);
    else { setChangeEvents((current) => [data as ChangeEventRecord, ...current]); setStatus("AI report saved to this Reality Passport. Findings remain suggestions until verified."); }
    setBusy(false);
  }

  async function signIn() {
    if (!supabase) return setStatus("Add your Supabase URL and anon key to .env.local first.");
    if (!email.trim()) return setStatus("Enter your email address.");
    setBusy(true); setStatus("Sending your secure sign-in link...");
    const { error } = await supabase.auth.signInWithOtp({
      email: email.trim(),
      options: { emailRedirectTo: window.location.origin }
    });
    setStatus(error ? error.message : "Check your email and open the sign-in link on this device.");
    setBusy(false);
  }

  async function signOut() {
    if (!supabase) return;
    await supabase.auth.signOut();
    setAssets([]); setSelectedAsset(""); setStatus("Signed out.");
  }

  async function createAsset() {
    if (!supabase || !userId) return;
    if (!assetName.trim()) return setStatus("Enter an asset name.");
    setBusy(true); setStatus("Creating Reality Passport...");
    const { data, error } = await supabase.from("assets").insert({
      owner_id: userId, name: assetName.trim(), asset_type: assetType
    }).select("id,name,asset_type,created_at").single();
    if (error) setStatus(error.message);
    else {
      const row = data as Asset;
      setAssets((old) => [row, ...old]);
      setSelectedAsset(row.id);
      setAssetName("");
      setStatus("Reality Passport created.");
    }
    setBusy(false);
  }

  function onFiles(e: ChangeEvent<HTMLInputElement>) {
    setMedia(Array.from(e.target.files ?? []));
  }

  async function recordObservation() {
    if (!supabase || !userId) return;
    if (!selectedAsset) return setStatus("Create or select an asset first.");
    if (media.length === 0) return setStatus("Choose at least one photo or video.");
    if (media.some((f) => f.size > 100 * 1024 * 1024)) return setStatus("Each file must be under 100 MB.");
    setBusy(true); setStatus("Creating observation...");
    const { data: observation, error: obsError } = await supabase.from("observations").insert({
      asset_id: selectedAsset,
      owner_id: userId,
      notes: notes.trim() || null,
      capture_method: media.some((f) => f.type.startsWith("video/")) ? "video" : "upload"
    }).select("id").single();

    if (obsError || !observation) {
      setStatus(obsError?.message ?? "Could not create observation.");
      setBusy(false); return;
    }

    for (const file of media) {
      const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
      const path = `${userId}/${selectedAsset}/${observation.id}/${crypto.randomUUID()}-${safeName}`;
      const hash = await sha256(file);
      const { error: uploadError } = await supabase.storage.from("reality-evidence").upload(path, file, {
        contentType: file.type || "application/octet-stream",
        upsert: false
      });
      if (uploadError) {
        setStatus(`Observation saved, but upload failed for ${file.name}: ${uploadError.message}`);
        setBusy(false); return;
      }
      const { error: rowError } = await supabase.from("evidence_files").insert({
        observation_id: observation.id,
        asset_id: selectedAsset,
        owner_id: userId,
        storage_path: path,
        original_filename: file.name,
        mime_type: file.type || "application/octet-stream",
        byte_size: file.size,
        sha256_hex: hash
      });
      if (rowError) {
        setStatus(`File uploaded, but evidence metadata failed: ${rowError.message}`);
        setBusy(false); return;
      }
    }
    setNotes(""); setMedia([]);
    const picker = document.getElementById("evidence-picker") as HTMLInputElement | null;
    if (picker) picker.value = "";
    setStatus(`Observation saved with ${media.length} evidence file(s). Server receipt time is recorded.`);
    setHistoryRefresh((value) => value + 1);
    setBusy(false);
  }

  return (
    <main>
      <header><div className="brand">REALITY OS</div><small>THE PHYSICAL WORLD, REMEMBERED</small></header>
      <div className="kicker">Reality Passport · Prototype 0.1</div>
      <h1>Give the physical world a memory.</h1>
      <p>Record an object or place today. Return later to compare observations and understand what changed.</p>

      {!userId ? (
        <section className="panel">
          <h2>Sign in to begin</h2>
          <label htmlFor="email">Email address</label>
          <input id="email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" />
          <button onClick={signIn} disabled={busy}>Send secure sign-in link</button>
        </section>
      ) : (
        <>
          <section className="panel">
            <div className="grid">
              <div><h2>Your Reality Passports</h2><p>Create a record for a home, vehicle, object, machine, or location.</p></div>
              <div style={{ textAlign: "right" }}><button onClick={signOut}>Sign out</button></div>
            </div>
            <label htmlFor="asset-name">Asset / place name</label>
            <input id="asset-name" value={assetName} onChange={(e) => setAssetName(e.target.value)} placeholder="e.g. My Honda, Front porch, Workshop" />
            <label htmlFor="asset-type">Type</label>
            <select id="asset-type" value={assetType} onChange={(e) => setAssetType(e.target.value)}>
              <option value="object">Object</option><option value="property">Property</option>
              <option value="vehicle">Vehicle</option><option value="equipment">Equipment</option>
              <option value="location">Location</option><option value="inventory">Inventory</option>
              <option value="other">Other</option>
            </select>
            <button onClick={createAsset} disabled={busy}>Create Reality Passport</button>
            {assets.length > 0 && <>
              <p><label htmlFor="asset-select">Select a passport to document</label></p>
              <select id="asset-select" value={selectedAsset} onChange={(e) => setSelectedAsset(e.target.value)}>
                {assets.map((asset) => <option key={asset.id} value={asset.id}>{asset.name} · {asset.asset_type}</option>)}
              </select>
            </>}
          </section>
          <section className="panel">
            <h2>Capture an observation</h2>
            <p>Add photos, video, and notes. Each upload receives a SHA-256 file digest and a server receipt timestamp.</p>
            <label htmlFor="observation-notes">What are we looking at?</label>
            <textarea id="observation-notes" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Describe the current condition, visible details, or context..." />
            <div className="file">
              <label htmlFor="evidence-picker">Photos and videos</label>
              <input id="evidence-picker" type="file" accept="image/*,video/*" multiple onChange={onFiles} />
              <small>{media.length} file(s) selected. Maximum 100 MB per file.</small>
            </div>
            <p><button onClick={recordObservation} disabled={busy || !selectedAsset}>Save observation and evidence</button></p>
          </section>
          <section className="panel">
            <h2>Reality Delta Engine · Compare observations</h2>
            <p>Choose an earlier and a later observation. Review their saved evidence, then record the change you can actually verify.</p>
            {observations.length < 2 ? <p>At least two saved observations are needed before a comparison can be made.</p> : <>
              <label htmlFor="earlier-observation">Earlier observation</label>
              <select id="earlier-observation" value={earlierId} onChange={(e) => setEarlierId(e.target.value)}>{observations.map((item) => <option key={item.id} value={item.id}>{new Date(item.server_received_at || item.created_at).toLocaleString()} · {item.notes || "No notes"}</option>)}</select>
              <label htmlFor="later-observation">Later observation</label>
              <select id="later-observation" value={laterId} onChange={(e) => setLaterId(e.target.value)}>{observations.map((item) => <option key={item.id} value={item.id}>{new Date(item.server_received_at || item.created_at).toLocaleString()} · {item.notes || "No notes"}</option>)}</select>
              <div className="grid" style={{ gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 12 }}>
                {[{ label: "Earlier evidence", id: earlierId }, { label: "Later evidence", id: laterId }].map((side) => <div key={side.label}><strong>{side.label}</strong>{evidence.filter((file) => file.observation_id === side.id).map((file) => <div key={file.id} style={{ marginTop: 8 }}>{file.signedUrl && file.mime_type.startsWith("image/") ? <a href={file.signedUrl} target="_blank" rel="noreferrer"><img src={file.signedUrl} alt={file.original_filename} style={{ width: "100%", borderRadius: 8 }} /></a> : null}{file.signedUrl && file.mime_type.startsWith("video/") ? <video src={file.signedUrl} controls style={{ width: "100%", borderRadius: 8 }} /> : null}<small>{file.original_filename}</small></div>)}{evidence.filter((file) => file.observation_id === side.id).length === 0 ? <p><small>No media in this observation.</small></p> : null}</div>)}
              </div>
              <div style={{ marginTop: 18, padding: 14, border: "1px solid #b38b35", borderRadius: 12, background: "rgba(15,23,42,.55)" }}>
                <h3>AI visual review</h3>
                <p>AI compares the earlier and later photos and reports visible differences. It cannot verify hidden damage, causes, ownership, or what happened between captures.</p>
                <button type="button" onClick={analyzeComparison} disabled={aiBusy || busy || !earlierId || !laterId || earlierId === laterId || !evidence.some((file) => file.observation_id === earlierId && file.mime_type.startsWith("image/")) || !evidence.some((file) => file.observation_id === laterId && file.mime_type.startsWith("image/"))}>
                  {aiBusy ? "Reviewing photos..." : "Analyze changes with AI"}
                </button>
                <p role="status" aria-live="polite" style={{ marginTop: 10, color: aiBusy ? "#d6b45d" : "#cbd5e1" }}>{aiBusy ? "Sending the photos for AI review. This may take a few seconds..." : status || "Select two observations with photos, then tap the button to start the AI review."}</p>
                {aiAnalysis ? <div style={{ marginTop: 14 }}>
                  <strong>AI summary</strong>
                  <p>{aiAnalysis.overall_summary}</p>
                  {aiAnalysis.findings.length === 0 ? <p>No reliable visible differences were identified.</p> : aiAnalysis.findings.map((finding, index) => <article key={index} style={{ borderTop: "1px solid #334155", paddingTop: 10, marginTop: 10 }}>
                    <strong>{finding.category.replaceAll("_", " ")} · {finding.direction.replaceAll("_", " ")}</strong>
                    <p>{finding.description}</p>
                    <small>Confidence: {Math.round(Math.max(0, Math.min(1, Number(finding.confidence) || 0)) * 100)}%</small>
                    <p><small>Earlier: {finding.earlier_evidence}</small></p>
                    <p><small>Later: {finding.later_evidence}</small></p>
                  </article>)}
                  {aiAnalysis.limitations?.length ? <div><strong>Limitations</strong><ul>{aiAnalysis.limitations.map((item, index) => <li key={index}>{item}</li>)}</ul></div> : null}
                  <p><small>Model: {aiModel}. AI findings are suggestions, not proof. Review them before relying on them.</small></p>
                  <button onClick={saveAIReport} disabled={busy}>Save AI report to passport</button>
                </div> : null}
              </div>
              <label htmlFor="change-summary">What changed?</label>
              <textarea id="change-summary" value={changeSummary} onChange={(e) => setChangeSummary(e.target.value)} placeholder="Describe only what you can observe, such as a new scratch, missing part, repair, or condition change..." />
              <button onClick={saveComparison} disabled={busy || !earlierId || !laterId || earlierId === laterId}>Save documented comparison</button>
            </>}
            {changeEvents.length > 0 ? <div style={{ marginTop: 18 }}><h3>Recorded changes</h3>{changeEvents.map((event) => <article key={event.id} style={{ borderTop: "1px solid #334155", paddingTop: 10, marginTop: 10 }}><strong>{new Date(event.created_at).toLocaleString()}</strong><p>{event.change_summary}</p><small>Status: {event.status === "user_confirmed" ? "User documented" : event.status}</small></article>)}</div> : null}
          </section>
          <section className="panel">
            <h2>Passport history</h2>
            {observations.length === 0 ? <p>No observations are visible for this passport yet.</p> : observations.map((item) => (
              <article key={item.id} style={{ borderTop: "1px solid #334155", paddingTop: 14, marginTop: 14 }}>
                <strong>{new Date(item.server_received_at || item.created_at).toLocaleString()}</strong>
                <p>{item.notes || "No details entered."}</p>
                <div className="grid">
                  {evidence.filter((file) => file.observation_id === item.id).map((file) => (
                    <div key={file.id}>
                      {file.signedUrl && file.mime_type.startsWith("image/") ? <a href={file.signedUrl} target="_blank" rel="noreferrer"><img src={file.signedUrl} alt={file.original_filename} style={{ width: "100%", maxWidth: 220, borderRadius: 10 }} /></a> : null}
                      {file.signedUrl && file.mime_type.startsWith("video/") ? <video src={file.signedUrl} controls style={{ width: "100%", maxWidth: 300, borderRadius: 10 }} /> : null}
                      <small>{file.original_filename}</small>
                    </div>
                  ))}
                </div>
                {evidence.filter((file) => file.observation_id === item.id).length === 0 ? <small>No media attached to this observation.</small> : null}
              </article>
            ))}
          </section>
        </>
      )}
      {status && <div className="status" role="status">{status}</div>}
      <footer>Prototype notice: records document submitted observations. They do not independently prove capture time, location, ownership, or cause of damage.</footer>
    </main>
  );
}
