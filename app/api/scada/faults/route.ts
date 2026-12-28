import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { clearAllInjectedFaults, clearInjectedFault, getInjectedFaults, injectFault } from "@/lib/simulation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json({ ok: true, faults: await getInjectedFaults(await db()) });
}

export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as { code?: string; action?: "inject" | "clear" | "clear_all" };
  const action = body.action ?? "inject";

  if (action === "clear_all") {
    return NextResponse.json(await clearAllInjectedFaults(await db()));
  }

  if (!body.code) {
    return NextResponse.json({ ok: false, message: "故障类型不能为空" }, { status: 400 });
  }

  const result = action === "clear" ? await clearInjectedFault(await db(), body.code) : await injectFault(await db(), body.code);
  return NextResponse.json(result, { status: result.ok ? 200 : 400 });
}
