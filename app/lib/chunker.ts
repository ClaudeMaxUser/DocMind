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
 * Extract text from a PDF page-by-page, returning [{text, page}].
 * For DOCX/TXT the whole document comes back as page 1.
 */
export async function extractTextWithPages(
  buffer: Buffer,
  mimeType: string,
  filename: string
): Promise<{ text: string; page: number }[]> {
  if (mimeType === "application/pdf" || filename.endsWith(".pdf")) {
    const pdfParse = (await import("pdf-parse")).default;
    const pageTexts: string[] = [];

    await pdfParse(buffer, {
      pagerender: (pageData: any) => {
        const opts = { normalizeWhitespace: false, disableCombineTextItems: false };
        return pageData.getTextContent(opts).then((tc: any) => {
          let text = "";
          let lastY: number | undefined;
          for (const item of tc.items) {
            if (lastY === item.transform[5] || lastY === undefined) {
              text += item.str;
            } else {
              text += "\n" + item.str;
            }
            lastY = item.transform[5];
          }
          pageTexts.push(text);
          return text;
        });
      },
    });

    return pageTexts.map((text, i) => ({ text, page: i + 1 }));
  }

  // Non-PDF: treat as single page
  const text = await extractText(buffer, mimeType, filename);
  return [{ text, page: 1 }];
}

/**
 * Chunk an array of per-page texts into overlapping chunks that carry page numbers.
 * Uses null-byte sentinels to track page transitions across chunk boundaries.
 */
export function chunkTextWithPages(
  pages: { text: string; page: number }[],
  options: ChunkOptions = {}
): { text: string; pages: number[] }[] {
  if (pages.length === 0) return [];

  // Embed page-number markers using null bytes as sentinels
  const combined = pages
    .map((p) => `\x00P${p.page}\x00${p.text}`)
    .join("\n\n");

  const rawChunks = chunkText(combined, options);
  let currentPage = pages[0].page;

  return rawChunks
    .map((chunk) => {
      const foundPages: number[] = [];
      const re = /\x00P(\d+)\x00/g;
      let m;
      while ((m = re.exec(chunk)) !== null) {
        const p = parseInt(m[1]);
        if (!foundPages.includes(p)) foundPages.push(p);
        currentPage = p;
      }
      const pageNums =
        foundPages.length > 0
          ? foundPages.sort((a, b) => a - b)
          : [currentPage];
      currentPage = pageNums[pageNums.length - 1];
      const cleanText = chunk.replace(/\x00P\d+\x00/g, "").trim();
      return { text: cleanText, pages: pageNums };
    })
    .filter((c) => c.text.length > 50);
}

/**
 * Batch-generate embeddings using OpenAI text-embedding-3-small.
 * Falls back gracefully — callers should catch errors.
 */
export async function generateEmbeddings(
  texts: string[],
  apiKey: string
): Promise<number[][]> {
  const OpenAIModule = await import("openai");
  const OpenAI = OpenAIModule.default;
  const client = new OpenAI({ apiKey });
  const response = await client.embeddings.create({
    model: "text-embedding-3-small",
    input: texts.map((t) => t.slice(0, 8000)),
  });
  return response.data
    .sort((a, b) => a.index - b.index)
    .map((d) => d.embedding);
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
