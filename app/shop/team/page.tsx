"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { supabase } from "../../../lib/supabase";

type AuditRow = { id: string; actor_email: string; target_email: string; action: string; target_role: string; created_at: string };
type TeamRow = {
  workspace_id: string; workspace_name: string; member_id: string;
  member_user_id: string; member_email: string; member_role: string;
  member_active: boolean; invite_email: string | null; invite_role: string | null;
  invite_expires_at: string | null; invite_redeemed_at: string | null;
};
const panel: React.CSSProperties = { background: "#0d1830", border: "1px solid #263b62", borderRadius: 14, padding: 20 };
const field: React.CSSProperties = { width: "100%", boxSizing: "border-box", background: "#070d1c", color: "#edf2ff", border: "1px solid #334b76", borderRadius: 8, padding: 12, marginTop: 6 };
const button: React.CSSProperties = { background: "#d6b45c", color: "#10182a", border: 0, borderRadius: 8, padding: "11px 16px", fontWeight: 700, cursor: "pointer" };

async function hashCode(value: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value.trim().toUpperCase()));
  return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, "0")).join("");
}
function newCode() {
  return Array.from(crypto.getRandomValues(new Uint8Array(24))).map((b) => b.toString(16).padStart(2, "0")).join("").toUpperCase();
}

