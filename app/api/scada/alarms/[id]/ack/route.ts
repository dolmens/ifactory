import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { acknowledgeAlarm } from "@/lib/simulation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(_request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  await acknowledgeAlarm(await db(), Number(id));
  return NextResponse.json({ ok: true });
}
