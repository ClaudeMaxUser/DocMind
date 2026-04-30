// lib/chunker.ts
// Extracts text from PDF/DOCX/TXT and splits into overlapping chunks

export interface ChunkOptions {
  chunkSize?: number;   // characters per chunk (default 1500)
  overlap?: number;     // overlap between chunks (default 200)
}

/**
 * Extract plain text from uploaded file buffer
 */
export async function extractText(
  buffer: Buffer,
  mimeType: string,
  filename: string
): Promise<string> {
  if (mimeType === "application/pdf" || filename.endsWith(".pdf")) {
    const pdfParse = (await import("pdf-parse")).default;
    const data = await pdfParse(buffer);
    return data.text;
  }

  if (
    mimeType ===
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document" ||
    filename.endsWith(".docx")
  ) {
    const mammoth = await import("mammoth");
    const result = await mammoth.extractRawText({ buffer });
    return result.value;
  }

  if (mimeType === "text/plain" || filename.endsWith(".txt")) {
    return buffer.toString("utf-8");
  }

  if (mimeType === "text/markdown" || filename.endsWith(".md")) {
    return buffer.toString("utf-8");
  }

  throw new Error(`Unsupported file type: ${mimeType} (${filename})`);
}

/**
 * Split text into overlapping chunks for retrieval
 */
export function chunkText(
  text: string,
  options: ChunkOptions = {}
): string[] {
  const { chunkSize = 1500, overlap = 200 } = options;

  // Clean up excessive whitespace
  const cleaned = text.replace(/\n{3,}/g, "\n\n").trim();

  if (cleaned.length <= chunkSize) return [cleaned];

  const chunks: string[] = [];
  let start = 0;

  while (start < cleaned.length) {
    let end = start + chunkSize;

    // Try to break at a paragraph or sentence boundary
    if (end < cleaned.length) {
      const breakAt =
        cleaned.lastIndexOf("\n\n", end) ||
        cleaned.lastIndexOf(". ", end) ||
        cleaned.lastIndexOf(" ", end);
      if (breakAt > start + chunkSize * 0.6) {
        end = breakAt + 1;
      }
    }

    chunks.push(cleaned.slice(start, Math.min(end, cleaned.length)).trim());
    start = end - overlap;
  }

  return chunks.filter((c) => c.length > 50); // drop tiny trailing chunks
}

/**
 * Simple cosine similarity for vector search
 */
export function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length !== b.length) return 0;
  let dot = 0, normA = 0, normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  if (normA === 0 || normB === 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

/**
 * Keyword-based retrieval fallback (when embeddings aren't available)
 * Scores chunks by term frequency of query words
 */
export function keywordScore(chunk: string, query: string): number {
  const chunkLower = chunk.toLowerCase();
  const words = query.toLowerCase().split(/\s+/).filter((w) => w.length > 3);
  if (words.length === 0) return 0;

  let score = 0;
  for (const word of words) {
    const count = (chunkLower.match(new RegExp(word, "g")) || []).length;
    score += count;
  }
  return score / words.length;
}