export default function ShopTeamPage() {
  const [userId, setUserId] = useState<string | null>(null);
  const [email, setEmail] = useState("");
  const [shopName, setShopName] = useState("Revline");
  const [employeeEmail, setEmployeeEmail] = useState("");
  const [role, setRole] = useState("mechanic");
  const [redeemCode, setRedeemCode] = useState("");
  const [issuedCode, setIssuedCode] = useState("");
  const [team, setTeam] = useState<TeamRow[]>([]);
  const [auditRows, setAuditRows] = useState<AuditRow[]>([]);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("Sign in with your Revline shop administrator account.");

  useEffect(() => {
    if (!supabase) { setStatus("Supabase is not configured."); return; }
    supabase.auth.getSession().then(({ data }) => {
      setUserId(data.session?.user.id ?? null);
      setEmail(data.session?.user.email ?? "");
    });
    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      setUserId(session?.user.id ?? null);
      setEmail(session?.user.email ?? "");
    });
    return () => listener.subscription.unsubscribe();
  }, []);

  async function loadTeam() {
    if (!supabase || !userId) return;
    const { data, error } = await supabase.rpc("get_my_repair_shop_team");
    if (error) { setStatus(error.message); setTeam([]); return; }
    const rows = (data ?? []) as TeamRow[];
    setTeam(rows);
    if (rows.length) {
      setShopName(rows[0].workspace_name);
      const mine = rows.find((row) => row.member_user_id === userId && row.member_active);
      if (mine && (mine.member_role === "owner" || mine.member_role === "admin")) {
        const { data: audit } = await supabase.from("repair_shop_member_audit")
          .select("id,actor_email,target_email,action,target_role,created_at")
          .eq("workspace_id", rows[0].workspace_id)
          .order("created_at", { ascending: false }).limit(15);
        setAuditRows((audit ?? []) as AuditRow[]);
      } else setAuditRows([]);
    } else {
      setAuditRows([]);
      setStatus("No shop workspace found. Create the Revline workspace or redeem an employee invitation.");
    }
  }
  useEffect(() => { if (userId) loadTeam(); else setTeam([]); }, [userId]);

  async function signIn() {
    if (!supabase || !email.trim()) return;
    setBusy(true); setStatus("Sending secure sign-in link…");
    const { error } = await supabase.auth.signInWithOtp({
      email: email.trim(),
      options: { emailRedirectTo: window.location.origin + "/shop/team" }
    });
    setStatus(error ? error.message : "Sign-in link sent. Open it on this device, then return here.");
    setBusy(false);
  }

  async function createWorkspace() {
    if (!supabase) return;
    setBusy(true); setStatus("Creating Revline shop workspace…");
    const { error } = await supabase.rpc("create_repair_shop_workspace", { p_name: shopName.trim() });
    if (error) setStatus(error.message);
    else { setStatus("Shop workspace created. You are the owner. You can now invite employees."); await loadTeam(); }
    setBusy(false);
  }

  async function inviteEmployee() {
    if (!supabase || !employeeEmail.includes("@")) { setStatus("Enter the employee's email address."); return; }
    setBusy(true); setStatus("Creating employee invitation…");
    const code = newCode();
    const tokenHash = await hashCode(code);
    const expiresAt = new Date(Date.now() + 7 * 86400000).toISOString();
    const { error } = await supabase.rpc("invite_repair_shop_employee", {
      p_email: employeeEmail.trim().toLowerCase(), p_role: role, p_token_hash: tokenHash, p_expires_at: expiresAt
    });
    if (error) setStatus(error.message);
    else {
      setIssuedCode(code);
      setEmployeeEmail("");
      setStatus("Invitation created. Copy the code and send it privately to the employee. It is valid for seven days and can be redeemed once.");
      await loadTeam();
    }
    setBusy(false);
  }

  async function setMemberActive(member: TeamRow, active: boolean) {
    if (!supabase || !member.member_id) return;
    const action = active ? "reactivating" : "deactivating";
    if (!window.confirm(`Are you sure you want to ${action} ${member.member_email}?`)) return;
    setBusy(true); setStatus(`${active ? "Reactivating" : "Deactivating"} employee access…`);
    const { error } = await supabase.rpc("set_repair_shop_member_active", {
      p_member_id: member.member_id, p_active: active
    });
    if (error) setStatus(error.message);
    else {
      setStatus(active
        ? "Employee reactivated. Their shop membership is active again; vehicle access still depends on owner authorization."
        : "Employee deactivated. Their inherited shop vehicle access is now blocked.");
      await loadTeam();
    }
    setBusy(false);
  }

  async function redeemInvitation() {
    if (!supabase || !redeemCode.trim()) return;
    setBusy(true); setStatus("Validating employee invitation…");
    const { error } = await supabase.rpc("redeem_repair_shop_employee_invite", { p_token_hash: await hashCode(redeemCode) });
    if (error) setStatus(error.message);
    else { setRedeemCode(""); setStatus("You have joined the shop workspace. Your role is assigned by the shop administrator."); await loadTeam(); }
    setBusy(false);
  }

  const first = team[0];
  const canManage = team.some((row) => row.member_user_id === userId && (row.member_role === "owner" || row.member_role === "admin"));
  const uniqueMembers = Array.from(new Map(team.map((row) => [row.member_id, row])).values());

  return <main style={{ minHeight: "100vh", background: "#070d1c", color: "#edf2ff", padding: "30px 18px 70px", fontFamily: "Arial,sans-serif" }}>
    <div style={{ maxWidth: 850, margin: "0 auto" }}>
      <div style={{ display: "flex", gap: 16, flexWrap: "wrap" }}><Link href="/shop" style={{ color: "#d6b45c", textDecoration: "none" }}>← Repair Shop Portal</Link><Link href="/shop/pilot" style={{ color: "#d6b45c", textDecoration: "none" }}>Revline Pilot Guide →</Link></div>
      <header style={{ margin: "28px 0" }}>
        <div style={{ color: "#d6b45c", letterSpacing: ".18em", fontSize: 11, fontWeight: 700 }}>REALITY OS × REVLINE</div>
        <h1 style={{ fontSize: "clamp(30px,5vw,44px)", margin: "10px 0" }}>Shop Team Workspace</h1>
        <p style={{ color: "#aab7d2", lineHeight: 1.6 }}>Invite Revline employees using their own email accounts. Each invitation assigns an individual shop role.</p>
      </header>

      {!userId ? <section style={panel}>
        <h2>Administrator / employee sign in</h2>
        <label>Email address<input style={field} type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="employee@revline.com" /></label>
        <button style={{ ...button, marginTop: 14 }} disabled={busy} onClick={signIn}>Email me a sign-in link</button>
      </section> : <>
        <section style={{ ...panel, marginBottom: 16, display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: 12 }}>
          <div><strong>Signed in</strong><div style={{ color: "#aab7d2" }}>{email}</div></div>
          <button style={{ ...button, background: "#1b2b4c", color: "#edf2ff" }} onClick={() => supabase?.auth.signOut()}>Sign out</button>
        </section>

        {!team.length ? <section style={{ ...panel, marginBottom: 16 }}>
          <h2>Create the Revline workspace</h2>
          <p style={{ color: "#aab7d2" }}>The first account to create this workspace becomes its owner. If you are an employee, use the invitation section below instead.</p>
          <label>Shop name<input style={field} value={shopName} onChange={(e) => setShopName(e.target.value)} /></label>
          <button style={{ ...button, marginTop: 14 }} disabled={busy} onClick={createWorkspace}>Create shop workspace</button>
        </section> : <section style={{ ...panel, marginBottom: 16 }}>
          <div style={{ color: "#d6b45c", fontSize: 12, fontWeight: 700 }}>ACTIVE SHOP WORKSPACE</div>
          <h2 style={{ fontSize: 28, margin: "8px 0" }}>{first?.workspace_name}</h2>
          <p style={{ color: "#aab7d2" }}>{uniqueMembers.filter((member) => member.member_active).length} active of {uniqueMembers.length} team member{uniqueMembers.length === 1 ? "" : "s"}.</p>
          <h3>Employee roster</h3>
          {uniqueMembers.map((member) => <div key={member.member_id} style={{ borderTop: "1px solid #263b62", padding: "12px 0", display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
            <div>
              <div>{member.member_email}</div>
              <div style={{ color: member.member_active ? "#8fd3a8" : "#e7a1a1", fontSize: 12, marginTop: 4 }}>
                {member.member_active ? "Active" : "Deactivated"}
              </div>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
              <strong style={{ color: "#d6b45c", textTransform: "capitalize" }}>{member.member_role}</strong>
              {canManage && member.member_role !== "owner" && member.member_user_id !== userId ? <button
                disabled={busy || (!member.member_active && member.member_role === "admin" && !team.some((row) => row.member_user_id === userId && row.member_role === "owner"))}
                style={{ ...button, padding: "8px 11px", background: member.member_active ? "#592f3c" : "#1c513d", color: "#fff" }}
                onClick={() => setMemberActive(member, !member.member_active)}
              >{member.member_active ? "Deactivate" : "Reactivate"}</button> : null}
            </div>
          </div>)}
          {canManage ? <>
            <h3 style={{ marginTop: 26 }}>Recent access activity</h3>
            {auditRows.length ? auditRows.map((entry) => <div key={entry.id} style={{ borderTop: "1px solid #263b62", padding: "10px 0", color: "#aab7d2", fontSize: 13 }}>
              <strong style={{ color: entry.action === "member_deactivated" ? "#e7a1a1" : "#8fd3a8" }}>
                {entry.action === "member_deactivated" ? "Employee deactivated" : "Employee reactivated"}
              </strong>
              <div>{entry.target_email} · {entry.target_role} · by {entry.actor_email}</div>
              <div style={{ fontSize: 12, marginTop: 3 }}>{new Date(entry.created_at).toLocaleString()}</div>
            </div>) : <p style={{ color: "#aab7d2", fontSize: 13 }}>No employee access changes recorded yet.</p>}
          </> : null}
        </section>}

        {canManage ? <section style={{ ...panel, marginBottom: 16 }}>
          <h2>Invite Revline employees</h2>
          <p style={{ color: "#aab7d2" }}>Use each employee's own email. The employee signs in with that exact address and redeems the invitation code.</p>
          <label>Employee email<input style={field} type="email" value={employeeEmail} onChange={(e) => setEmployeeEmail(e.target.value)} placeholder="mechanic@revline.com" /></label>
          <label>Role<select style={field} value={role} onChange={(e) => setRole(e.target.value)}>
            <option value="mechanic">Mechanic — submit repair details</option>
            <option value="advisor">Service advisor — customer/service workflow</option>
            <option value="admin">Administrator — manage team invitations</option>
          </select></label>
          <button style={{ ...button, marginTop: 14 }} disabled={busy} onClick={inviteEmployee}>Create employee invitation</button>
          {issuedCode ? <div style={{ marginTop: 18, padding: 16, background: "#071226", borderRadius: 10, border: "1px solid #d6b45c" }}>
            <strong>One-time employee code</strong>
            <p style={{ color: "#d6b45c", fontFamily: "monospace", overflowWrap: "anywhere" }}>{issuedCode}</p>
            <button style={button} onClick={() => navigator.clipboard.writeText(issuedCode)}>Copy code</button>
            <p style={{ color: "#aab7d2", fontSize: 13 }}>Send privately to the invited employee. The code is displayed only once.</p>
          </div> : null}
        </section> : null}

        {canManage && team.some((row) => row.invite_email) ? <section style={{ ...panel, marginBottom: 16 }}>
          <h2>Employee invitations</h2>
          <p style={{ color: "#aab7d2" }}>Invitation codes are only shown once when created. This list tracks redemption and expiration.</p>
          {Array.from(new Map(team.filter((row) => row.invite_email && row.invite_expires_at).map((row) => [
            `${row.invite_email}|${row.invite_expires_at}`,
            { email: row.invite_email!, role: row.invite_role ?? "employee", expires: row.invite_expires_at!, redeemed: row.invite_redeemed_at }
          ])).values()).map((invite) => {
            const expired = new Date(invite.expires).getTime() <= Date.now();
            const state = invite.redeemed ? "Redeemed" : expired ? "Expired" : "Awaiting employee";
            return <div key={invite.email + invite.expires} style={{ borderTop: "1px solid #263b62", padding: "12px 0", display: "flex", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
              <div><strong>{invite.email}</strong><div style={{ color: "#aab7d2", fontSize: 13, marginTop: 4 }}>{invite.role} · Expires {new Date(invite.expires).toLocaleDateString()}</div></div>
              <strong style={{ color: invite.redeemed ? "#8fd3a8" : expired ? "#e7a1a1" : "#d6b45c", fontSize: 13 }}>{state}</strong>
            </div>;
          })}
        </section> : null}

        <section style={panel}>
          <h2>Join a shop with an invitation</h2>
          <p style={{ color: "#aab7d2" }}>Employees: sign in with the email address invited by your shop administrator, then enter the one-time code.</p>
          <input style={field} value={redeemCode} onChange={(e) => setRedeemCode(e.target.value)} placeholder="Paste employee invitation code" />
          <button style={{ ...button, marginTop: 12 }} disabled={busy || !redeemCode.trim()} onClick={redeemInvitation}>Redeem employee invitation</button>
        </section>
      </>}
      <p role="status" style={{ color: "#d6b45c", marginTop: 18, lineHeight: 1.6 }}>{status}</p>
      <p style={{ color: "#8291af", fontSize: 12, lineHeight: 1.6, marginTop: 24 }}>Current pilot scope: employee identity, shop membership, role assignment, and invitations. Vehicle-level customer authorization remains a separate permission and must not be bypassed by shop membership.</p>
    </div>
  </main>;
}
