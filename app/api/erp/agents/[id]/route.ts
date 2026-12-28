import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { runErpAiAgent, setErpAiAgentStatus } from "@/lib/erp-ai";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const body = (await request.json().catch(() => ({}))) as { action?: "start" | "pause" | "run" };
  const agentId = Number(id);
  if (!Number.isFinite(agentId)) {
    return NextResponse.json({ ok: false, message: "无效智能体 ID" }, { status: 400 });
  }

  if (body.action === "start") {
    return NextResponse.json(await setErpAiAgentStatus(await db(), agentId, "running"));
  }
  if (body.action === "pause") {
    return NextResponse.json(await setErpAiAgentStatus(await db(), agentId, "paused"));
  }
  if (body.action === "run") {
    const result = await runErpAiAgent(await db(), agentId, { force: true });
    return NextResponse.json(result, { status: result.ok ? 200 : 400 });
  }

  return NextResponse.json({ ok: false, message: "未知动作" }, { status: 400 });
}
