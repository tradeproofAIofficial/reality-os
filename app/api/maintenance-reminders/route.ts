import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";

export const runtime = "nodejs";
export const maxDuration = 60;

const BATCH_SIZE = 500;

export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  const authorization = request.headers.get("authorization") || "";
  if (!secret || authorization !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) {
    return NextResponse.json({ error: "Maintenance reminder service is not configured." }, { status: 503 });
  }

  const admin = createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false }
  });
  // Use a single UTC date for the whole run so pagination cannot cross a date boundary.
  const today = new Date().toISOString().slice(0, 10);
  let offset = 0;
  let checked = 0;
  let created = 0;

  while (true) {
    const { data: dueTasks, error: tasksError } = await admin
      .from("property_maintenance_tasks")
      .select("id,owner_id,asset_id,title,next_due_date,description")
      .eq("active", true)
      .lte("next_due_date", today)
      .order("id", { ascending: true })
      .range(offset, offset + BATCH_SIZE - 1);

    if (tasksError) {
      return NextResponse.json({ error: tasksError.message, checked, created }, { status: 500 });
    }
    if (!dueTasks?.length) break;

    const notifications = dueTasks.map((task) => ({
      owner_id: task.owner_id,
      asset_id: task.asset_id,
      task_id: task.id,
      due_date: task.next_due_date,
      title: `Maintenance due: ${task.title}`,
      body: task.description || "A scheduled property maintenance task is due. Open your property passport to review or record completion."
    }));

    const { data, error } = await admin
      .from("property_maintenance_notifications")
      .upsert(notifications, {
        onConflict: "task_id,due_date,owner_id",
        ignoreDuplicates: true
      })
      .select("id");

    if (error) {
      return NextResponse.json({ error: error.message, checked, created }, { status: 500 });
    }

    checked += dueTasks.length;
    created += data?.length || 0;
    offset += dueTasks.length;

    if (dueTasks.length < BATCH_SIZE) break;
  }

  return NextResponse.json({
    success: true,
    checked,
    created,
    date: today,
    delivery: "in_app"
  });
}
