"use client";

import { useEffect, useState, type CSSProperties } from "react";
import { supabase } from "../../lib/supabase";

type Vehicle = { id: string; name: string; asset_type: string };
type ProviderVehicle = { asset_id: string; asset_name: string; owner_id: string; access_granted_at: string };
type AccessRow = { id: string; asset_id: string; provider_email: string; active: boolean; granted_at: string };
type InviteRow = { id: string; asset_id: string; provider_email: string; expires_at: string; redeemed_at: string | null; created_at: string };

const panel: CSSProperties = { background: "#0d1830", border: "1px solid #263b62", borderRadius: 14, padding: 20 };
const field: React.CSSProperties = { width: "100%", boxSizing: "border-box", background: "#070d1c", color: "#edf2ff", border: "1px solid #334b76", borderRadius: 8, padding: 12, marginTop: 6 };
const button: React.CSSProperties = { background: "#d6b45c", color: "#10182a", border: 0, borderRadius: 8, padding: "11px 16px", fontWeight: 700, cursor: "pointer" };

async function hashCode(value: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value.trim().toUpperCase()));
  return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, "0")).join("");
}
function newInviteCode() {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  return Array.from(bytes).map((b) => b.toString(16).padStart(2, "0")).join("").toUpperCase();
}

export default function RepairShopPortal() {
  const [userId, setUserId] = useState<string | null>(null);
  const [email, setEmail] = useState("");
  const [mode, setMode] = useState<"owner" | "shop">("owner");
  const [status, setStatus] = useState("Sign in to manage repair-shop access or submit a service record.");
  const [busy, setBusy] = useState(false);
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [selectedOwnerVehicle, setSelectedOwnerVehicle] = useState("");
  const [providerEmail, setProviderEmail] = useState("");
  const [inviteCode, setInviteCode] = useState("");
  const [issuedCode, setIssuedCode] = useState("");
  const [accessRows, setAccessRows] = useState<AccessRow[]>([]);
  const [inviteRows, setInviteRows] = useState<InviteRow[]>([]);
  const [providerVehicles, setProviderVehicles] = useState<ProviderVehicle[]>([]);
  const [workspaceName, setWorkspaceName] = useState("");
  const [teamRole, setTeamRole] = useState("");
  const [selectedProviderVehicle, setSelectedProviderVehicle] = useState("");
  const [shopName, setShopName] = useState("");
  const [technicianName, setTechnicianName] = useState("");
  const [serviceDate, setServiceDate] = useState(new Date().toISOString().slice(0, 10));
  const [odometer, setOdometer] = useState("");
  const [serviceType, setServiceType] = useState("");
  const [parts, setParts] = useState("");
  const [laborNotes, setLaborNotes] = useState("");
  const [invoice, setInvoice] = useState("");
  const [cost, setCost] = useState("");

  useEffect(() => {
    if (!supabase) { setStatus("Supabase is not configured for this deployment."); return; }
    supabase.auth.getSession().then(({ data }) => { setUserId(data.session?.user.id ?? null); setEmail(data.session?.user.email ?? ""); });
    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      setUserId(session?.user.id ?? null);
      setEmail(session?.user.email ?? "");
    });
    return () => listener.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (!supabase || !userId) { setVehicles([]); setAccessRows([]); setInviteRows([]); setProviderVehicles([]); return; }
    let cancelled = false;
    async function loadOwner() {
      const { data, error } = await supabase!.from("assets").select("id,name,asset_type")
        .eq("owner_id", userId).eq("asset_type", "vehicle").order("created_at", { ascending: false });
      if (cancelled) return;
      if (error) { setStatus(error.message); return; }
      const rows = (data ?? []) as Vehicle[];
      setVehicles(rows);
      setSelectedOwnerVehicle((current) => current || rows[0]?.id || "");
      const { data: grants, error: grantsError } = await supabase!.from("asset_service_provider_access")
        .select("id,asset_id,provider_email,active,granted_at").eq("owner_id", userId).eq("active", true);
      if (!cancelled && !grantsError) setAccessRows((grants ?? []) as AccessRow[]);
      const { data: invitations, error: invitesError } = await supabase!.from("asset_service_provider_invites")
        .select("id,asset_id,provider_email,expires_at,redeemed_at,created_at")
        .eq("owner_id", userId).order("created_at", { ascending: false }).limit(20);
      if (!cancelled && !invitesError) setInviteRows((invitations ?? []) as InviteRow[]);
      if (!cancelled && invitesError) setStatus(`Could not load invitation history: ${invitesError.message}`);
    }
    async function loadProvider() {
      const { data, error } = await supabase!.rpc("get_my_service_provider_assets");
      if (cancelled) return;
      if (error) {
        if (!error.message.toLowerCase().includes("function") && !error.message.toLowerCase().includes("schema cache")) setStatus(error.message);
        return;
      }
      const rows = (data ?? []) as ProviderVehicle[];
      setProviderVehicles(rows);
      const { data: teamData } = await supabase!.rpc("get_my_repair_shop_team");
      const membership = (teamData ?? []).find((member: { member_user_id?: string; member_active?: boolean }) => member.member_user_id === userId && member.member_active);
      if (membership) {
        setWorkspaceName(membership.workspace_name ?? "");
        setTeamRole(membership.member_role ?? "");
        if (membership.workspace_name) setShopName(membership.workspace_name);
      }
      setSelectedProviderVehicle((current) => current || rows[0]?.asset_id || "");
    }
    loadOwner();
    loadProvider();
    return () => { cancelled = true; };
  }, [userId]);

  async function sendSignInLink() {
    if (!supabase || !email.trim()) return;
    setBusy(true); setStatus("Sending a secure sign-in link…");
    const { error } = await supabase.auth.signInWithOtp({
      email: email.trim(),
      options: { emailRedirectTo: typeof window !== "undefined" ? window.location.origin + "/shop" : undefined }
    });
    setStatus(error ? error.message : "Sign-in link sent. Open the email on this device, then return to this page.");
    setBusy(false);
  }

  async function createInvite() {
    if (!supabase || !userId || !selectedOwnerVehicle || !providerEmail.includes("@")) {
      setStatus("Choose one of your vehicle passports and enter the repair shop's email address."); return;
    }
    setBusy(true); setStatus("Creating a one-time, email-bound invitation…");
    const raw = newInviteCode();
    const tokenHash = await hashCode(raw);
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
    const { error } = await supabase.from("asset_service_provider_invites").insert({
      owner_id: userId, asset_id: selectedOwnerVehicle, provider_email: providerEmail.trim().toLowerCase(),
      token_hash: tokenHash, expires_at: expiresAt
    });
    if (error) setStatus(error.message);
    else {
      setIssuedCode(raw);
      const { data: invitations } = await supabase.from("asset_service_provider_invites")
        .select("id,asset_id,provider_email,expires_at,redeemed_at,created_at")
        .eq("owner_id", userId).order("created_at", { ascending: false }).limit(20);
      setInviteRows((invitations ?? []) as InviteRow[]);
      setStatus("Invitation created. Share the code privately with the shop. It expires in seven days and can be redeemed once by the invited email.");
    }
    setBusy(false);
  }

  async function revokeAccess(id: string) {
    if (!supabase) return;
    setBusy(true);
    const { error } = await supabase.rpc("revoke_asset_service_provider_access", { p_access_id: id });
    if (error) setStatus(error.message);
    else {
      setAccessRows((current) => current.filter((row) => row.id !== id));
      setStatus("Repair-shop access revoked. The shop can no longer view or submit records for that vehicle.");
    }
    setBusy(false);
  }

  async function redeemInvite() {
    if (!supabase || !inviteCode.trim()) return;
    setBusy(true); setStatus("Checking invitation…");
    const tokenHash = await hashCode(inviteCode);
    const { error } = await supabase.rpc("redeem_asset_service_provider_invite", { p_token_hash: tokenHash });
    if (error) setStatus(error.message);
    else {
      setInviteCode("");
      const { data, error: listError } = await supabase.rpc("get_my_service_provider_assets");
      if (listError) setStatus(listError.message);
      else {
        const rows = (data ?? []) as ProviderVehicle[];
        setProviderVehicles(rows);
        setSelectedProviderVehicle(rows[0]?.asset_id ?? "");
        setStatus("Access granted. This shop account can now submit attributed service records for the authorized vehicle.");
      }
    }
    setBusy(false);
  }

  async function submitServiceRecord() {
    if (!supabase || !userId || !selectedProviderVehicle || shopName.trim().length < 2 || serviceType.trim().length < 2 || !/^\d{4}-\d{2}-\d{2}$/.test(serviceDate)) {
      setStatus("Select an authorized vehicle and enter the shop name, service date, and service type."); return;
    }
    if (cost && (!/^\d+(\.\d{1,2})?$/.test(cost) || Number(cost) < 0)) {
      setStatus("Enter a valid nonnegative cost with no more than two decimal places."); return;
    }
    if (odometer && (!/^\d+$/.test(odometer) || Number(odometer) < 0)) {
      setStatus("Odometer must be a nonnegative whole number."); return;
    }
    const vehicle = providerVehicles.find((item) => item.asset_id === selectedProviderVehicle);
    if (!vehicle) { setStatus("That vehicle is no longer in your authorized access list."); return; }
    setBusy(true); setStatus("Submitting service record…");
    const { error } = await supabase.from("automotive_service_records").insert({
      asset_id: vehicle.asset_id, owner_id: vehicle.owner_id, submitted_by: userId,
      source_type: "shop_submitted", provider_business_name: shopName.trim(),
      provider_technician_name: technicianName.trim() || null,
      shop_name: shopName.trim(), technician_name: technicianName.trim() || null,
      service_date: serviceDate, odometer_miles: odometer ? Number(odometer) : null,
      service_type: serviceType.trim(), parts: parts.trim() || null,
      labor_notes: laborNotes.trim() || null, invoice_reference: invoice.trim() || null,
      total_cost: cost ? Number(cost) : null
    });
    if (error) setStatus(error.message);
    else {
      setStatus("Service record submitted. It is attributed to this shop account and marked shop-submitted—not independently verified.");
      setServiceType(""); setParts(""); setLaborNotes(""); setInvoice(""); setCost(""); setOdometer("");
    }
    setBusy(false);
  }

  const selectedVehicleName = providerVehicles.find((v) => v.asset_id === selectedProviderVehicle)?.asset_name ?? "";

  return (
    <main style={{ minHeight: "100vh", background: "#070d1c", color: "#edf2ff", padding: "32px 18px 72px", fontFamily: "Arial, sans-serif" }}>
      <div style={{ maxWidth: 900, margin: "0 auto" }}>
        <div style={{ display: "flex", gap: 18, flexWrap: "wrap" }}><a href="/" style={{ color: "#d6b45c", textDecoration: "none" }}>← REALITY OS</a><a href="/shop/team" style={{ color: "#d6b45c", textDecoration: "none" }}>Shop Team Workspace →</a><a href="/shop/pilot" style={{ color: "#d6b45c", textDecoration: "none" }}>Revline Pilot Guide →</a><a href="/service-history" style={{ color: "#d6b45c", textDecoration: "none" }}>Vehicle Service History →</a></div>
        <header style={{ margin: "28px 0" }}>
          <div style={{ color: "#d6b45c", letterSpacing: ".18em", fontSize: 11, fontWeight: 700 }}>REALITY OS · SERVICE NETWORK</div>
          <h1 style={{ fontSize: "clamp(30px,5vw,44px)", margin: "10px 0" }}>Repair Shop Portal</h1>
          <p style={{ color: "#aab7d2", lineHeight: 1.6 }}>Owners control access to each vehicle passport. Authorized shops can submit service history under their own signed-in account.</p>
        </header>

        {!userId ? <section style={panel}>
          <h2>Sign in</h2>
          <p style={{ color: "#aab7d2" }}>Use the email address that owns the vehicle passport, or the exact email address invited by the vehicle owner.</p>
          <label>Email address<input style={field} type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@shop.com" /></label>
          <button style={{ ...button, marginTop: 14 }} disabled={busy} onClick={sendSignInLink}>Email me a sign-in link</button>
        </section> : <>
          <section style={{ ...panel, marginBottom: 18, display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap", alignItems: "center" }}>
            <div><strong>Signed in</strong><div style={{ color: "#aab7d2" }}>{email}</div></div>
            <button style={{ ...button, background: "#1b2b4c", color: "#edf2ff" }} onClick={() => supabase?.auth.signOut()}>Sign out</button>
          </section>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 18 }}>
            <button style={{ ...button, background: mode === "owner" ? "#d6b45c" : "#1b2b4c", color: mode === "owner" ? "#10182a" : "#edf2ff" }} onClick={() => setMode("owner")}>Vehicle owner</button>
            <button style={{ ...button, background: mode === "shop" ? "#d6b45c" : "#1b2b4c", color: mode === "shop" ? "#10182a" : "#edf2ff" }} onClick={() => setMode("shop")}>Repair shop</button>
          </div>

          {mode === "owner" ? <section style={panel}>
            <h2>Authorize a repair shop</h2>
            <p style={{ color: "#aab7d2", lineHeight: 1.6 }}>Choose a vehicle and the shop's email. The shop must sign in with that same email and redeem the one-time code. You can revoke access at any time.</p>
            <label>Vehicle passport<select style={field} value={selectedOwnerVehicle} onChange={(e) => setSelectedOwnerVehicle(e.target.value)}>
              <option value="">Select a vehicle</option>{vehicles.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
            </select></label>
            <label>Repair shop email<input style={field} type="email" value={providerEmail} onChange={(e) => setProviderEmail(e.target.value)} placeholder="service@repairshop.com" /></label>
            <button style={{ ...button, marginTop: 14 }} disabled={busy || !vehicles.length} onClick={createInvite}>Create 7-day invitation</button>
            {!vehicles.length ? <p style={{ color: "#e7c46a" }}>No vehicle passports found in this account yet.</p> : null}
            {issuedCode ? <div style={{ marginTop: 18, padding: 16, background: "#071226", borderRadius: 10, border: "1px solid #d6b45c" }}>
              <strong>One-time invitation code</strong>
              <p style={{ overflowWrap: "anywhere", color: "#d6b45c", fontFamily: "monospace" }}>{issuedCode}</p>
              <button style={button} onClick={() => navigator.clipboard.writeText(issuedCode)}>Copy invitation code</button>
              <p style={{ color: "#aab7d2", fontSize: 13 }}>Send this code only to the invited shop. It is shown once; create a new invitation if you lose it.</p>
            </div> : null}
            <h3 style={{ marginTop: 28 }}>Invitation history</h3>
            <p style={{ color: "#aab7d2", fontSize: 13 }}>Recent invitations for your vehicles. The invitation code is shown only when first created; this list never displays stored token hashes.</p>
            {inviteRows.length ? inviteRows.map((invite) => {
              const expired = new Date(invite.expires_at).getTime() <= Date.now();
              const state = invite.redeemed_at ? "Redeemed" : expired ? "Expired" : "Awaiting shop";
              return <div key={invite.id} style={{ borderTop: "1px solid #263b62", padding: "12px 0" }}>
                <div style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
                  <strong>{invite.provider_email}</strong>
                  <span style={{ color: invite.redeemed_at ? "#8fd3a8" : expired ? "#e7a1a1" : "#d6b45c", fontSize: 13, fontWeight: 700 }}>{state}</span>
                </div>
                <div style={{ color: "#aab7d2", fontSize: 13, marginTop: 5 }}>
                  {vehicles.find((v) => v.id === invite.asset_id)?.name ?? "Vehicle"} · Created {new Date(invite.created_at).toLocaleDateString()} · Expires {new Date(invite.expires_at).toLocaleDateString()}
                  {invite.redeemed_at ? ` · Redeemed ${new Date(invite.redeemed_at).toLocaleDateString()}` : ""}
                </div>
              </div>;
            }) : <p style={{ color: "#aab7d2" }}>No invitations created yet.</p>}
            <h3 style={{ marginTop: 28 }}>Active shop access</h3>
            {accessRows.length ? accessRows.map((row) => <div key={row.id} style={{ borderTop: "1px solid #263b62", padding: "12px 0", display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
              <div><strong>{row.provider_email}</strong><div style={{ color: "#aab7d2", fontSize: 13 }}>{vehicles.find((v) => v.id === row.asset_id)?.name ?? "Vehicle"} · granted {new Date(row.granted_at).toLocaleDateString()}</div></div>
              <button disabled={busy} style={{ ...button, background: "#592f3c", color: "#fff" }} onClick={() => revokeAccess(row.id)}>Revoke</button>
            </div>) : <p style={{ color: "#aab7d2" }}>No active repair shops have access yet.</p>}
          </section> : <section style={panel}>
            <h2>Redeem owner invitation</h2>
            <p style={{ color: "#aab7d2" }}>Sign in with the email address the vehicle owner invited. Enter the code they shared with you.</p>
            <input style={field} value={inviteCode} onChange={(e) => setInviteCode(e.target.value)} placeholder="Paste one-time invitation code" autoCapitalize="characters" />
            <button style={{ ...button, marginTop: 12 }} disabled={busy || !inviteCode.trim()} onClick={redeemInvite}>Redeem invitation</button>
            <h3 style={{ marginTop: 28 }}>Authorized vehicles</h3>
            {providerVehicles.length ? <select style={field} value={selectedProviderVehicle} onChange={(e) => setSelectedProviderVehicle(e.target.value)}>
              {providerVehicles.map((v) => <option key={v.asset_id} value={v.asset_id}>{v.asset_name}</option>)}
            </select> : <p style={{ color: "#aab7d2" }}>No vehicle access yet. Ask the owner to invite this exact email address.</p>}
            {workspaceName ? <p style={{ color: "#d6b45c", marginTop: 14 }}>Shop workspace: <strong>{workspaceName}</strong> · Your role: <strong style={{ textTransform: "capitalize" }}>{teamRole}</strong></p> : null}
            {providerVehicles.length ? <div style={{ marginTop: 22, borderTop: "1px solid #263b62", paddingTop: 18 }}>
              <h2>Submit service record</h2>
              <p style={{ color: "#aab7d2" }}>Vehicle: {selectedVehicleName}. This submission is attributed to your shop account and remains distinct from an independent professional verification.</p>
              <label>Shop / business name<input style={field} value={shopName} onChange={(e) => setShopName(e.target.value)} placeholder="Your repair shop" /></label>
              <label>Technician name (optional)<input style={field} value={technicianName} onChange={(e) => setTechnicianName(e.target.value)} /></label>
              <label>Service date<input style={field} type="date" value={serviceDate} onChange={(e) => setServiceDate(e.target.value)} /></label>
              <label>Odometer miles<input style={field} inputMode="numeric" value={odometer} onChange={(e) => setOdometer(e.target.value)} placeholder="Optional" /></label>
              <label>Service performed<input style={field} value={serviceType} onChange={(e) => setServiceType(e.target.value)} placeholder="Oil change, brake replacement, inspection…" /></label>
              <label>Parts / materials<textarea style={field} rows={2} value={parts} onChange={(e) => setParts(e.target.value)} /></label>
              <label>Work notes<textarea style={field} rows={3} value={laborNotes} onChange={(e) => setLaborNotes(e.target.value)} /></label>
              <label>Invoice / work order reference<input style={field} value={invoice} onChange={(e) => setInvoice(e.target.value)} /></label>
              <label>Total cost (USD)<input style={field} inputMode="decimal" value={cost} onChange={(e) => setCost(e.target.value)} placeholder="Optional" /></label>
              <button style={{ ...button, marginTop: 16 }} disabled={busy} onClick={submitServiceRecord}>Submit shop service record</button>
            </div> : null}
          </section>}
        </>}
        <p role="status" style={{ color: "#d6b45c", marginTop: 18, lineHeight: 1.6 }}>{status}</p>
        <p style={{ color: "#8291af", fontSize: 12, marginTop: 28, lineHeight: 1.6 }}>Shop-submitted records are attributed to the signed-in provider account. They are not independently verified, and the vehicle owner controls and can revoke access. Submitting a record does not certify vehicle condition or safety.</p>
      </div>
    </main>
  );
}
