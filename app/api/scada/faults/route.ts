import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { clearAllInjectedFaults, clearInjectedFault, getInjectedFaults, injectFault } from "@/lib/simulation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET() {
  return NextResponse.json({ ok: true, faults: getInjectedFaults(db()) });
}

export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as { code?: string; action?: "inject" | "clear" | "clear_all" };
  const action = body.action ?? "inject";

  if (action === "clear_all") {
    return NextResponse.json(clearAllInjectedFaults(db()));
  }

  if (!body.code) {
    return NextResponse.json({ ok: false, message: "故障类型不能为空" }, { status: 400 });
  }

  const result = action === "clear" ? clearInjectedFault(db(), body.code) : injectFault(db(), body.code);
  return NextResponse.json(result, { status: result.ok ? 200 : 400 });
}
