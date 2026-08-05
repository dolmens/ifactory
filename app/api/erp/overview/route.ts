import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getErpSnapshot } from "@/lib/erp-simulation";

export async function GET() {
  return NextResponse.json(getErpSnapshot(db()));
}
