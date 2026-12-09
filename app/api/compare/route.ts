import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";

export const runtime = "nodejs";

const MODEL = "openai/gpt-4.1-mini";

export async function POST(request: NextRequest) {
  try {
    const authorization = request.headers.get("authorization") || "";
    const accessToken = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
    if (!accessToken) return NextResponse.json({ error: "Please sign in again before running an AI comparison." }, { status: 401 });

    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (!supabaseUrl || !supabaseKey) return NextResponse.json({ error: "Supabase is not configured on the server." }, { status: 500 });

    const supabase = createClient(supabaseUrl, supabaseKey, {
      global: { headers: { Authorization: `Bearer ${accessToken}` } },
      auth: { persistSession: false, autoRefreshToken: false }
    });
    const { data: { user }, error: authError } = await supabase.auth.getUser(accessToken);
    if (authError || !user) return NextResponse.json({ error: "Your sign-in session expired. Sign in again." }, { status: 401 });

    const body = await request.json();
    const { assetId, earlierObservationId, laterObservationId } = body as {
      assetId?: string; earlierObservationId?: string; laterObservationId?: string;
    };
    if (!assetId || !earlierObservationId || !laterObservationId || earlierObservationId === laterObservationId) {
      return NextResponse.json({ error: "Choose two different observations from the same Reality Passport." }, { status: 400 });
    }

    const { data: observations, error: observationError } = await supabase
      .from("observations").select("id,notes,server_received_at,created_at,asset_id")
      .eq("asset_id", assetId).in("id", [earlierObservationId, laterObservationId]);
    if (observationError) return NextResponse.json({ error: observationError.message }, { status: 400 });
    if (!observations || observations.length !== 2) return NextResponse.json({ error: "Those observations could not be accessed." }, { status: 403 });

    const { data: files, error: filesError } = await supabase
      .from("evidence_files").select("observation_id,storage_path,mime_type,original_filename")
      .eq("asset_id", assetId).in("observation_id", [earlierObservationId, laterObservationId]);
    if (filesError) return NextResponse.json({ error: filesError.message }, { status: 400 });

    const imageFiles = (files || []).filter((file) => file.mime_type?.startsWith("image/"));
    const earlierFile = imageFiles.find((file) => file.observation_id === earlierObservationId);
    const laterFile = imageFiles.find((file) => file.observation_id === laterObservationId);
    if (!earlierFile || !laterFile) {
      return NextResponse.json({ error: "AI comparison needs at least one photo in both the earlier and later observations. Videos and notes alone cannot be visually compared yet." }, { status: 400 });
    }

    const earlierSigned = await supabase.storage.from("reality-evidence").createSignedUrl(earlierFile.storage_path, 300);
    const laterSigned = await supabase.storage.from("reality-evidence").createSignedUrl(laterFile.storage_path, 300);
    if (earlierSigned.error || !earlierSigned.data?.signedUrl || laterSigned.error || !laterSigned.data?.signedUrl) {
      return NextResponse.json({ error: "Could not securely open the selected evidence photos." }, { status: 400 });
    }

    const gatewayToken = process.env.AI_GATEWAY_API_KEY || process.env.VERCEL_OIDC_TOKEN;
    if (!gatewayToken) return NextResponse.json({ error: "AI analysis is not connected yet. The Vercel AI Gateway credential must be enabled for this deployment." }, { status: 503 });

    const earlier = observations.find((item) => item.id === earlierObservationId)!;
    const later = observations.find((item) => item.id === laterObservationId)!;
    const prompt = `You are the visual inspection assistant inside REALITY OS. Compare two photos of the same user-identified asset. Earlier observation notes: ${earlier.notes || "None"}. Later observation notes: ${later.notes || "None"}. Treat the first image as EARLIER and the second as LATER. Report only differences directly visible in the images. Do not infer causes, exact dates, ownership, safety, mechanical condition hidden from view, or facts outside the images. Distinguish visible change from camera angle, lighting, distance, blur, dirt, reflections, and occlusion. If uncertain, say so. Never claim damage or repair unless clearly visible. Return valid JSON only with this shape: {"overall_summary":"short plain-language comparison","findings":[{"category":"damage|wear|missing_item|repair|appearance|position|uncertain","description":"specific visible difference","direction":"new|removed|changed|possibly_changed|not_comparable","confidence":0.0,"earlier_evidence":"what is visible in earlier image","later_evidence":"what is visible in later image"}],"limitations":["short caveat"],"follow_up_needed":true}. Confidence must be a number from 0 to 1. If no reliable difference is visible, return an empty findings array and explain why in overall_summary/limitations.`;

    const aiResponse = await fetch("https://ai-gateway.vercel.sh/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: `Bearer ${gatewayToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: MODEL,
        temperature: 0.1,
        max_tokens: 1200,
        response_format: { type: "json_object" },
        messages: [{
          role: "user",
          content: [
            { type: "text", text: prompt },
            { type: "text", text: "EARLIER PHOTO:" },
            { type: "image_url", image_url: { url: earlierSigned.data.signedUrl, detail: "high" } },
            { type: "text", text: "LATER PHOTO:" },
            { type: "image_url", image_url: { url: laterSigned.data.signedUrl, detail: "high" } }
          ]
        }]
      })
    });

    if (!aiResponse.ok) {
      const errorBody = await aiResponse.text();
      const message = aiResponse.status === 402 ? "AI Gateway has no available credits. Check the Vercel AI Gateway billing/credits." :
        aiResponse.status === 401 ? "AI Gateway authentication failed. Check the Vercel AI Gateway connection." :
        aiResponse.status === 429 ? "AI comparison is temporarily rate-limited. Try again shortly." :
        `AI analysis request failed (${aiResponse.status}). ${errorBody.slice(0, 220)}`;
      return NextResponse.json({ error: message }, { status: 502 });
    }

    const result = await aiResponse.json();
    const content = result.choices?.[0]?.message?.content;
    if (typeof content !== "string") return NextResponse.json({ error: "The AI returned an unreadable comparison. Please try again." }, { status: 502 });
    let analysis;
    try { analysis = JSON.parse(content); } catch { return NextResponse.json({ error: "The AI returned an invalid report. Please try again." }, { status: 502 }); }

    return NextResponse.json({ analysis, model: MODEL });
  } catch {
    return NextResponse.json({ error: "The comparison could not be completed. Please try again." }, { status: 500 });
  }
}
