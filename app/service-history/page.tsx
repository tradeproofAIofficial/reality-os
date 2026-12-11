"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { supabase } from "../../lib/supabase";

type Vehicle = { id: string; name: string };
type ServiceRecord = {
  id: string; asset_id: string; service_date: string; odometer_miles: number | null;
  service_type: string; parts: string | null; labor_notes: string | null;
  shop_name?: string | null; technician_name?: string | null; provider_technician_name?: string | null; invoice_reference?: string | null;
  total_cost?: number | null; source_type?: string; provider_business_name?: string | null;
  created_at: string;
};

const panel = { background: "#0d1830", border: "1px solid #263b62", borderRadius: 14, padding: 18 };
const field = { width: "100%", boxSizing: "border-box" as const, background: "#070d1c", color: "#edf2ff", border: "1px solid #334b76", borderRadius: 8, padding: 12, marginTop: 6 };

export default function ServiceHistoryPage() {
  const [userId, setUserId] = useState<string | null>(null);
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [selected, setSelected] = useState("");
  const [records, setRecords] = useState<ServiceRecord[]>([]);
  const [filter, setFilter] = useState("all");
  const [status, setStatus] = useState("Sign in to view your vehicle maintenance history.");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!supabase) { setStatus("Supabase is not configured."); return; }
    supabase.auth.getSession().then(({ data }) => setUserId(data.session?.user.id ?? null));
    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => setUserId(session?.user.id ?? null));
    return () => listener.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (!supabase || !userId) { setVehicles([]); setRecords([]); return; }
    let cancelled = false;
    async function loadVehicles() {
      const { data, error } = await supabase!.from("assets").select("id,name").eq("owner_id", userId).eq("asset_type", "vehicle").order("name");
      if (cancelled) return;
      if (error) { setStatus(error.message); return; }
      const rows = (data ?? []) as Vehicle[];
      setVehicles(rows);
      setSelected((current) => current && rows.some((v) => v.id === current) ? current : rows[0]?.id ?? "");
      if (!rows.length) setStatus("No vehicle passports found. Create a vehicle passport first.");
    }
    loadVehicles();
    return () => { cancelled = true; };
  }, [userId]);

  useEffect(() => {
    if (!supabase || !userId || !selected) { setRecords([]); return; }
    let cancelled = false;
    async function loadRecords() {
      setBusy(true);
      const { data, error } = await supabase!.from("automotive_service_records")
        .select("id,asset_id,service_date,odometer_miles,service_type,parts,labor_notes,shop_name,technician_name,invoice_reference,total_cost,source_type,provider_business_name,created_at")
        .eq("asset_id", selected).eq("owner_id", userId)
        .order("service_date", { ascending: false }).order("created_at", { ascending: false });
      if (cancelled) return;
      if (error) {
        setRecords([]);
        setStatus(error.message.toLowerCase().includes("automotive_service_records") || error.code === "42P01"
          ? "Service history database setup is not finished yet. Apply migrations 005, 006, 009, 010, and 011 in order."
          : error.message);
      } else {
        setRecords((data ?? []) as ServiceRecord[]);
        setStatus(data?.length ? "Vehicle service history loaded." : "No service records have been saved for this vehicle yet.");
      }
      setBusy(false);
    }
    loadRecords();
    return () => { cancelled = true; };
  }, [userId, selected]);

  const visible = useMemo(() => records.filter((r) => filter === "all" || (filter === "shop" ? r.source_type === "shop_submitted" : r.source_type !== "shop_submitted")), [records, filter]);
  function exportCsv() {
    const headers = ["Service date","Vehicle","Service type","Odometer miles","Cost","Shop","Technician","Invoice reference","Parts / materials","Work notes","Record source"];
    const vehicleName = vehicles.find((vehicle) => vehicle.id === selected)?.name ?? "";
    const escapeCell = (value: unknown) => {
      const raw = value == null ? "" : String(value);
      return `"${raw.replace(/"/g, '""')}"`;
    };
    const rows = visible.map((record) => [
      record.service_date, vehicleName, record.service_type, record.odometer_miles,
      record.total_cost, record.provider_business_name || record.shop_name,
      record.provider_technician_name || record.technician_name, record.invoice_reference,
      record.parts, record.labor_notes, record.source_type === "shop_submitted" ? "Shop submitted - not independently verified" : "Owner entered"
    ]);
    const csv = [headers, ...rows].map((row) => row.map(escapeCell).join(",")).join("\r\n");
    const blob = new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `reality-os-service-history-${vehicleName.replace(/[^a-z0-9]+/gi, "-").toLowerCase() || "vehicle"}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  const totalSpend = records.reduce((sum, row) => sum + Number(row.total_cost ?? 0), 0);
  const latestOdometer = records.find((row) => row.odometer_miles !== null)?.odometer_miles;

  return (
    <main style={{ minHeight: "100vh", background: "#070d1c", color: "#edf2ff", padding: "28px 18px 70px", fontFamily: "Arial,sans-serif" }}>
      <style>{`@media print { body { background: white !important; } main { background: white !important; color: #111 !important; padding: 0 !important; } .no-print { display:none !important; } .record { break-inside: avoid; background:white !important; color:#111 !important; border:1px solid #bbb !important; } .muted { color:#444 !important; } }`}</style>
      <div style={{ maxWidth: 950, margin: "0 auto" }}>
        <div className="no-print" style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
          <Link href="/" style={{ color: "#d6b45c", textDecoration: "none" }}>← REALITY OS</Link>
          <Link href="/shop" style={{ color: "#d6b45c", textDecoration: "none" }}>Repair Shop Portal →</Link>
        </div>
        <header style={{ margin: "28px 0" }}>
          <div style={{ color: "#d6b45c", letterSpacing: ".18em", fontSize: 11, fontWeight: 700 }}>REALITY OS · VEHICLE PASSPORT</div>
          <h1 style={{ fontSize: "clamp(30px,5vw,44px)", margin: "10px 0" }}>Service History</h1>
          <p className="muted" style={{ color: "#aab7d2", lineHeight: 1.6 }}>A chronological maintenance and repair record, including shop-submitted entries and recorded costs.</p>
        </header>
        {!userId ? <section style={panel}><p>{status}</p><Link href="/" style={{ color: "#d6b45c" }}>Sign in on the main REALITY OS page</Link></section> : <>
          <section className="no-print" style={{ ...panel, marginBottom: 16 }}>
            <label htmlFor="vehicle-select">Vehicle passport</label>
            <select id="vehicle-select" style={field} value={selected} onChange={(e) => setSelected(e.target.value)}>
              {vehicles.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
            </select>
            <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginTop: 14 }}>
              <button onClick={() => window.print()} style={{ background: "#d6b45c", color: "#10182a", border: 0, borderRadius: 8, padding: "11px 16px", fontWeight: 700 }}>Print / Save PDF</button>
              <button onClick={exportCsv} disabled={!visible.length} style={{ background: "#172642", color: "white", border: "1px solid #334b76", borderRadius: 8, padding: "10px 14px" }}>Export CSV</button>
              <button onClick={() => setFilter("all")} style={{ background: filter === "all" ? "#31476e" : "#172642", color: "white", border: "1px solid #334b76", borderRadius: 8, padding: "10px 14px" }}>All records</button>
              <button onClick={() => setFilter("owner")} style={{ background: filter === "owner" ? "#31476e" : "#172642", color: "white", border: "1px solid #334b76", borderRadius: 8, padding: "10px 14px" }}>Owner entered</button>
              <button onClick={() => setFilter("shop")} style={{ background: filter === "shop" ? "#31476e" : "#172642", color: "white", border: "1px solid #334b76", borderRadius: 8, padding: "10px 14px" }}>Shop submitted</button>
            </div>
          </section>
          <section style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(160px,1fr))", gap: 12, marginBottom: 18 }}>
            <div style={panel}><div className="muted" style={{ color: "#aab7d2", fontSize: 11 }}>SERVICE RECORDS</div><strong style={{ fontSize: 28 }}>{records.length}</strong></div>
            <div style={panel}><div className="muted" style={{ color: "#aab7d2", fontSize: 11 }}>RECORDED SPEND</div><strong style={{ fontSize: 28 }}>${totalSpend.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong></div>
            <div style={panel}><div className="muted" style={{ color: "#aab7d2", fontSize: 11 }}>LATEST RECORDED ODOMETER</div><strong style={{ fontSize: 28 }}>{latestOdometer == null ? "—" : latestOdometer.toLocaleString()}</strong><span className="muted" style={{ color: "#aab7d2", fontSize: 12 }}> miles</span></div>
          </section>
          <p role="status" className="no-print" style={{ color: "#d6b45c" }}>{busy ? "Loading service history…" : status}</p>
          <section style={{ display: "grid", gap: 12 }}>
            {visible.map((record) => <article className="record" key={record.id} style={{ ...panel, borderLeft: "4px solid #d6b45c" }}>
              <div style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
                <div><div style={{ color: "#d6b45c", fontSize: 12, fontWeight: 700 }}>{new Date(record.service_date + "T00:00:00").toLocaleDateString()}</div><h2 style={{ margin: "6px 0", fontSize: 21 }}>{record.service_type}</h2></div>
                <span style={{ color: "#aab7d2", fontSize: 12 }}>{record.source_type === "shop_submitted" ? "SHOP SUBMITTED" : "OWNER ENTERED"}</span>
              </div>
              <div className="muted" style={{ color: "#aab7d2", display: "flex", gap: 18, flexWrap: "wrap", margin: "8px 0" }}>
                {record.odometer_miles !== null ? <span>Odometer: {record.odometer_miles.toLocaleString()} mi</span> : null}
                {record.total_cost !== null && record.total_cost !== undefined ? <span>Cost: ${Number(record.total_cost).toFixed(2)}</span> : null}
                {record.invoice_reference ? <span>Invoice: {record.invoice_reference}</span> : null}
              </div>
              {record.shop_name || record.provider_business_name ? <p><strong>Shop:</strong> {record.provider_business_name || record.shop_name}{record.technician_name ? ` · Technician: ${record.technician_name}` : ""}</p> : null}
              {record.parts ? <p><strong>Parts / materials:</strong> {record.parts}</p> : null}
              {record.labor_notes ? <p><strong>Work notes:</strong> {record.labor_notes}</p> : null}
              {record.source_type === "shop_submitted" ? <p className="muted" style={{ color: "#aab7d2", fontSize: 12 }}>Submitted by an authorized shop account. This entry is not an independent inspection or verification.</p> : null}
            </article>)}
            {!visible.length && !busy ? <div style={panel}><p>No records match this filter.</p><p className="muted" style={{ color: "#aab7d2" }}>Add a service record from the main workspace or invite a repair shop to submit one.</p></div> : null}
          </section>
        </>}
      </div>
    </main>
  );
}
