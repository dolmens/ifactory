import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { approveErpAiDecision, evaluatePurchaseAiDecision, rejectErpAiDecision, resetErpAiDecisionThrottle } from "@/lib/erp-ai";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const body = (await request.json().catch(() => ({}))) as { action?: "approve" | "reject" | "retry" };
  const decisionId = Number(id);
  if (!Number.isFinite(decisionId)) {
    return NextResponse.json({ ok: false, message: "无效决策 ID" }, { status: 400 });
  }

  const database = await db();
  if (body.action === "retry") {
    await resetErpAiDecisionThrottle(database);
    void evaluatePurchaseAiDecision(database, { force: true }).catch((error) => {
      console.error("ERP AI decision retry failed", error);
    });
    return NextResponse.json({ ok: true });
  }

  const result = body.action === "reject" ? await rejectErpAiDecision(database, decisionId) : await approveErpAiDecision(database, decisionId);
  return NextResponse.json(result, { status: result.ok ? 200 : 400 });
}
