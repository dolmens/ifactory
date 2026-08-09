import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getErpSnapshot } from "@/lib/erp-simulation";
import { runEnabledErpAiAgents } from "@/lib/erp-ai";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const database = db();
  const snapshot = getErpSnapshot(database);
  void runEnabledErpAiAgents(database).catch((error) => {
    console.error("ERP AI agents evaluation failed", error);
  });
  return NextResponse.json(snapshot);
}
