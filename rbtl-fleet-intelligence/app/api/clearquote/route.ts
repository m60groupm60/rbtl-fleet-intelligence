import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { serverClient } from "@/lib/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const db = await serverClient();

    const {
      data: { user }
    } = await db.auth.getUser();

    if (!user) {
      return NextResponse.json(
        { error: "Unauthorized" },
        { status: 401 }
      );
    }

    const { data: profile, error: profileError } = await db
      .from("profiles")
      .select("role")
      .eq("id", user.id)
      .single();

    if (profileError || profile?.role !== "manager") {
      return NextResponse.json(
        { error: "Managers only" },
        { status: 403 }
      );
    }

    const valid = (d: string | null): d is string => {
      if (!d || !/^\d{4}-\d{2}-\d{2}$/.test(d)) return false;
      const p = new Date(d + "T00:00:00Z");
      return !isNaN(p.getTime()) && p.toISOString().slice(0, 10) === d;
    };
    const dateParam = request.nextUrl.searchParams.get("date");
    const fromParam = request.nextUrl.searchParams.get("from");
    const toParam = request.nextUrl.searchParams.get("to");
    const isRange = !!(fromParam || toParam);
    if (isRange) {
      if (!valid(fromParam) || !valid(toParam) || toParam < fromParam ||
        (Date.parse(toParam) - Date.parse(fromParam)) / 86400000 > 35) {
        return NextResponse.json({ error: "Invalid date range" }, { status: 400 });
      }
    } else if (!valid(dateParam)) {
      return NextResponse.json({ error: "Invalid date" }, { status: 400 });
    }
    const date = dateParam as string;

    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY;

    if (!url || !key) {
      return NextResponse.json(
        { error: "Server configuration missing" },
        { status: 500 }
      );
    }

    const admin = createClient(url, key, {
      auth: {
        persistSession: false,
        autoRefreshToken: false
      }
    });

    const inspections = [];
    const pageSize = 500;

    for (let offset = 0; ; offset += pageSize) {
      const { data, error } = await admin
        .from("clearquote_inspections")
        .select(`
          inspection_id,
          inspection_date,
          inspection_time,
          registration,
          inspection_type,
          status,
          new_damage,
          existing_damage,
          checklist_alert,
          depot,
          submitted_at,
          synced_at
        `)
        .gte("inspection_date", isRange ? (fromParam as string) : date)
        .lte("inspection_date", isRange ? (toParam as string) : date)
        .order("inspection_id")
        .range(offset, offset + pageSize - 1);

      if (error) {
        throw new Error(error.message);
      }

      inspections.push(...(data || []));

      if (!data || data.length < pageSize) break;
    }

    return NextResponse.json(
      {
        success: true,
        date,
        total: inspections.length,
        inspections
      },
      {
        headers: {
          "Cache-Control": "private, no-store"
        }
      }
    );

  } catch (error) {
    console.error("ClearQuote retrieval failed", error);

    return NextResponse.json(
      { error: "Unable to retrieve ClearQuote data" },
      { status: 500 }
    );
  }
}
