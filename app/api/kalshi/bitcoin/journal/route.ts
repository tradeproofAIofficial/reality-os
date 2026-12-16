import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";
export const revalidate = 0;

async function forward(method: "GET" | "POST", body?: unknown) {
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const secret = process.env.KALSHI_INGEST_SECRET;
  if (!base || !secret) {
    return NextResponse.json({ ok: false, error: "Cloud journal is not configured." }, { status: 503 });
  }

  try {
    const response = await fetch(`${base.replace(/\/$/, "")}/functions/v1/kalshi-journal`, {
      method,
      headers: {
        "Content-Type": "application/json",
        "x-kalshi-ingest-secret": secret,
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      cache: "no-store",
      signal: AbortSignal.timeout(12000),
    });
    const payload = await response.json().catch(() => ({ ok: false, error: "Invalid cloud journal response." }));
    return NextResponse.json(payload, {
      status: response.status,
      headers: { "Cache-Control": "no-store, max-age=0" },
    });
  } catch {
    return NextResponse.json({ ok: false, error: "Cloud journal is temporarily unavailable." }, { status: 502 });
  }
}

export async function GET() {
  return forward("GET");
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    return forward("POST", body);
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid JSON body." }, { status: 400 });
  }
}
