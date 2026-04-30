import { NextRequest, NextResponse } from "next/server";
import { v4 as uuidv4 } from "uuid";
import {
  extractTextWithPages,
  chunkTextWithPages,
  generateEmbeddings,
} from "@/app/lib/chunker";
import { addDocument, addChunks, storeFile, type Chunk } from "@/app/lib/store";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(req: NextRequest) {
  try {
    const formData = await req.formData();
    const file = formData.get("file") as File | null;
    // Optional OpenAI key for generating embeddings at index time
    const openaiApiKey =
      (formData.get("openaiApiKey") as string | null) ||
      process.env.OPENAI_API_KEY ||
      "";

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

    // Extract text with page-level granularity
    let pageTexts: { text: string; page: number }[];
    try {
      pageTexts = await extractTextWithPages(buffer, file.type, file.name);
    } catch (err) {
      return NextResponse.json(
        { error: `Could not extract text: ${(err as Error).message}` },
        { status: 422 }
      );
    }

    const fullText = pageTexts.map((p) => p.text).join("\n\n");
    if (!fullText || fullText.trim().length < 10) {
      return NextResponse.json(
        { error: "No readable text found in this file." },
        { status: 422 }
      );
    }

    // Chunk with page-number tracking
    const rawChunks = chunkTextWithPages(pageTexts, { chunkSize: 1500, overlap: 200 });

    // Generate document ID
    const docId = uuidv4();

    // Build chunk objects
    const chunks: Chunk[] = rawChunks.map(({ text, pages }, index) => ({
      id: `${docId}-${index}`,
      docId,
      docName: file.name,
      text,
      index,
      pageNumbers: pages,
    }));

    // Generate embeddings if an OpenAI key is available
    if (openaiApiKey) {
      try {
        const embeddings = await generateEmbeddings(
          chunks.map((c) => c.text),
          openaiApiKey
        );
        embeddings.forEach((emb, i) => {
          chunks[i].embedding = emb;
        });
      } catch (err) {
        console.warn("Embedding generation failed, falling back to keyword search:", err);
      }
    }

    // Store document metadata
    addDocument({
      id: docId,
      name: file.name,
      type: file.type || "text/plain",
      uploadedAt: new Date(),
      chunkCount: chunks.length,
      preview: fullText.slice(0, 300).trim(),
    });

    // Store chunks
    addChunks(docId, chunks);

    // Cache the original file buffer for source passage highlighting
    storeFile(docId, buffer);

    return NextResponse.json({
      success: true,
      docId,
      name: file.name,
      chunkCount: chunks.length,
      charCount: fullText.length,
      embeddingsGenerated: chunks[0]?.embedding != null,
    });
  } catch (err) {
    console.error("Upload error:", err);
    return NextResponse.json(
      { error: "Internal server error during upload." },
      { status: 500 }
    );
  }
}

