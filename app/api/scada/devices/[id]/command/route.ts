import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { commandDevice } from "@/lib/simulation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const body = (await request.json().catch(() => ({}))) as { command?: "run" | "stop" };
  if (body.command !== "run" && body.command !== "stop") {
    return NextResponse.json({ ok: false, message: "无效指令" }, { status: 400 });
  }

  const result = await commandDevice(await db(), id, body.command);
  return NextResponse.json(result, { status: result.ok ? 200 : 400 });
}
