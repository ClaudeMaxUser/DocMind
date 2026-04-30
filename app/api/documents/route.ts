// app/api/documents/route.ts
import { NextRequest, NextResponse } from "next/server";
import { getDocuments, deleteDocument } from "@/app/lib/store";

export const runtime = "nodejs";

export async function GET() {
  return NextResponse.json({ documents: getDocuments() });
}

export async function DELETE(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const id = searchParams.get("id");
  if (!id) {
    return NextResponse.json({ error: "Missing document id" }, { status: 400 });
  }
  deleteDocument(id);
  return NextResponse.json({ success: true });
}
