import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { setManualSpeed } from "@/lib/simulation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const body = (await request.json().catch(() => ({}))) as { targetSpeedPercent?: number };
  if (typeof body.targetSpeedPercent !== "number") {
    return NextResponse.json({ ok: false, message: "无效速度设定" }, { status: 400 });
  }

  const result = await setManualSpeed(await db(), id, body.targetSpeedPercent);
  return NextResponse.json(result, { status: result.ok ? 200 : 400 });
}
