"use client";

import Link from "next/link";

const panel: React.CSSProperties = {
  background: "#0d1830",
  border: "1px solid #263b62",
  borderRadius: 14,
  padding: 20,
  marginBottom: 16
};
const link: React.CSSProperties = {
  display: "inline-block",
  background: "#d6b45c",
  color: "#10182a",
  borderRadius: 8,
  padding: "11px 16px",
  fontWeight: 700,
  textDecoration: "none",
  margin: "8px 8px 0 0"
};

export default function RevlinePilotGuide() {
  return (
    <main style={{ minHeight: "100vh", background: "#070d1c", color: "#edf2ff", padding: "30px 18px 70px", fontFamily: "Arial,sans-serif" }}>
      <div style={{ maxWidth: 850, margin: "0 auto" }}>
        <Link href="/shop" style={{ color: "#d6b45c", textDecoration: "none" }}>← Repair Shop Portal</Link>
        <header style={{ margin: "28px 0" }}>
          <div style={{ color: "#d6b45c", letterSpacing: ".18em", fontSize: 11, fontWeight: 700 }}>FOUNDING REPAIR SHOP PARTNER PROGRAM</div>
          <h1 style={{ fontSize: "clamp(30px,5vw,44px)", margin: "10px 0" }}>REALITY OS × REVLINE</h1>
          <p style={{ color: "#aab7d2", lineHeight: 1.7 }}>A practical guide to starting the 30-day shop pilot. Use REALITY OS to add attributed repair history to vehicle passports—with vehicle-owner permission at every step.</p>
          <span style={{ display: "inline-block", border: "1px solid #d6b45c", color: "#d6b45c", borderRadius: 20, padding: "6px 11px", fontSize: 12 }}>30-day founding partner pilot</span>
        </header>

        <section style={panel}>
          <h2>1. Set up the shop workspace</h2>
          <ol style={{ color: "#aab7d2", lineHeight: 1.8, paddingLeft: 22 }}>
            <li>The shop owner opens the Team Workspace and signs in with a work email.</li>
            <li>Create the Revline workspace. The first account becomes the workspace owner.</li>
            <li>Invite each employee using their individual email and assign a role.</li>
            <li>Each employee signs in with that exact email and redeems their one-time invitation code.</li>
          </ol>
          <Link href="/shop/team" style={link}>Open Team Workspace</Link>
        </section>

        <section style={panel}>
          <h2>2. Understand the team roles</h2>
          <div style={{ borderTop: "1px solid #263b62", padding: "12px 0" }}><strong style={{ color: "#d6b45c" }}>Owner / Administrator</strong><p style={{ color: "#aab7d2", lineHeight: 1.6 }}>Manage employee invitations and membership. Administrators can manage the team within their assigned permissions.</p></div>
          <div style={{ borderTop: "1px solid #263b62", padding: "12px 0" }}><strong style={{ color: "#d6b45c" }}>Service Advisor</strong><p style={{ color: "#aab7d2", lineHeight: 1.6 }}>Support the customer and service-record workflow using the shop account.</p></div>
          <div style={{ borderTop: "1px solid #263b62", padding: "12px 0" }}><strong style={{ color: "#d6b45c" }}>Mechanic</strong><p style={{ color: "#aab7d2", lineHeight: 1.6 }}>Submit completed repair details and supporting service information for vehicles the shop is authorized to access.</p></div>
        </section>

        <section style={panel}>
          <h2>3. Get customer vehicle permission</h2>
          <ol style={{ color: "#aab7d2", lineHeight: 1.8, paddingLeft: 22 }}>
            <li>The vehicle owner signs in to the Repair Shop Portal.</li>
            <li>The owner selects a vehicle passport and enters the shop's invited email address.</li>
            <li>The owner creates a one-time invitation and privately shares the code with the shop.</li>
            <li>The shop signs in using that exact invited email and redeems the code.</li>
          </ol>
          <p style={{ color: "#e7c46a", lineHeight: 1.7 }}>Important: shop membership does not automatically grant access to customer vehicles. Each vehicle owner must authorize access separately and can revoke it.</p>
          <Link href="/shop" style={link}>Open Repair Shop Portal</Link>
        </section>

        <section style={panel}>
          <h2>4. Record completed work</h2>
          <ol style={{ color: "#aab7d2", lineHeight: 1.8, paddingLeft: 22 }}>
            <li>Open the Repair Shop Portal and choose the Repair Shop view.</li>
            <li>Select an authorized vehicle.</li>
            <li>Enter the service date, odometer, work performed, parts, notes, invoice reference, and cost where available.</li>
            <li>Submit the record. It is attributed to the signed-in shop account.</li>
          </ol>
          <p style={{ color: "#aab7d2", lineHeight: 1.7 }}>Use clear, factual descriptions. Do not enter information you cannot support. Shop-submitted records are labeled as such and are not automatically independent inspections or safety certifications.</p>
        </section>

        <section style={panel}>
          <h2>5. Customer control and employee changes</h2>
          <ul style={{ color: "#aab7d2", lineHeight: 1.8, paddingLeft: 22 }}>
            <li>Vehicle owners control and can revoke their shop authorization.</li>
            <li>Shop owners and administrators can deactivate or reactivate eligible employee memberships.</li>
            <li>Deactivating an employee blocks inherited shop vehicle access.</li>
            <li>Access changes are recorded in the shop audit activity when available.</li>
          </ul>
        </section>

        <section style={panel}>
          <h2>6. Pilot feedback</h2>
          <p style={{ color: "#aab7d2", lineHeight: 1.7 }}>During the 30-day pilot, note confusing steps, missing fields, slow pages, incorrect information, and features that would make the workflow easier. Do not include customer passwords, payment-card details, or unnecessary sensitive information in feedback.</p>
          <p style={{ color: "#aab7d2", lineHeight: 1.7 }}>Suggested review points: onboarding, invitation redemption, customer authorization, repair-record submission, and the customer-visible service history.</p>
          <Link href="/service-history" style={link}>View Service History</Link>
          <Link href="/shop/team" style={{ ...link, background: "#1b2b4c", color: "#edf2ff" }}>Manage Shop Team</Link>
        </section>

        <p style={{ color: "#8291af", fontSize: 12, lineHeight: 1.7 }}>Pilot boundary: REALITY OS is a vehicle history and evidence workflow—not a shop management system, payment processor, independent inspection, appraisal, or safety certification. Customer access remains permission-based.</p>
      </div>
    </main>
  );
}
