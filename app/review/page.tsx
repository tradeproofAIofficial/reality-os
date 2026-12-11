"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { supabase } from "../../lib/supabase";

type ReviewerProfile = { user_id: string; display_name: string; organization_name: string; credential_summary: string | null; active: boolean };
type ReviewRecord = {
  id: string; owner_id: string; asset_id: string; verifier_name: string; organization_name: string;
  credential_type: string; credential_id: string | null; jurisdiction: string | null;
  inspection_date: string; scope: string; findings: string | null;
  supporting_document_path: string | null; signedDocumentUrl?: string; status: string; submitted_at: string;
};
type ReviewHistory = { id: string; attestation_id: string; previous_status: string; new_status: string; reviewer_notes: string | null; created_at: string };

export default function ProfessionalReviewPage() {
  const [userId, setUserId] = useState<string | null>(null);
  const [profile, setProfile] = useState<ReviewerProfile | null>(null);
  const [records, setRecords] = useState<ReviewRecord[]>([]);
  const [history, setHistory] = useState<ReviewHistory[]>([]);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [status, setStatus] = useState("Checking reviewer access…");
  const [busyId, setBusyId] = useState("");
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    if (!supabase) { setStatus("Supabase is not configured."); return; }
    supabase.auth.getSession().then(({ data }) => setUserId(data.session?.user.id ?? null));
    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => setUserId(session?.user.id ?? null));
    return () => listener.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (!supabase || !userId) {
      setProfile(null); setRecords([]); setHistory([]);
      setStatus(userId ? "Loading reviewer access…" : "Sign in to check reviewer access.");
      return;
    }
    let cancelled = false;
    async function load() {
      const { data: reviewer, error: reviewerError } = await supabase!.from("professional_reviewer_accounts")
        .select("user_id,display_name,organization_name,credential_summary,active").eq("user_id", userId).maybeSingle();
      if (cancelled) return;
      if (reviewerError) { setStatus(reviewerError.message); return; }
      if (!reviewer) { setProfile(null); setRecords([]); setStatus("This account has not been approved as a professional reviewer."); return; }
      setProfile(reviewer as ReviewerProfile);
      if (!reviewer.active) { setRecords([]); setStatus("Reviewer access is pending administrator approval."); return; }
      const { data, error } = await supabase!.from("professional_attestations")
        .select("id,owner_id,asset_id,verifier_name,organization_name,credential_type,credential_id,jurisdiction,inspection_date,scope,findings,supporting_document_path,status,submitted_at")
        .in("status", ["submitted", "under_review", "verified"]).order("submitted_at", { ascending: true });
      if (cancelled) return;
      if (error) { setStatus(error.message); return; }
      const rows = await Promise.all((data ?? []).map(async (record) => {
        if (!record.supporting_document_path) return record as ReviewRecord;
        const { data: signed } = await supabase!.storage.from("professional-attestations").createSignedUrl(record.supporting_document_path, 1800);
        return { ...record, signedDocumentUrl: signed?.signedUrl } as ReviewRecord;
      }));
      if (cancelled) return;
      setRecords(rows);
      const { data: audit, error: auditError } = await supabase!.from("professional_attestation_reviews")
        .select("id,attestation_id,previous_status,new_status,reviewer_notes,created_at")
        .eq("reviewer_user_id", userId).order("created_at", { ascending: false }).limit(30);
      if (!cancelled && !auditError) setHistory((audit ?? []) as ReviewHistory[]);
      setStatus(rows.length ? "Review queue loaded. Check the submitted evidence before recording an outcome." : "No attestations are currently awaiting or carrying an active review.");
    }
    load();
    return () => { cancelled = true; };
  }, [userId, refresh]);

  async function decide(record: ReviewRecord, nextStatus: string) {
    if (!supabase || !userId) return;
    const rationale = (notes[record.id] || "").trim();
    if (["verified", "rejected", "revoked"].includes(nextStatus) && rationale.length < 20) {
      setStatus("For a final decision, enter at least 20 characters explaining the evidence reviewed, limitations, and rationale.");
      return;
    }
    setBusyId(record.id); setStatus("Saving review decision…");
    const { error } = await supabase.rpc("review_professional_attestation", {
      p_attestation_id: record.id, p_new_status: nextStatus, p_reviewer_notes: notes[record.id] || null
    });
    if (error) setStatus(error.message);
    else {
      setStatus(`Review recorded: ${nextStatus.replaceAll("_", " ")}. The decision is audit logged.`);
      setRefresh((value) => value + 1);
    }
    setBusyId("");
  }

  return (
    <main style={{ minHeight: "100vh", background: "#070d1c", color: "#edf2ff", padding: "36px 20px 80px" }}>
      <div style={{ maxWidth: 1050, margin: "0 auto" }}>
        <Link href="/" style={{ color: "#d6b45c", textDecoration: "none" }}>← Back to REALITY OS</Link>
        <div style={{ marginTop: 28, marginBottom: 28 }}>
          <div style={{ color: "#d6b45c", letterSpacing: "0.18em", fontSize: 11, fontWeight: 700 }}>REALITY OS · TRUST NETWORK</div>
          <h1 style={{ fontSize: "clamp(30px, 5vw, 46px)", margin: "10px 0" }}>Professional Review Desk</h1>
          <p style={{ color: "#aab7d2", maxWidth: 720 }}>A restricted workspace for approved reviewers to examine submitted professional records and record independently accountable decisions.</p>
        </div>
        {profile ? <section style={{ border: "1px solid #263b62", background: "#0d1830", borderRadius: 14, padding: 18, marginBottom: 20 }}>
          <strong>{profile.display_name}</strong><div style={{ color: "#aab7d2" }}>{profile.organization_name}{profile.credential_summary ? ` · ${profile.credential_summary}` : ""}</div>
          <div style={{ color: profile.active ? "#7fd6b0" : "#e7c46a", marginTop: 8 }}>{profile.active ? "AUTHORIZED REVIEWER" : "ACCESS PENDING"}</div>
        </section> : null}
        <p role="status" style={{ color: "#d6b45c" }}>{status}</p>
        {!userId ? <p>Open the main app and sign in with your approved reviewer account, then return to this page.</p> : null}
        {profile?.active ? <section style={{ display: "grid", gap: 14 }}>
          {records.map((record) => <article key={record.id} style={{ border: "1px solid #263b62", background: "#0d1830", borderRadius: 14, padding: 20 }}>
            <div style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
              <div><h2 style={{ margin: "0 0 5px", fontSize: 21 }}>{record.verifier_name}</h2><div style={{ color: "#aab7d2" }}>{record.organization_name}</div></div>
              <span style={{ color: "#d6b45c", fontWeight: 700, fontSize: 12 }}>{record.status.replaceAll("_", " ").toUpperCase()}</span>
            </div>
            <p><strong>{record.credential_type}</strong>{record.credential_id ? ` · ${record.credential_id}` : ""}{record.jurisdiction ? ` · ${record.jurisdiction}` : ""}</p>
            <p><strong>Inspection date:</strong> {new Date(record.inspection_date + "T00:00:00").toLocaleDateString()}</p>
            <p><strong>Scope:</strong> {record.scope}</p>
            {record.findings ? <p><strong>Submitted findings:</strong> {record.findings}</p> : null}
            {record.signedDocumentUrl ? <p><a href={record.signedDocumentUrl} target="_blank" rel="noreferrer" style={{ color: "#d6b45c" }}>Open supporting report ↗</a></p> : <p style={{ color: "#aab7d2" }}>No supporting document attached.</p>}
            <label htmlFor={`review-notes-${record.id}`}>Reviewer rationale (required for verify, reject, or revoke; minimum 20 characters)</label>
            <textarea id={`review-notes-${record.id}`} value={notes[record.id] || ""} onChange={(event) => setNotes((current) => ({ ...current, [record.id]: event.target.value }))} rows={3} style={{ width: "100%", boxSizing: "border-box", marginTop: 8, marginBottom: 12, background: "#070d1c", color: "#edf2ff", border: "1px solid #334b76", borderRadius: 8, padding: 12 }} />
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              {record.status === "submitted" ? <button disabled={!!busyId} onClick={() => decide(record, "under_review")}>Start review</button> : null}
              {record.status !== "verified" ? <button disabled={!!busyId || (notes[record.id] || "").trim().length < 20} onClick={() => decide(record, "verified")}>Verify record</button> : null}
              {record.status !== "rejected" && record.status !== "verified" ? <button disabled={!!busyId || (notes[record.id] || "").trim().length < 20} onClick={() => decide(record, "rejected")}>Reject record</button> : null}
              {record.status === "verified" ? <button disabled={!!busyId || (notes[record.id] || "").trim().length < 20} onClick={() => decide(record, "revoked")}>Revoke verification</button> : null}
            </div>
            <small style={{ display: "block", color: "#aab7d2", marginTop: 12 }}>Submission owner: {record.owner_id.slice(0, 8)}… · Submitted {new Date(record.submitted_at).toLocaleString()}</small>
          </article>)}
        </section> : null}
        {history.length ? <section style={{ marginTop: 32 }}><h2>My review audit history</h2>{history.map((item) => <p key={item.id} style={{ borderBottom: "1px solid #263b62", padding: "10px 0", color: "#aab7d2" }}>{new Date(item.created_at).toLocaleString()} · {item.previous_status} → {item.new_status}{item.reviewer_notes ? ` · ${item.reviewer_notes}` : ""}</p>)}</section> : null}
        <p style={{ color: "#8392b1", marginTop: 36, fontSize: 13 }}>Final decisions require a written rationale. Reviewer actions are restricted to approved accounts, exclude self-review, and are recorded in an append-only review history. A verification decision reflects the reviewer's stated scope; it is not a universal guarantee of an asset's condition.</p>
      </div>
    </main>
  );
}
