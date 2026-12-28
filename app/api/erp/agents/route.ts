import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { createErpAiAgentFromText, getErpAiAgents } from "@/lib/erp-ai";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json({ agents: await getErpAiAgents(await db()) });
}

export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as { sourceText?: string };
  const sourceText = body.sourceText?.trim();
  if (!sourceText) {
    return NextResponse.json({ ok: false, message: "智能体定义不能为空" }, { status: 400 });
  }
  const result = await createErpAiAgentFromText(await db(), sourceText);
  return NextResponse.json(result, { status: result.ok ? 200 : 400 });
}
