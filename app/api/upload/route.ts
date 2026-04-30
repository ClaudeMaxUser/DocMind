// app/api/upload/route.ts
import { NextRequest, NextResponse } from "next/server";
import { v4 as uuidv4 } from "uuid";
import { extractText, chunkText } from "@/app/lib/chunker";
import { addDocument, addChunks, type Chunk } from "@/app/lib/store";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(req: NextRequest) {
  try {
    const formData = await req.formData();
    const file = formData.get("file") as File | null;

    if (!file) {
      return NextResponse.json({ error: "No file provided" }, { status: 400 });
    }

    // Validate file type
    const allowedTypes = [
      "application/pdf",
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "text/plain",
      "text/markdown",
    ];
    const allowedExtensions = [".pdf", ".docx", ".txt", ".md"];
    const hasValidType = allowedTypes.includes(file.type);
    const hasValidExt = allowedExtensions.some((ext) =>
      file.name.toLowerCase().endsWith(ext)
    );

    if (!hasValidType && !hasValidExt) {
      return NextResponse.json(
        { error: "Unsupported file type. Please upload PDF, DOCX, TXT, or MD files." },
        { status: 400 }
      );
    }

    // Validate file size (20MB max)
    const MAX_SIZE = 20 * 1024 * 1024;
    if (file.size > MAX_SIZE) {
      return NextResponse.json(
        { error: "File too large. Maximum size is 20MB." },
        { status: 400 }
      );
    }

    // Convert to buffer
    const arrayBuffer = await file.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);

    // Extract text
    let text: string;
    try {
      text = await extractText(buffer, file.type, file.name);
    } catch (err) {
      return NextResponse.json(
        { error: `Could not extract text: ${(err as Error).message}` },
        { status: 422 }
      );
    }

    if (!text || text.trim().length < 10) {
      return NextResponse.json(
        { error: "No readable text found in this file." },
        { status: 422 }
      );
    }

    // Chunk the text
    const textChunks = chunkText(text, { chunkSize: 1500, overlap: 200 });

    // Generate document ID
    const docId = uuidv4();

    // Build chunk objects
    const chunks: Chunk[] = textChunks.map((text, index) => ({
      id: `${docId}-${index}`,
      docId,
      docName: file.name,
      text,
      index,
    }));

    // Store document metadata
    addDocument({
      id: docId,
      name: file.name,
      type: file.type || "text/plain",
      uploadedAt: new Date(),
      chunkCount: chunks.length,
      preview: text.slice(0, 300).trim(),
    });

    // Store chunks
    addChunks(docId, chunks);

    return NextResponse.json({
      success: true,
      docId,
      name: file.name,
      chunkCount: chunks.length,
      charCount: text.length,
    });
  } catch (err) {
    console.error("Upload error:", err);
    return NextResponse.json(
      { error: "Internal server error during upload." },
      { status: 500 }
    );
  }
}
