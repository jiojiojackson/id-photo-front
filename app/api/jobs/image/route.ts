import { NextRequest, NextResponse } from "next/server";
import { sql } from "@/lib/db";
import { createPresignedUrl } from "@/lib/r2";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  try {
    const jobId = request.nextUrl.searchParams.get("jobId");
    if (!jobId) return NextResponse.json({ error: "jobId is required" }, { status: 400 });
    const rows = await sql`SELECT output_key, status FROM photo_jobs WHERE id = ${jobId} LIMIT 1`;
    if (!rows.length || rows[0].status !== "completed") return NextResponse.json({ error: "结果不存在" }, { status: 404 });
    const url = await createPresignedUrl("GET", String(rows[0].output_key), 300);
    const response = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(30_000) });
    if (!response.ok) {
      await response.body?.cancel();
      console.error("[R2]", { operation: "read-result", status: response.status, requestId: response.headers.get("cf-ray") || response.headers.get("x-amz-request-id") });
      return NextResponse.json({ error: "读取结果图片失败" }, { status: 502 });
    }
    console.info("[R2]", { operation: "read-result", status: response.status, requestId: response.headers.get("cf-ray") || response.headers.get("x-amz-request-id") });
    const headers: Record<string, string> = {
      "Content-Type": response.headers.get("content-type") || "image/png",
      "Cache-Control": "private, max-age=3600, stale-while-revalidate=86400",
    };
    const contentLength = response.headers.get("content-length");
    if (contentLength) headers["Content-Length"] = contentLength;
    return new NextResponse(response.body, { headers });
  } catch (error) {
    console.error("[JobImage]", error);
    return NextResponse.json({ error: "读取结果图片失败" }, { status: 500 });
  }
}
