import { NextResponse } from "next/server";
import { extractText, getDocumentProxy } from "unpdf";
import { getViewer } from "@/lib/auth";
import { pdfTextToTable } from "@/lib/scorecard";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// Reads Amazon's weekly DSP scorecard PDF and returns the driver table (and the week/year) as tab-separated text. Nothing is saved here.
export async function POST(req: Request) {
  const viewer = await getViewer();
  if (!viewer) return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
  if (viewer.profile.role !== "manager") return NextResponse.json({ success: false, error: "Manager access required" }, { status: 403 });
  try {
    const form = await req.formData();
    const file = form.get("file");
    if (!(file instanceof File)) return NextResponse.json({ success: false, error: "No file" }, { status: 400 });
    if (file.size > 15 * 1024 * 1024) return NextResponse.json({ success: false, error: "File is too big" }, { status: 400 });
    const pdf = await getDocumentProxy(new Uint8Array(await file.arrayBuffer()));
    const { text } = await extractText(pdf, { mergePages: false });
    const { table, week, year } = pdfTextToTable(text.join("\n"));
    return NextResponse.json({ success: true, table, week, year });
  } catch (e) {
    return NextResponse.json({ success: false, error: e instanceof Error ? e.message : "Could not read the PDF" }, { status: 500 });
  }
}
