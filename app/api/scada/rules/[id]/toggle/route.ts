import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { toggleRule } from "@/lib/simulation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(_request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  await toggleRule(await db(), id);
  return NextResponse.json({ ok: true });
}
