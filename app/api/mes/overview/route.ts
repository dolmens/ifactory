import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getMesSnapshot } from "@/lib/mes-simulation";

export async function GET() {
  return NextResponse.json(await getMesSnapshot(await db()));
}
