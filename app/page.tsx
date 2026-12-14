"use client";

import { ChangeEvent, useEffect, useState } from "react";
import { supabase } from "../lib/supabase";

type Asset = { id: string; name: string; asset_type: string; created_at: string };
type RealityLink = { id: string; owner_id: string; from_asset_id: string; to_asset_id: string; relationship_type: string; notes: string | null; created_at: string };
type Observation = { id: string; notes: string | null; server_received_at: string; created_at: string };
type Evidence = { id: string; observation_id: string; storage_path: string; original_filename: string; mime_type: string; sha256_hex: string | null; byte_size: number | null; signedUrl?: string };
type ChangeEventRecord = { id: string; earlier_observation_id: string | null; later_observation_id: string | null; change_summary: string; status: string; created_at: string };
type ProfessionalAttestation = { id: string; verifier_name: string; organization_name: string; credential_type: string; credential_id: string | null; jurisdiction: string | null; inspection_date: string; scope: string; findings: string | null; supporting_document_path: string | null; signedDocumentUrl?: string; status: string; submitted_at: string };
type LocalComparison = { changedPercent: number; meanDifference: number; summary: string };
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
  const [realityLinks, setRealityLinks] = useState<RealityLink[]>([]);
  const [linkTarget, setLinkTarget] = useState("");
  const [linkType, setLinkType] = useState("related_to");
  const [linkNotes, setLinkNotes] = useState("");
  const [relationshipSuggestions, setRelationshipSuggestions] = useState<{ from_asset_id: string; to_asset_id: string; relationship_type: string; reason: string; confidence: number }[]>([]);
  const [suggestionsBusy, setSuggestionsBusy] = useState(false);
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
  const [timelineSearch, setTimelineSearch] = useState("");
  const [timelineType, setTimelineType] = useState("all");
  const [timelineFrom, setTimelineFrom] = useState("");
  const [timelineTo, setTimelineTo] = useState("");
  const [earlierId, setEarlierId] = useState("");
  const [laterId, setLaterId] = useState("");
  const [changeSummary, setChangeSummary] = useState("");
  const [changeEvents, setChangeEvents] = useState<ChangeEventRecord[]>([]);
  const [localComparison, setLocalComparison] = useState<LocalComparison | null>(null);
  const [comparisonBusy, setComparisonBusy] = useState(false);
  const [aiAnalysis, setAiAnalysis] = useState<AIAnalysis | null>(null);
  const [aiModel, setAiModel] = useState("");
  const [integrityChecks, setIntegrityChecks] = useState<Record<string, "checking" | "match" | "mismatch" | "error">>({});
  const [attestations, setAttestations] = useState<ProfessionalAttestation[]>([]);
  const [verifierName, setVerifierName] = useState("");
  const [organizationName, setOrganizationName] = useState("");
  const [credentialType, setCredentialType] = useState("Professional license");
  const [credentialId, setCredentialId] = useState("");
  const [jurisdiction, setJurisdiction] = useState("");
  const [inspectionDate, setInspectionDate] = useState("");
  const [inspectionScope, setInspectionScope] = useState("");
  const [inspectionFindings, setInspectionFindings] = useState("");
  const [attestationDocument, setAttestationDocument] = useState<File | null>(null);
  const [assistantInput, setAssistantInput] = useState("");
  const [assistantReply, setAssistantReply] = useState("");
  const [assistantBusy, setAssistantBusy] = useState(false);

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
    if (!supabase || !userId || !selectedAsset) { setRealityLinks([]); return; }
    let cancelled = false;
    supabase.from("reality_links")
      .select("id,owner_id,from_asset_id,to_asset_id,relationship_type,notes,created_at")
      .eq("owner_id", userId)
      .or(`from_asset_id.eq.${selectedAsset},to_asset_id.eq.${selectedAsset}`)
      .order("created_at", { ascending: false })
      .then(({ data, error }) => {
        if (cancelled) return;
        if (error) {
          setRealityLinks([]);
          if (error.code !== "42P01" && !error.message.toLowerCase().includes("reality_links")) setStatus(error.message);
        } else setRealityLinks((data ?? []) as RealityLink[]);
      });
    return () => { cancelled = true; };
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
        .select("id,observation_id,storage_path,original_filename,mime_type,sha256_hex,byte_size")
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

  useEffect(() => {
    if (!supabase || !userId || !selectedAsset) { setAttestations([]); return; }
    let cancelled = false;
    supabase.from("professional_attestations")
      .select("id,verifier_name,organization_name,credential_type,credential_id,jurisdiction,inspection_date,scope,findings,supporting_document_path,status,submitted_at")
      .eq("asset_id", selectedAsset)
      .order("submitted_at", { ascending: false })
      .then(async ({ data, error }) => {
        if (cancelled) return;
        if (error) {
          setAttestations([]);
          if (error.code !== "42P01" && !error.message.toLowerCase().includes("professional_attestations")) setStatus(error.message);
        } else {
          const rows = await Promise.all((data ?? []).map(async (record) => {
            if (!record.supporting_document_path) return record as ProfessionalAttestation;
            const { data: signed } = await supabase!.storage.from("professional-attestations").createSignedUrl(record.supporting_document_path, 3600);
            return { ...record, signedDocumentUrl: signed?.signedUrl } as ProfessionalAttestation;
          }));
          if (!cancelled) setAttestations(rows);
        }
      });
    return () => { cancelled = true; };
  }, [userId, selectedAsset]);

  async function askCommandAssistant(question?: string) {
    const prompt = (question ?? assistantInput).trim();
    if (!prompt || assistantBusy) return;
    if (!userId || !supabase) { setAssistantReply("Sign in to use your private workspace assistant."); return; }
    setAssistantBusy(true); setAssistantReply("");
    try {
      const { data } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (!token) throw new Error("Your session expired. Sign in again.");
      const response = await fetch("/api/command-assistant", {
        method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ message: prompt, workspace: {
          passportCount: assets.length, selectedPassport: assets.find((asset) => asset.id === selectedAsset)?.name ?? null,
          selectedType: assets.find((asset) => asset.id === selectedAsset)?.asset_type ?? null,
          observationCount: observations.length, recordedChangeCount: changeEvents.length, relationshipCount: realityLinks.length,
          recentObservations: observations.slice(0, 5).map((item) => ({ notes: item.notes, date: item.server_received_at || item.created_at })),
          recentChanges: changeEvents.slice(0, 3).map((item) => ({ summary: item.change_summary, date: item.created_at })),
          evidenceFiles: evidence.slice(0, 12).map((file) => ({ name: file.original_filename, type: file.mime_type, hasSha256: Boolean(file.sha256_hex), bytes: file.byte_size })),
          professionalReviews: attestations.slice(0, 5).map((item) => ({ reviewer: item.verifier_name, organization: item.organization_name, status: item.status, date: item.inspection_date, scope: item.scope }))
        } })
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Assistant request failed.");
      setAssistantReply(result.reply || "I couldn't generate a response. Please try again."); setAssistantInput("");
    } catch (error) { setAssistantReply(error instanceof Error ? error.message : "Assistant is temporarily unavailable."); }
    finally { setAssistantBusy(false); }
  }

  function useAssistantAsObservationDraft() {
    if (!assistantReply || !selectedAsset) return;
    setNotes((current) => current.trim()
      ? `${current.trim()}\n\nAI-assisted draft (review before saving):\n${assistantReply.slice(0, 3500)}`
      : assistantReply.slice(0, 3500));
    setStatus("Draft copied into the observation editor. Review and edit it before saving.");
  }

  async function submitProfessionalAttestation() {
    if (!supabase || !userId || !selectedAsset) return;
    if (verifierName.trim().length < 2 || organizationName.trim().length < 2 || inspectionScope.trim().length < 5 || !inspectionDate) {
      setStatus("Enter the professional's name, organization, inspection date, and scope.");
      return;
    }
    if (attestationDocument && (attestationDocument.size > 15 * 1024 * 1024 || !["application/pdf","image/jpeg","image/png","image/webp"].includes(attestationDocument.type))) {
      setStatus("Supporting document must be a PDF, JPG, PNG, or WEBP file no larger than 15 MB.");
      return;
    }
    setBusy(true);
    const { data, error } = await supabase.from("professional_attestations").insert({
      owner_id: userId, asset_id: selectedAsset,
      verifier_name: verifierName.trim(), organization_name: organizationName.trim(),
      credential_type: credentialType, credential_id: credentialId.trim() || null,
      jurisdiction: jurisdiction.trim() || null, inspection_date: inspectionDate,
      scope: inspectionScope.trim(), findings: inspectionFindings.trim() || null,
      status: "submitted"
    }).select("id,verifier_name,organization_name,credential_type,credential_id,jurisdiction,inspection_date,scope,findings,supporting_document_path,status,submitted_at").single();
    if (error) {
      setStatus(error.message.includes("professional_attestations") ? "Run the new Professional Attestations database migration before submitting." : error.message);
    } else {
      let savedRecord = data as ProfessionalAttestation;
      if (attestationDocument) {
        const safeName = attestationDocument.name.replace(/[^a-zA-Z0-9._-]/g, "_").slice(-120);
        const storagePath = `${userId}/${data.id}/${safeName}`;
        const { error: uploadError } = await supabase.storage.from("professional-attestations").upload(storagePath, attestationDocument, { upsert: false, contentType: attestationDocument.type });
        if (uploadError) {
          setStatus(`Professional record saved as pending, but its document upload failed: ${uploadError.message}`);
        } else {
          const { error: pathError } = await supabase.from("professional_attestations").update({ supporting_document_path: storagePath }).eq("id", data.id).eq("owner_id", userId).eq("status", "submitted");
          if (pathError) setStatus(`Record saved and document uploaded, but the document link could not be attached: ${pathError.message}`);
          else savedRecord = { ...savedRecord, supporting_document_path: storagePath, signedDocumentUrl: URL.createObjectURL(attestationDocument) };
        }
      } else setStatus("Professional record submitted and labeled pending review. It is not yet independently verified.");
      setAttestations((current) => [savedRecord, ...current]);
      setVerifierName(""); setOrganizationName(""); setCredentialId(""); setJurisdiction("");
      setInspectionDate(""); setInspectionScope(""); setInspectionFindings(""); setAttestationDocument(null);
    }
    setBusy(false);
  }

  async function createRealityLink() {
    if (!supabase || !userId || !selectedAsset) return;
    if (!linkTarget || linkTarget === selectedAsset) return setStatus("Choose a different passport to connect.");
    setBusy(true);
    const { data, error } = await supabase.from("reality_links").insert({
      owner_id: userId, from_asset_id: selectedAsset, to_asset_id: linkTarget,
      relationship_type: linkType, notes: linkNotes.trim() || null
    }).select("id,owner_id,from_asset_id,to_asset_id,relationship_type,notes,created_at").single();
    if (error) setStatus(error.message.includes("duplicate") ? "That relationship already exists." : error.message);
    else {
      setRealityLinks((current) => [data as RealityLink, ...current]);
      setLinkNotes("");
      setStatus("Passports connected in your private Reality Graph.");
    }
    setBusy(false);
  }

  async function deleteRealityLink(id: string) {
    if (!supabase) return;
    setBusy(true);
    const { error } = await supabase.from("reality_links").delete().eq("id", id).eq("owner_id", userId);
    if (error) setStatus(error.message);
    else {
      setRealityLinks((current) => current.filter((link) => link.id !== id));
      setStatus("Relationship removed from your Reality Graph.");
    }
    setBusy(false);
  }

  async function discoverRelationships() {
    if (!supabase || !selectedAsset) return;
    setSuggestionsBusy(true);
    setRelationshipSuggestions([]);
    setStatus("AI is reviewing your passport names, types, and observation notes for possible connections...");
    try {
      const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
      const token = sessionData.session?.access_token;
      if (sessionError || !token) throw new Error("Your sign-in session expired. Sign in again.");
      const response = await fetch("/api/relationship-suggestions", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ selectedAssetId: selectedAsset })
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || "AI relationship discovery failed.");
      setRelationshipSuggestions(payload.suggestions || []);
      setStatus(payload.suggestions?.length ? "AI found possible relationships. Review each reason before adding anything." : "AI did not find a strong enough basis for a new relationship. You can still add links manually.");
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "AI relationship discovery failed. Try again.");
    } finally {
      setSuggestionsBusy(false);
    }
  }

  function reviewRelationshipSuggestion(suggestion: { from_asset_id: string; to_asset_id: string; relationship_type: string }) {
    const otherId = suggestion.from_asset_id === selectedAsset ? suggestion.to_asset_id : suggestion.from_asset_id;
    setLinkTarget(otherId);
    setLinkType(suggestion.relationship_type);
    setLinkNotes("AI-suggested relationship — please verify: ");
    document.getElementById("graph-target")?.scrollIntoView({ behavior: "smooth", block: "center" });
    setStatus("Suggestion loaded into the relationship form. Verify the details, add context if needed, then tap Add relationship.");
  }

  const graphNeighbors = realityLinks.map((link) => {
    const outgoing = link.from_asset_id === selectedAsset;
    const otherId = outgoing ? link.to_asset_id : link.from_asset_id;
    return { id: otherId, name: assets.find((asset) => asset.id === otherId)?.name || "Passport", relationship: link.relationship_type, linkId: link.id };
  }).filter((node, index, all) => all.findIndex((item) => item.id === node.id) === index).slice(0, 6);
  const graphPositions = [
    { x: 115, y: 72 }, { x: 360, y: 42 }, { x: 605, y: 72 },
    { x: 115, y: 218 }, { x: 360, y: 248 }, { x: 605, y: 218 }
  ];

  async function verifyEvidenceIntegrity(file: Evidence) {
    if (!file.signedUrl || !file.sha256_hex) {
      setIntegrityChecks((current) => ({ ...current, [file.id]: "error" }));
      setStatus("This evidence record has no saved SHA-256 fingerprint to compare.");
      return;
    }
    setIntegrityChecks((current) => ({ ...current, [file.id]: "checking" }));
    try {
      const response = await fetch(file.signedUrl);
      if (!response.ok) throw new Error("The saved evidence file could not be downloaded for verification.");
      const bytes = await response.arrayBuffer();
      const digest = await crypto.subtle.digest("SHA-256", bytes);
      const actualHash = Array.from(new Uint8Array(digest)).map((byte) => byte.toString(16).padStart(2, "0")).join("");
      const matches = actualHash.toLowerCase() === file.sha256_hex.toLowerCase();
      setIntegrityChecks((current) => ({ ...current, [file.id]: matches ? "match" : "mismatch" }));
      setStatus(matches ? "Integrity check passed: the downloaded file matches its saved upload fingerprint." : "Integrity warning: the downloaded file does not match its saved upload fingerprint.");
    } catch (error) {
      setIntegrityChecks((current) => ({ ...current, [file.id]: "error" }));
      setStatus(error instanceof Error ? error.message : "Evidence integrity check failed.");
    }
  }

  function integrityLabel(file: Evidence) {
    const result = integrityChecks[file.id];
    if (result === "checking") return "Checking file...";
    if (result === "match") return "Fingerprint matches";
    if (result === "mismatch") return "Fingerprint mismatch";
    if (result === "error") return "Could not verify";
    return file.sha256_hex ? "Not checked yet" : "No saved fingerprint";
  }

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

  async function loadImagePixels(url: string) {
    const response = await fetch(url);
    if (!response.ok) throw new Error("Could not load one of the saved photos. Refresh the passport and try again.");
    const blob = await response.blob();
    const objectUrl = URL.createObjectURL(blob);
    try {
      const image = new Image();
      image.src = objectUrl;
      await new Promise<void>((resolve, reject) => {
        image.onload = () => resolve();
        image.onerror = () => reject(new Error("A photo could not be opened for comparison."));
      });
      const canvas = document.createElement("canvas");
      const size = 128;
      canvas.width = size;
      canvas.height = size;
      const context = canvas.getContext("2d", { willReadFrequently: true });
      if (!context) throw new Error("This browser does not support photo comparison.");
      const scale = Math.max(size / image.naturalWidth, size / image.naturalHeight);
      const width = image.naturalWidth * scale;
      const height = image.naturalHeight * scale;
      context.drawImage(image, (size - width) / 2, (size - height) / 2, width, height);
      return context.getImageData(0, 0, size, size).data;
    } finally {
      URL.revokeObjectURL(objectUrl);
    }
  }

  async function runFreeComparison() {
    if (!earlierId || !laterId || earlierId === laterId) {
      setStatus("Choose two different observations to compare.");
      return;
    }
    const earlier = evidence.find((file) => file.observation_id === earlierId && file.mime_type.startsWith("image/") && file.signedUrl);
    const later = evidence.find((file) => file.observation_id === laterId && file.mime_type.startsWith("image/") && file.signedUrl);
    if (!earlier?.signedUrl || !later?.signedUrl) {
      setStatus("Add at least one photo to each selected observation.");
      return;
    }
    setComparisonBusy(true);
    setLocalComparison(null);
    setStatus("Comparing photo pixels in your browser. No paid AI service is used...");
    try {
      const [a, b] = await Promise.all([loadImagePixels(earlier.signedUrl), loadImagePixels(later.signedUrl)]);
      let changed = 0;
      let totalDifference = 0;
      const pixels = a.length / 4;
      for (let i = 0; i < a.length; i += 4) {
        const difference = (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2])) / 3;
        totalDifference += difference;
        if (difference > 35) changed++;
      }
      const changedPercent = (changed / pixels) * 100;
      const meanDifference = totalDifference / pixels;
      const summary = `${changedPercent.toFixed(1)}% of sampled image pixels differ; average color difference ${meanDifference.toFixed(1)} out of 255.`;
      setLocalComparison({ changedPercent, meanDifference, summary });
      setStatus("Free photo difference check complete. This is a pixel comparison, not an AI interpretation.");
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Photo comparison failed. Try again.");
    } finally {
      setComparisonBusy(false);
    }
  }


  async function runAIComparison() {
    if (!supabase || !earlierId || !laterId || earlierId === laterId) {
      setStatus("Choose two different observations to compare.");
      return;
    }
    setComparisonBusy(true);
    setAiAnalysis(null);
    setLocalComparison(null);
    setStatus("AI is examining both saved photos. This can take a little while...");
    try {
      const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
      const accessToken = sessionData.session?.access_token;
      if (sessionError || !accessToken) throw new Error("Your sign-in session expired. Sign in again.");
      const response = await fetch("/api/compare", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` },
        body: JSON.stringify({ assetId: selectedAsset, earlierObservationId: earlierId, laterObservationId: laterId })
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || "AI comparison failed.");
      setAiAnalysis(payload.analysis as AIAnalysis);
      setAiModel(payload.model || "Gemini vision model");
      setStatus("AI visual review complete. Check each finding against the original photos.");
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "AI visual review failed. Try again.");
    } finally {
      setComparisonBusy(false);
    }
  }

  async function saveAIAnalysis() {
    if (!supabase || !userId || !selectedAsset || !aiAnalysis) return;
    setBusy(true);
    setStatus("Saving AI visual report to this Reality Passport...");
    const summary = [
      "AI visual comparison report",
      `Model: ${aiModel}`,
      aiAnalysis.overall_summary,
      ...aiAnalysis.findings.map((finding, index) => `${index + 1}. [${finding.category}; ${finding.direction}; confidence ${Math.round(finding.confidence * 100)}%] ${finding.description} Earlier: ${finding.earlier_evidence} Later: ${finding.later_evidence}`),
      "Limitations: " + aiAnalysis.limitations.join(" ")
    ].join("\n");
    const { data, error } = await supabase.from("change_events").insert({
      asset_id: selectedAsset,
      owner_id: userId,
      earlier_observation_id: earlierId,
      later_observation_id: laterId,
      change_summary: summary,
      confidence: aiAnalysis.findings.length ? Math.min(...aiAnalysis.findings.map((finding) => finding.confidence)) : null,
      analysis_model: aiModel,
      status: "ai_visual_analysis"
    }).select("id,earlier_observation_id,later_observation_id,change_summary,status,created_at").single();
    if (error) setStatus(error.message);
    else {
      setChangeEvents((current) => [data as ChangeEventRecord, ...current]);
      setStatus("AI report saved to this Reality Passport.");
    }
    setBusy(false);
  }

  async function saveFreeComparison() {
    if (!supabase || !userId || !selectedAsset || !localComparison) return;
    setBusy(true);
    setStatus("Saving free photo comparison...");
    const summary = [
      "Free browser-based pixel comparison (not AI):",
      localComparison.summary,
      "This result can be affected by camera angle, lighting, distance, cropping, and image alignment. It does not identify what changed or prove damage, cause, time, location, or ownership."
    ].join("\\n");
    const { data, error } = await supabase.from("change_events").insert({
      asset_id: selectedAsset,
      owner_id: userId,
      earlier_observation_id: earlierId,
      later_observation_id: laterId,
      change_summary: summary,
      status: "local_pixel_check"
    }).select("id,earlier_observation_id,later_observation_id,change_summary,status,created_at").single();
    if (error) setStatus(error.message);
    else {
      setChangeEvents((current) => [data as ChangeEventRecord, ...current]);
      setStatus("Free comparison saved to this Reality Passport.");
    }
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
    const supportedImages = ["image/jpeg", "image/png", "image/webp", "image/heic", "image/heif"];
    const supportedVideos = ["video/mp4", "video/webm", "video/quicktime"];
    if (media.some((file) => file.type.startsWith("image/") && !supportedImages.includes(file.type))) {
      return setStatus("Photos must be JPG, PNG, WEBP, HEIC, or HEIF.");
    }
    if (media.some((file) => file.type.startsWith("video/") && !supportedVideos.includes(file.type))) {
      return setStatus("Videos must be MP4, WEBM, or MOV.");
    }
    if (media.some((file) => !file.type.startsWith("image/") && !file.type.startsWith("video/"))) {
      return setStatus("Choose supported photo or video files only.");
    }
    if (media.some((file) => file.type.startsWith("image/") && file.size > 12 * 1024 * 1024)) {
      return setStatus("Each photo must be no larger than 12 MB so it can be safely processed by AI.");
    }
    if (media.some((file) => file.type.startsWith("video/") && file.size > 100 * 1024 * 1024)) {
      return setStatus("Each video must be no larger than 100 MB.");
    }
    if (media.reduce((total, file) => total + file.size, 0) > 120 * 1024 * 1024) {
      return setStatus("The combined upload must be no larger than 120 MB.");
    }
    setBusy(true); setStatus("Creating observation...");
    // Capture the immediately previous observation before inserting the new one.
    const { data: previousRows } = await supabase.from("observations")
      .select("id").eq("asset_id", selectedAsset)
      .order("server_received_at", { ascending: false }).limit(1);
    const previousObservationId = previousRows?.[0]?.id as string | undefined;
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

    // Enqueue durable AI work after evidence metadata is saved.
    const newObservationHasPhoto = media.some((file) => file.type.startsWith("image/"));
    if (previousObservationId && newObservationHasPhoto) {
      const { data: previousPhotos, error: previousPhotoError } = await supabase.from("evidence_files")
        .select("id").eq("observation_id", previousObservationId).like("mime_type", "image/%").limit(1);
      if (previousPhotoError) {
        setStatus(`Observation saved, but the previous photo could not be checked: ${previousPhotoError.message}`);
      } else if (previousPhotos?.length) {
        const { data: queuedJob, error: queueError } = await supabase.from("ai_analysis_jobs").upsert({
          owner_id: userId,
          asset_id: selectedAsset,
          earlier_observation_id: previousObservationId,
          later_observation_id: observation.id,
          job_type: "visual_comparison",
          status: "queued",
          idempotency_key: `${observation.id}:visual_comparison`
        }, { onConflict: "later_observation_id,job_type", ignoreDuplicates: true }).select("id").maybeSingle();
        if (queueError) {
          setStatus(`Observation saved, but its AI review could not be queued: ${queueError.message}`);
        } else {
          let jobId = queuedJob?.id ?? null;
          if (!jobId) {
            const { data: existingJob, error: lookupError } = await supabase.from("ai_analysis_jobs")
              .select("id").eq("idempotency_key", `${observation.id}:visual_comparison`).maybeSingle();
            if (lookupError) {
              setStatus(`Observation saved, but its queued AI review could not be located: ${lookupError.message}`);
            } else {
              jobId = existingJob?.id ?? null;
            }
          }
          if (jobId) {
            setStatus("Observation saved. Starting its queued AI review...");
            try {
              const { data: sessionData } = await supabase.auth.getSession();
              const accessToken = sessionData.session?.access_token;
              if (accessToken) {
                const workerResponse = await fetch("/api/ai-worker", {
                  method: "POST",
                  headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
                  body: JSON.stringify({ jobId })
                });
                const workerResult = await workerResponse.json();
                if (workerResponse.ok && workerResult.status === "completed") {
                  setStatus("Observation saved. Automatic AI review is complete and the report is in Recorded Changes.");
                  setHistoryRefresh((value) => value + 1);
                } else if (workerResponse.ok && workerResult.status === "failed") {
                  setStatus(workerResult.retryScheduled
                    ? "Observation saved. AI review hit a temporary problem and is scheduled to retry."
                    : "Observation saved. AI review could not complete after its retry limit. Check the job error before trying again.");
                } else if (!workerResponse.ok) {
                  setStatus("Observation saved. AI review could not start; the queued job can be retried.");
                } else {
                  setStatus("Observation saved. AI review is waiting for a worker run.");
                }
              } else {
                setStatus("Observation saved. AI review remains queued for the next worker run.");
              }
            } catch {
              setStatus("Observation saved. AI review remains queued and will be retried automatically.");
            }
          } else {
            setStatus("Observation saved, but its AI review could not be located.");
          }
        }
      }
    }
    setBusy(false);
  }

  const selectedPassport = assets.find((asset) => asset.id === selectedAsset);
  const observationsWithNotes = observations.filter((item) => Boolean(item.notes?.trim())).length;
  const filesWithHashes = evidence.filter((file) => Boolean(file.sha256_hex)).length;
  const observationsWithMedia = new Set(evidence.map((file) => file.observation_id)).size;
  const observationIds = new Set(observations.map((item) => item.id));
  const fingerprintGroups = new Map<string, Evidence[]>();
  evidence.forEach((file) => {
    if (!file.sha256_hex) return;
    const key = file.sha256_hex.trim().toLowerCase();
    fingerprintGroups.set(key, [...(fingerprintGroups.get(key) ?? []), file]);
  });
  const duplicateFingerprintGroups = [...fingerprintGroups.values()].filter((group) => group.length > 1);
  const invalidObservationDates = observations.filter((item) => !Number.isFinite(Date.parse(item.server_received_at || item.created_at)));
  const orphanedChangeRecords = changeEvents.filter((item) =>
    (item.earlier_observation_id && !observationIds.has(item.earlier_observation_id)) ||
    (item.later_observation_id && !observationIds.has(item.later_observation_id))
  );
  const futureInspectionRecords = attestations.filter((item) => {
    const date = Date.parse(item.inspection_date + "T00:00:00");
    return Number.isFinite(date) && date > Date.now() + 24 * 60 * 60 * 1000;
  });
  const consistencyIssues = [
    ...duplicateFingerprintGroups.map((group) => ({
      severity: "warning",
      title: "Repeated file fingerprint",
      detail: `${group.length} files share the same SHA-256 digest: ${group.map((file) => file.original_filename).join(", ")}. This may be intentional; review the files before drawing conclusions.`
    })),
    ...invalidObservationDates.map((item) => ({
      severity: "review",
      title: "Observation date could not be parsed",
      detail: `Observation ${item.id.slice(0, 8)} has a date value the app cannot interpret.`
    })),
    ...orphanedChangeRecords.map((item) => ({
      severity: "review",
      title: "Change record has an unmatched observation reference",
      detail: `Change record ${item.id.slice(0, 8)} references an observation that is not present in the currently loaded passport history.`
    })),
    ...futureInspectionRecords.map((item) => ({
      severity: "review",
      title: "Professional inspection date is in the future",
      detail: `${item.verifier_name} · ${item.inspection_date}. Confirm the date; this flag does not establish that the submission is invalid.`
    }))
  ];
  const timelineEntries = [
    ...observations.map((item) => ({ id: `observation-${item.id}`, kind: "observation" as const, date: item.server_received_at || item.created_at, title: "Observation recorded", detail: item.notes || "No notes were entered.", observationId: item.id })),
    ...evidence.map((item) => ({ id: `file-${item.id}`, kind: "file" as const, date: observations.find((obs) => obs.id === item.observation_id)?.server_received_at || observations.find((obs) => obs.id === item.observation_id)?.created_at || "", title: "Evidence uploaded", detail: item.original_filename, observationId: item.observation_id, fileId: item.id })),
    ...changeEvents.map((item) => ({ id: `change-${item.id}`, kind: "change" as const, date: item.created_at, title: "Change documented", detail: item.change_summary, observationId: item.later_observation_id || item.earlier_observation_id || "" })),
    ...attestations.map((item) => ({ id: `review-${item.id}`, kind: "review" as const, date: item.submitted_at, title: "Professional review submitted", detail: `${item.verifier_name} · ${item.organization_name} · ${item.status.replaceAll("_", " ")}`, observationId: "" }))
  ].filter((item) => {
    const stamp = Date.parse(item.date);
    if (!Number.isFinite(stamp)) return false;
    const day = new Date(stamp).toISOString().slice(0, 10);
    if (timelineFrom && day < timelineFrom) return false;
    if (timelineTo && day > timelineTo) return false;
    if (timelineType !== "all" && item.kind !== timelineType) return false;
    const query = timelineSearch.trim().toLowerCase();
    return !query || item.title.toLowerCase().includes(query) || item.detail.toLowerCase().includes(query);
  }).sort((a, b) => Date.parse(b.date) - Date.parse(a.date));
  const evidenceChecklist = [
    { label: "At least one observation recorded", done: observations.length > 0, detail: `${observations.length} observation(s)` },
    { label: "Observations include written notes", done: observations.length > 0 && observationsWithNotes === observations.length, detail: `${observationsWithNotes} of ${observations.length} with notes` },
    { label: "At least one media file attached", done: evidence.length > 0, detail: `${evidence.length} file(s)` },
    { label: "Uploaded files have SHA-256 fingerprints", done: evidence.length > 0 && filesWithHashes === evidence.length, detail: `${filesWithHashes} of ${evidence.length} fingerprinted` },
    { label: "At least one change entry documented", done: changeEvents.length > 0, detail: `${changeEvents.length} change record(s)` },
    { label: "Professional review submitted", done: attestations.length > 0, detail: `${attestations.length} review record(s)` }
  ];
  function downloadPassportSummary() {
    if (!selectedPassport) return;
    const lines = [
      "REALITY OS — PASSPORT EVIDENCE SUMMARY",
      `Passport: ${selectedPassport.name}`,
      `Type: ${selectedPassport.asset_type}`,
      `Generated: ${new Date().toLocaleString()}`,
      "",
      "RECORD COUNTS",
      `Observations: ${observations.length}`,
      `Observations with notes: ${observationsWithNotes}`,
      `Evidence files: ${evidence.length}`,
      `Files with stored SHA-256 fingerprints: ${filesWithHashes}`,
      `Observations with media: ${observationsWithMedia}`,
      `Recorded changes: ${changeEvents.length}`,
      `Professional review records: ${attestations.length}`,
      "",
      "EVIDENCE CHECKLIST",
      ...evidenceChecklist.map((item) => `${item.done ? "[PRESENT]" : "[MISSING / INCOMPLETE]"} ${item.label} — ${item.detail}`),
      "",
      "LIMITATIONS",
      "This summary reports the records currently loaded in REALITY OS. A stored SHA-256 fingerprint is not proof that a file was recently re-verified. Submitted observations and professional review records are not independently authenticated by this summary.",
    ];
    const blob = new Blob([lines.join("\n")], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `reality-os-${selectedPassport.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "passport"}-summary.txt`;
    link.click();
    URL.revokeObjectURL(url);
  }

  function exportTimelineCsv() {
    const escapeCsv = (value: unknown) => `"${String(value ?? "").replace(/"/g, '""')}"`;
    const rows = [
      ["Date", "Record type", "Title", "Details", "Observation ID", "Filename", "SHA-256"],
      ...timelineEntries.map((entry) => {
        const file = entry.kind === "file" ? evidence.find((item) => item.id === entry.fileId) : undefined;
        return [entry.date, entry.kind, entry.title, entry.detail, entry.observationId, file?.original_filename ?? "", file?.sha256_hex ?? ""];
      })
    ];
    const csv = rows.map((row) => row.map(escapeCsv).join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "reality-os-evidence-timeline.csv";
    link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <main className="reality-shell">
      <header className="app-header">
        <div className="brand">REALITY OS</div>
        <div className="header-right"><span className="system-indicator"><i /> PRIVATE SYSTEM</span><small>THE PHYSICAL WORLD, REMEMBERED</small></div>
      </header>
      <section className="welcome-block">
        <div className="kicker">REALITY INTELLIGENCE PLATFORM · 0.1</div>
        <h1>Every asset has a story.<br /><span>Never lose the details.</span></h1>
        <p>A secure, evidence-backed memory for the physical world. Track condition, preserve history, and understand what changes over time.</p>
        <nav className="reality-nav" aria-label="REALITY OS tools"><a className="nav-featured" href="/bitcoin"><span className="nav-icon">◈</span> Market Intelligence <b>LIVE</b></a><a href="/service-history">Vehicle History</a><a href="/shop">Repair Shop</a><a href="/construction">Construction</a><a href="/review">Review Desk</a></nav>
      </section>
      {userId ? (
        <section className="overview-strip" aria-label="Workspace overview">
          <div className="overview-heading"><div><span className="eyebrow">WORKSPACE OVERVIEW</span><h2>Your reality, organized.</h2></div><span className="secure-label">PRIVATE BY DEFAULT</span></div>
          <div className="overview-metrics">
            <div className="metric-card"><span>REALITY PASSPORTS</span><strong>{assets.length}</strong><small>Tracked assets and places</small></div>
            <div className="metric-card"><span>OBSERVATIONS</span><strong>{observations.length}</strong><small>Saved evidence records</small></div>
            <div className="metric-card"><span>RECORDED CHANGES</span><strong>{changeEvents.length}</strong><small>Documented history events</small></div>
          </div>
        </section>
      ) : null}
      {userId && selectedAsset ? (
        <section className="consistency-audit panel" aria-label="Record consistency checks">
          <div className="section-heading"><span className="eyebrow">RECORD INTEGRITY REVIEW</span><h2>Consistency monitor</h2><p>Automated checks identify records worth reviewing. A flag is not proof of error, fraud, damage, or misconduct.</p></div>
          <div className="consistency-summary"><strong>{consistencyIssues.length}</strong><span>{consistencyIssues.length === 1 ? "item flagged for review" : "items flagged for review"}</span><span className="consistency-scope">Checks run on the currently loaded passport records</span></div>
          {consistencyIssues.length === 0 ? <p className="consistency-clear">No consistency flags found in the checks currently available.</p> : <div className="consistency-list">{consistencyIssues.map((issue, index) => <article className="consistency-item" key={`${issue.title}-${index}`}><span className={issue.severity === "warning" ? "consistency-marker warning" : "consistency-marker"}>!</span><div><strong>{issue.title}</strong><p>{issue.detail}</p></div><span className="consistency-review-label">REVIEW</span></article>)}</div>}
        </section>
      ) : null}
      {userId && selectedAsset ? (
        <section className="evidence-readiness panel" aria-label="Passport evidence checklist">
          <div className="section-heading"><span className="eyebrow">EVIDENCE INTELLIGENCE</span><h2>Passport completeness</h2><p>A transparent checklist of what is currently recorded for this passport. This is not a verification score.</p></div>
          <div className="readiness-stats">
            <div><strong>{observations.length}</strong><span>Observations</span></div>
            <div><strong>{evidence.length}</strong><span>Evidence files</span></div>
            <div><strong>{filesWithHashes}/{evidence.length}</strong><span>Fingerprinted files</span></div>
            <div><strong>{changeEvents.length}</strong><span>Change records</span></div>
          </div>
          <div className="readiness-checklist">
            {evidenceChecklist.map((item) => <div className="readiness-item" key={item.label}><span className={item.done ? "readiness-dot complete" : "readiness-dot"}>{item.done ? "✓" : "!"}</span><div><strong>{item.label}</strong><small>{item.detail}</small></div><span className={item.done ? "readiness-state complete" : "readiness-state"}>{item.done ? "PRESENT" : "NEEDS ATTENTION"}</span></div>)}
          </div>
          <button type="button" className="readiness-export" onClick={downloadPassportSummary}>EXPORT PASSPORT SUMMARY ↓</button>
        </section>
      ) : null}
      {userId ? (
        <section className="command-assistant" id="command-assistant">
          <div className="assistant-head"><div className="assistant-orb"><span>✦</span></div>
            <div><span className="eyebrow">REALITY OS INTELLIGENCE</span><h2>Command Assistant <span>AI</span></h2><p>Ask about your workspace, records, and how to use REALITY OS.</p></div>
            <span className="assistant-ready"><i /> READY</span>
          </div>
          <div className="assistant-suggestions">
            <button type="button" onClick={() => void askCommandAssistant("Give me a concise overview of my workspace and what I should do next.")} disabled={assistantBusy}>Workspace overview</button>
            <button type="button" onClick={() => void askCommandAssistant("How do I create a useful evidence-backed history for an asset?")} disabled={assistantBusy}>Build an evidence history</button>
            <button type="button" onClick={() => void askCommandAssistant("Explain how the Reality Graph works and how I should use it.")} disabled={assistantBusy}>Explain Reality Graph</button>
            <button type="button" onClick={() => void askCommandAssistant("Audit the selected passport for evidence completeness. Review its observations, uploaded files, file fingerprints, changes, relationships, and professional reviews. Identify what is present, what is missing, and give me a prioritized checklist. Do not assume missing data proves a problem.")} disabled={assistantBusy || !selectedAsset}>Audit this passport</button>
          </div>
          <form className="assistant-compose" onSubmit={(event) => { event.preventDefault(); void askCommandAssistant(); }}>
            <input aria-label="Ask REALITY OS" value={assistantInput} onChange={(event) => setAssistantInput(event.target.value)} placeholder="Ask REALITY OS anything..." maxLength={1200} disabled={assistantBusy}/>
            <button type="submit" disabled={assistantBusy || !assistantInput.trim()}>{assistantBusy ? "THINKING…" : "ASK AI ↗"}</button>
          </form>
          {assistantBusy ? <div className="assistant-response assistant-thinking"><i/> Reviewing your workspace context…</div> : null}
          {assistantReply ? <div className="assistant-response"><span className="eyebrow">ASSISTANT RESPONSE</span><p>{assistantReply}</p>{selectedAsset ? <div className="assistant-actions"><button type="button" onClick={useAssistantAsObservationDraft}>USE AS OBSERVATION DRAFT ↓</button><small>Copies this response into the observation editor. Nothing is saved until you review and press Save.</small></div> : null}</div> : <small className="assistant-disclaimer">Workspace context is limited to the selected passport and recent records. AI responses can be wrong; verify important details.</small>}
        </section>
      ) : null}
      {userId ? (
        <section className="command-center" aria-label="Command center">
          <div className="command-center-top">
            <div>
              <span className="eyebrow">REALITY OS / COMMAND CENTER</span>
              <h2>Command <span>Center</span></h2>
              <p>Your workspace at a glance. Jump into a task or review the latest records.</p>
            </div>
            <div className="command-live"><i /> WORKSPACE ACTIVE</div>
          </div>
          <div className="command-metrics">
            <article className="command-metric"><span>ALL PASSPORTS</span><strong>{assets.length.toString().padStart(2, "0")}</strong><small>Assets in your workspace</small><b>◈</b></article>
            <article className="command-metric"><span>OBSERVATIONS</span><strong>{observations.length.toString().padStart(2, "0")}</strong><small>Selected passport records</small><b>⌁</b></article>
            <article className="command-metric"><span>RECORDED CHANGES</span><strong>{changeEvents.length.toString().padStart(2, "0")}</strong><small>Selected passport history</small><b>↗</b></article>
            <article className="command-metric"><span>CONNECTIONS</span><strong>{realityLinks.length.toString().padStart(2, "0")}</strong><small>Selected passport links</small><b>◎</b></article>
          </div>
          <div className="command-modules">
            <a className="command-module command-module-primary" href="#capture-observation">
              <span className="module-icon">＋</span><span className="module-label">CAPTURE</span><strong>New observation</strong><small>Save photos, video and notes to a passport.</small><b>OPEN MODULE ↗</b>
            </a>
            <a className="command-module" href="#reality-graph">
              <span className="module-icon">⌘</span><span className="module-label">RELATIONSHIPS</span><strong>Reality Graph</strong><small>Explore how your assets and places connect.</small><b>OPEN MODULE ↗</b>
            </a>
            <a className="command-module" href="#change-intelligence">
              <span className="module-icon">◉</span><span className="module-label">INTELLIGENCE</span><strong>Change analysis</strong><small>Compare evidence and review visual changes.</small><b>OPEN MODULE ↗</b>
            </a>
            <a className="command-module" href="#trust-center">
              <span className="module-icon">◇</span><span className="module-label">PROVENANCE</span><strong>Trust center</strong><small>Understand sources, fingerprints and attestations.</small><b>OPEN MODULE ↗</b>
            </a>
          </div>
          <div className="command-bottom">
            <div className="command-activity">
              <div className="command-section-head"><div><span className="eyebrow">LATEST RECORDS</span><h3>Recent activity</h3></div><a href="#evidence-timeline">VIEW TIMELINE ↗</a></div>
              {observations.length === 0 && changeEvents.length === 0 ? (
                <div className="command-empty"><span>⌁</span><div><strong>Your activity feed is ready</strong><small>New observations and documented changes will appear here.</small></div></div>
              ) : (
                <div className="command-feed">
                  {observations.slice(0, 3).map((item) => <div className="command-feed-item" key={item.id}><i className="feed-dot" /><div><strong>Observation recorded</strong><small>{item.notes || "Evidence added to the selected passport"}</small></div><time>{new Date(item.server_received_at || item.created_at).toLocaleDateString()}</time></div>)}
                  {changeEvents.slice(0, 2).map((item) => <div className="command-feed-item" key={item.id}><i className="feed-dot feed-dot-change" /><div><strong>Change documented</strong><small>{item.change_summary}</small></div><time>{new Date(item.created_at).toLocaleDateString()}</time></div>)}
                </div>
              )}
            </div>
            <div className="command-system">
              <span className="eyebrow">SYSTEM STATUS</span>
              <div className="system-status-line"><i /> <strong>Private workspace</strong><b>ACTIVE</b></div>
              <div className="system-status-line"><i /> <strong>Evidence vault</strong><b>READY</b></div>
              <div className="system-status-line"><i /> <strong>Reality Graph</strong><b>{assets.length > 1 ? "AVAILABLE" : "STANDBY"}</b></div>
              <p>Records are scoped to your signed-in account. AI findings remain reviewable suggestions, not independent verification.</p>
            </div>
          </div>
        </section>
      ) : null}
      <div className="workspace-content">
      {!userId ? (
        <section className="panel">
          <h2>Sign in to begin</h2>
          <label htmlFor="email">Email address</label>
          <input id="email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" />
          <button onClick={signIn} disabled={busy}>Send secure sign-in link</button>
        </section>
      ) : (
        <>
          <section className="panel passport-selector">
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
          <section id="reality-graph" className="panel reality-graph-panel">
            <div className="section-heading"><span className="eyebrow">CONNECTED CONTEXT</span><h2>Reality Graph</h2><p>Connect this passport to other things in your private workspace. These links describe relationships; they do not independently verify them.</p></div>
            {assets.length >= 2 ? <div className="relationship-discovery">
              <div><span className="eyebrow">AI-ASSISTED DISCOVERY</span><h3>Find possible connections</h3><p>AI reviews passport names, types, and your submitted observation notes. Nothing is linked automatically.</p></div>
              <button type="button" onClick={discoverRelationships} disabled={suggestionsBusy || busy}>{suggestionsBusy ? "Reviewing passports..." : "Discover relationships with AI"}</button>
              {relationshipSuggestions.length > 0 ? <div className="suggestion-list">
                {relationshipSuggestions.map((suggestion, index) => {
                  const from = assets.find((asset) => asset.id === suggestion.from_asset_id);
                  const to = assets.find((asset) => asset.id === suggestion.to_asset_id);
                  return <article className="suggestion-card" key={`${suggestion.from_asset_id}-${suggestion.to_asset_id}-${suggestion.relationship_type}-${index}`}>
                    <div className="suggestion-route"><strong>{from?.name || "Passport"}</strong><span>{suggestion.relationship_type.replaceAll("_", " ")}</span><strong>{to?.name || "Passport"}</strong></div>
                    <p>{suggestion.reason}</p>
                    <small>AI relevance estimate: {Math.round(suggestion.confidence * 100)}% · Not independently verified</small>
                    <button type="button" onClick={() => reviewRelationshipSuggestion(suggestion)}>Review suggestion</button>
                  </article>;
                })}
              </div> : null}
            </div> : null}
            {assets.length < 2 ? <p>Create at least two Reality Passports to start connecting your world.</p> : <>
              <label htmlFor="graph-target">Connect this passport to</label>
              <select id="graph-target" value={linkTarget} onChange={(e) => setLinkTarget(e.target.value)}>
                <option value="">Choose another passport</option>
                {assets.filter((asset) => asset.id !== selectedAsset).map((asset) => <option key={asset.id} value={asset.id}>{asset.name} · {asset.asset_type}</option>)}
              </select>
              <label htmlFor="graph-type">Relationship</label>
              <select id="graph-type" value={linkType} onChange={(e) => setLinkType(e.target.value)}>
                <option value="related_to">Related to</option><option value="contains">Contains</option><option value="part_of">Part of</option><option value="located_at">Located at</option><option value="installed_in">Installed in</option><option value="connected_to">Connected to</option><option value="maintained_by">Maintained by</option>
              </select>
              <label htmlFor="graph-notes">Context (optional)</label>
              <input id="graph-notes" value={linkNotes} onChange={(e) => setLinkNotes(e.target.value)} placeholder="Why are these two passports connected?" />
              <button onClick={createRealityLink} disabled={busy || !linkTarget}>Add relationship</button>
            </>}
            <div className="graph-explorer">
              <div className="graph-explorer-heading">
                <div><span className="eyebrow">LIVE RELATIONSHIP MAP</span><h3>Connected world</h3></div>
                <span>{realityLinks.length} {realityLinks.length === 1 ? "relationship" : "relationships"}</span>
              </div>
              {graphNeighbors.length === 0 ? (
                <div className="graph-empty"><span className="graph-empty-orbit">◎</span><strong>Your graph starts here</strong><p>Add a relationship to see this passport connected to the rest of your world.</p></div>
              ) : (
                <div className="graph-canvas">
                  <svg viewBox="0 0 720 290" role="img" aria-label={`Relationship map showing ${graphNeighbors.length} passports connected to ${assets.find((asset) => asset.id === selectedAsset)?.name || "the selected passport"}`}>
                    <defs><linearGradient id="graphLine" x1="0" x2="1"><stop offset="0%" stopColor="#4d8ff0" stopOpacity=".3" /><stop offset="50%" stopColor="#c9a96e" stopOpacity=".9" /><stop offset="100%" stopColor="#4d8ff0" stopOpacity=".3" /></linearGradient></defs>
                    {graphNeighbors.map((node, index) => <line key={node.id} x1="360" y1="145" x2={graphPositions[index].x} y2={graphPositions[index].y} stroke="url(#graphLine)" strokeWidth="2" />)}
                    {graphNeighbors.map((node, index) => <g key={node.id}>
                      <circle cx={graphPositions[index].x} cy={graphPositions[index].y} r="35" fill="#102542" stroke="#4d8ff0" strokeOpacity=".8" strokeWidth="1.5" />
                      <circle cx={graphPositions[index].x} cy={graphPositions[index].y} r="28" fill="none" stroke="#c9a96e" strokeOpacity=".18" />
                      <text x={graphPositions[index].x} y={graphPositions[index].y + 4} textAnchor="middle" fill="#d9e7fa" fontSize="11" fontWeight="700">{index + 1}</text>
                      <text x={graphPositions[index].x} y={graphPositions[index].y + 51} textAnchor="middle" fill="#cbd8e9" fontSize="11">{node.name.length > 19 ? node.name.slice(0, 17) + "…" : node.name}</text>
                    </g>)}
                    <circle cx="360" cy="145" r="49" fill="#172e4c" stroke="#d4b77c" strokeWidth="2" />
                    <circle cx="360" cy="145" r="41" fill="none" stroke="#d4b77c" strokeOpacity=".28" />
                    <text x="360" y="141" textAnchor="middle" fill="#f2dfb6" fontSize="10" fontWeight="800" letterSpacing="1">REALITY</text>
                    <text x="360" y="157" textAnchor="middle" fill="#ffffff" fontSize="11" fontWeight="700">{(assets.find((asset) => asset.id === selectedAsset)?.name || "Passport").length > 15 ? (assets.find((asset) => asset.id === selectedAsset)?.name || "Passport").slice(0, 13) + "…" : assets.find((asset) => asset.id === selectedAsset)?.name || "Passport"}</text>
                  </svg>
                </div>
              )}
              {graphNeighbors.length > 0 ? <div className="graph-node-list">{graphNeighbors.map((node) => <button key={node.id} type="button" onClick={() => setSelectedAsset(node.id)}><span className="graph-node-dot" /><span>{node.name}</span><small>{node.relationship.replaceAll("_", " ")}</small><b>Open →</b></button>)}</div> : null}
              {realityLinks.length > 6 ? <small className="graph-overflow-note">Showing 6 connected passports in the map. All {realityLinks.length} relationships remain available below.</small> : null}
            </div>
            <div className="graph-links">
              <h3>Connections for {assets.find((asset) => asset.id === selectedAsset)?.name || "this passport"}</h3>
              {realityLinks.length === 0 ? <p>No connections recorded yet.</p> : realityLinks.map((link) => {
                const outgoing = link.from_asset_id === selectedAsset;
                const otherId = outgoing ? link.to_asset_id : link.from_asset_id;
                const other = assets.find((asset) => asset.id === otherId);
                return <article className="graph-link" key={link.id}>
                  <div>
                    <strong>{other?.name || "Passport"}</strong>
                    <span>{outgoing ? `This passport · ${link.relationship_type.replaceAll("_", " ")} · connected passport` : `Connected passport · ${link.relationship_type.replaceAll("_", " ")} · this passport`}</span>
                    {link.notes ? <p>{link.notes}</p> : null}
                  </div>
                  <div className="graph-link-actions">
                    <button type="button" onClick={() => setSelectedAsset(otherId)}>Open passport</button>
                    <button type="button" onClick={() => deleteRealityLink(link.id)} disabled={busy}>Remove</button>
                  </div>
                </article>;
              })}
            </div>
            <small>Private to your account. Both passports must belong to you.</small>
          </section>
          <section id="trust-center" className="panel trust-center-panel">
            <div className="section-heading"><span className="eyebrow">RECORD PROVENANCE</span><h2>Trust &amp; Verification Center</h2><p>See where each part of this passport's history came from. Different evidence types are kept separate.</p></div>
            <div className="trust-summary-grid">
              <article className="trust-summary owner-source"><span className="trust-icon">01</span><div><strong>{observations.length}</strong><b>Owner-submitted observations</b><small>Notes and media submitted through this account. Submission does not independently verify the claims.</small></div></article>
              <article className="trust-summary ai-source"><span className="trust-icon">02</span><div><strong>{changeEvents.filter((event) => event.status === "ai_visual_analysis").length}</strong><b>AI-generated visual reports</b><small>Machine-generated findings. AI output is an aid for review, not a professional inspection.</small></div></article>
              <article className="trust-summary documented-source"><span className="trust-icon">03</span><div><strong>{changeEvents.filter((event) => event.status === "user_confirmed").length}</strong><b>User-documented comparisons</b><small>Change descriptions entered and saved by the account holder.</small></div></article>
              <article className="trust-summary professional-source"><span className="trust-icon">04</span><div><strong>0</strong><b>Independent professional attestations</b><small>No licensed or independent professional verification is currently recorded in this prototype.</small></div></article>
            </div>
            <div className="trust-rules">
              <strong>How to interpret this passport</strong>
              <ul>
                <li><b>Submitted:</b> information provided by the account holder.</li>
                <li><b>AI-generated:</b> model output that may be incomplete or incorrect.</li>
                <li><b>Integrity checked:</b> a file matches its saved SHA-256 fingerprint; this does not prove capture time, location, ownership, or authenticity.</li>
                <li><b>Professionally verified:</b> reserved for independent attestations with an identifiable verifier and supporting credentials. This workflow is not yet enabled.</li>
              </ul>
            </div>
          </section>
          <section id="professional-review" className="panel attestation-panel">
            <div className="section-heading"><span className="eyebrow">INDEPENDENT REVIEW WORKFLOW</span><h2>Submit a professional record</h2><p>Record an inspection or service performed by a named professional. The submission remains pending until an authorized independent reviewer verifies it.</p></div>
            <div className="attestation-notice"><strong>Important distinction</strong><p>Submitting a professional's details does not prove their identity, license, credentials, or findings. Do not label this record verified unless the independent review process confirms it.</p></div>
            <div className="attestation-form-grid">
              <div><label htmlFor="verifier-name">Professional's full name</label><input id="verifier-name" value={verifierName} onChange={(e) => setVerifierName(e.target.value)} placeholder="Name on inspection report" /></div>
              <div><label htmlFor="organization-name">Company / organization</label><input id="organization-name" value={organizationName} onChange={(e) => setOrganizationName(e.target.value)} placeholder="Business or inspection firm" /></div>
              <div><label htmlFor="credential-type">Credential type</label><select id="credential-type" value={credentialType} onChange={(e) => setCredentialType(e.target.value)}><option>Professional license</option><option>Trade certification</option><option>Inspection certification</option><option>Engineering credential</option><option>Other credential</option></select></div>
              <div><label htmlFor="credential-id">License / credential number</label><input id="credential-id" value={credentialId} onChange={(e) => setCredentialId(e.target.value)} placeholder="If shown on the report" /></div>
              <div><label htmlFor="credential-jurisdiction">Issuing state / jurisdiction</label><input id="credential-jurisdiction" value={jurisdiction} onChange={(e) => setJurisdiction(e.target.value)} placeholder="State, country, or issuing body" /></div>
              <div><label htmlFor="inspection-date">Inspection date</label><input id="inspection-date" type="date" value={inspectionDate} onChange={(e) => setInspectionDate(e.target.value)} /></div>
            </div>
            <label htmlFor="inspection-scope">Work / inspection scope</label><textarea id="inspection-scope" value={inspectionScope} onChange={(e) => setInspectionScope(e.target.value)} placeholder="What was inspected, tested, repaired, or assessed?" />
            <label htmlFor="inspection-findings">Findings or report summary (optional)</label><textarea id="inspection-findings" value={inspectionFindings} onChange={(e) => setInspectionFindings(e.target.value)} placeholder="Summarize the professional's written findings. Avoid adding claims not present in the report." />
            <label htmlFor="attestation-document">Supporting report (optional · PDF, JPG, PNG, WEBP · max 15 MB)</label><input id="attestation-document" type="file" accept=".pdf,image/jpeg,image/png,image/webp" onChange={(e) => setAttestationDocument(e.target.files?.[0] || null)} />
            {attestationDocument ? <small>Selected: {attestationDocument.name}</small> : null}
            <button type="button" onClick={submitProfessionalAttestation} disabled={busy || !selectedAsset}>Submit for independent review</button>
            <div className="attestation-records"><h3>Submitted professional records · {attestations.length}</h3>
              {attestations.length === 0 ? <p>No professional records submitted for this passport.</p> : attestations.map((record) => <article className="attestation-record" key={record.id}>
                <div><strong>{record.verifier_name}</strong><span>{record.organization_name}</span></div>
                <span className="attestation-pending">{record.status === "submitted" ? "PENDING REVIEW" : record.status.replaceAll("_", " ").toUpperCase()}</span>
                <small>{record.credential_type}{record.credential_id ? ` · ${record.credential_id}` : ""}{record.jurisdiction ? ` · ${record.jurisdiction}` : ""}</small>
                <small>Inspection date: {new Date(record.inspection_date + "T00:00:00").toLocaleDateString()}</small>
                <p>{record.scope}</p>
                {record.findings ? <p>{record.findings}</p> : null}
                {record.signedDocumentUrl ? <a href={record.signedDocumentUrl} target="_blank" rel="noreferrer">View supporting report</a> : null}
                <small>Submitted {new Date(record.submitted_at).toLocaleString()} · Not independently verified</small>
              </article>)}
            </div>
          </section>
          <section id="capture-observation" className="panel capture-panel">
            <div className="section-heading"><span className="eyebrow">ADD TO YOUR RECORD</span><h2>Capture an observation</h2></div>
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
          <section id="change-intelligence" className="panel compare-panel">
            <div className="section-heading"><span className="eyebrow">CHANGE INTELLIGENCE</span><h2>Reality Delta Engine</h2><p>Compare evidence across time and document what changed.</p></div>
            <p>Choose an earlier and a later observation. Review their saved evidence, then record the change you can actually verify.</p>
            {observations.length < 2 ? <p>At least two saved observations are needed before a comparison can be made.</p> : <>
              <label htmlFor="earlier-observation">Earlier observation</label>
              <select id="earlier-observation" value={earlierId} onChange={(e) => setEarlierId(e.target.value)}>{observations.map((item) => <option key={item.id} value={item.id}>{new Date(item.server_received_at || item.created_at).toLocaleString()} · {item.notes || "No notes"}</option>)}</select>
              <label htmlFor="later-observation">Later observation</label>
              <select id="later-observation" value={laterId} onChange={(e) => setLaterId(e.target.value)}>{observations.map((item) => <option key={item.id} value={item.id}>{new Date(item.server_received_at || item.created_at).toLocaleString()} · {item.notes || "No notes"}</option>)}</select>
              <div className="grid" style={{ gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 12 }}>
                {[{ label: "Earlier evidence", id: earlierId }, { label: "Later evidence", id: laterId }].map((side) => <div key={side.label}><strong>{side.label}</strong>{evidence.filter((file) => file.observation_id === side.id).map((file) => <div key={file.id} style={{ marginTop: 8 }}>{file.signedUrl && file.mime_type.startsWith("image/") ? <a href={file.signedUrl} target="_blank" rel="noreferrer"><img src={file.signedUrl} alt={file.original_filename} style={{ width: "100%", borderRadius: 8 }} /></a> : null}{file.signedUrl && file.mime_type.startsWith("video/") ? <video src={file.signedUrl} controls style={{ width: "100%", borderRadius: 8 }} /> : null}<small>{file.original_filename}</small><div className="integrity-row"><span className={`integrity-status integrity-${integrityChecks[file.id] || (file.sha256_hex ? "unchecked" : "missing")}`}>{integrityLabel(file)}</span><button type="button" onClick={() => verifyEvidenceIntegrity(file)} disabled={integrityChecks[file.id] === "checking" || !file.sha256_hex || !file.signedUrl}>Verify</button></div></div>)}{evidence.filter((file) => file.observation_id === side.id).length === 0 ? <p><small>No media in this observation.</small></p> : null}</div>)}
              </div>
              <div className="ai-review-card">
                <h3>AI visual inspection</h3>
                <p>Ask a vision model to compare both photos and describe possible visible changes. Review its findings; this is not a professional inspection or proof of cause.</p>
                <button type="button" onClick={runAIComparison} disabled={comparisonBusy || busy || !earlierId || !laterId || earlierId === laterId}>
                  {comparisonBusy ? "AI reviewing photos..." : "Run AI visual review"}
                </button>
                {aiAnalysis ? <div style={{ marginTop: 14 }}>
                  <div className="ai-report-heading"><span className="eyebrow">AI VISUAL REVIEW</span><strong>{aiModel}</strong></div>
                  <p>{aiAnalysis.overall_summary}</p>
                  {aiAnalysis.findings.length ? aiAnalysis.findings.map((finding, index) => <article className="finding-row" key={index}>
                    <strong>{finding.category.replaceAll("_", " ")} · {finding.direction.replaceAll("_", " ")}</strong>
                    <p>{finding.description}</p>
                    <small>Confidence estimate: {Math.round(Math.max(0, Math.min(1, finding.confidence)) * 100)}%</small>
                    <p><small>Earlier: {finding.earlier_evidence}</small></p>
                    <p><small>Later: {finding.later_evidence}</small></p>
                  </article>) : <p>No reliable visible changes were identified in these photos.</p>}
                  {aiAnalysis.limitations.map((limitation, index) => <p key={index}><small>Limitation: {limitation}</small></p>)}
                  <button type="button" onClick={saveAIAnalysis} disabled={busy}>Save AI report to passport</button>
                </div> : null}
                <div style={{ borderTop: "1px solid #334155", marginTop: 16, paddingTop: 12 }}>
                <h3>Free photo difference check</h3>
                <p>Compare two saved photos directly in this browser. It measures pixel-level visual differences without a paid AI service. It does not understand objects or explain what caused a difference.</p>
                <button type="button" onClick={runFreeComparison} disabled={comparisonBusy || busy || !earlierId || !laterId || earlierId === laterId}>
                  {comparisonBusy ? "Comparing photos..." : "Compare photos for free"}
                </button>
                {localComparison ? <div style={{ marginTop: 14 }}>
                  <strong>Pixel comparison result</strong>
                  <p>{localComparison.summary}</p>
                  <p><small>Important: lighting, camera angle, distance, cropping, and alignment can change this result. Treat it as a rough visual indicator, not proof or an AI assessment.</small></p>
                  <button type="button" onClick={saveFreeComparison} disabled={busy}>Save comparison to passport</button>
                </div> : null}
                </div>
              </div>
              <label htmlFor="change-summary">What changed?</label>
              <textarea id="change-summary" value={changeSummary} onChange={(e) => setChangeSummary(e.target.value)} placeholder="Describe only what you can observe, such as a new scratch, missing part, repair, or condition change..." />
              <button onClick={saveComparison} disabled={busy || !earlierId || !laterId || earlierId === laterId}>Save documented comparison</button>
            </>}
            {changeEvents.length > 0 ? <div className="recorded-changes"><h3>Recorded changes</h3>{changeEvents.map((event) => <article key={event.id} style={{ borderTop: "1px solid #334155", paddingTop: 10, marginTop: 10 }}><strong>{new Date(event.created_at).toLocaleString()}</strong><p>{event.change_summary}</p><small>Status: {event.status === "user_confirmed" ? "User documented" : event.status}</small></article>)}</div> : null}
          </section>
          <section id="evidence-timeline" className="panel history-panel">
            <div className="section-heading"><span className="eyebrow">PERMANENT RECORD</span><h2>Unified evidence timeline</h2><p>Search and filter submitted observations, uploaded evidence, documented changes, and professional review submissions.</p></div>
            <div className="timeline-filters">
              <input aria-label="Search timeline" value={timelineSearch} onChange={(e) => setTimelineSearch(e.target.value)} placeholder="Search notes, filenames, changes, reviewers..." />
              <select aria-label="Filter timeline type" value={timelineType} onChange={(e) => setTimelineType(e.target.value)}>
                <option value="all">All record types</option><option value="observation">Observations</option><option value="file">Evidence files</option><option value="change">Documented changes</option><option value="review">Professional reviews</option>
              </select>
              <div><label htmlFor="timeline-from">From</label><input id="timeline-from" type="date" value={timelineFrom} onChange={(e) => setTimelineFrom(e.target.value)} /></div>
              <div><label htmlFor="timeline-to">To</label><input id="timeline-to" type="date" value={timelineTo} onChange={(e) => setTimelineTo(e.target.value)} /></div>
              <button type="button" onClick={() => { setTimelineSearch(""); setTimelineType("all"); setTimelineFrom(""); setTimelineTo(""); }}>Clear filters</button>
              <button type="button" onClick={exportTimelineCsv} disabled={timelineEntries.length === 0}>Export filtered CSV</button>
            </div>
            <div className="timeline-result-count">{timelineEntries.length} matching record(s) · newest first</div>
            {timelineEntries.length === 0 ? <p>No timeline records match these filters.</p> : <div className="unified-timeline">{timelineEntries.map((entry) => {
              const file = entry.kind === "file" ? evidence.find((item) => item.id === entry.fileId) : undefined;
              return <article className="unified-timeline-entry" key={entry.id}>
                <div className={`timeline-kind timeline-kind-${entry.kind}`}>{entry.kind === "file" ? "FILE" : entry.kind === "change" ? "CHANGE" : entry.kind === "review" ? "REVIEW" : "OBSERVATION"}</div>
                <div className="unified-timeline-content">
                  <time dateTime={entry.date}>{new Date(entry.date).toLocaleString()}</time>
                  <strong>{entry.title}</strong><p>{entry.detail}</p>
                  {file ? <div className="timeline-file-preview">
                    {file.signedUrl && file.mime_type.startsWith("image/") ? <a href={file.signedUrl} target="_blank" rel="noreferrer"><img src={file.signedUrl} alt={file.original_filename} /></a> : null}
                    {file.signedUrl && file.mime_type.startsWith("video/") ? <video src={file.signedUrl} controls /> : null}
                    <small>{file.mime_type} · {file.byte_size !== null ? `${(file.byte_size / 1024 / 1024).toFixed(2)} MB` : "Size unavailable"}</small>
                    <div className="integrity-row"><span className={`integrity-status integrity-${integrityChecks[file.id] || (file.sha256_hex ? "unchecked" : "missing")}`}>{integrityLabel(file)}</span><button type="button" onClick={() => verifyEvidenceIntegrity(file)} disabled={integrityChecks[file.id] === "checking" || !file.sha256_hex || !file.signedUrl}>Verify file integrity</button></div>
                    {file.sha256_hex ? <small className="hash-display">SHA-256 · {file.sha256_hex}</small> : null}
                  </div> : null}
                  {entry.observationId ? <button type="button" className="timeline-jump" onClick={() => { setEarlierId(entry.observationId); document.getElementById("change-intelligence")?.scrollIntoView({ behavior: "smooth", block: "start" }); }}>Use observation in comparison</button> : null}
                </div>
              </article>;
            })}</div>}
          </section>
        </>
      )}
      </div>
      {status && <div className="status" role="status">{status}</div>}
      <footer>Prototype notice: records document submitted observations. They do not independently prove capture time, location, ownership, or cause of damage.</footer>
    </main>
  );
}
