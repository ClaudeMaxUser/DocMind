// Retrieves the most relevant chunks for a given query.
// Uses keyword scoring (no external embedding service needed to start).
// Swap keywordScore for real embeddings when you add a vector DB.

import { getAllChunks, getChunksForDoc, type Chunk } from "./store";
import { keywordScore, cosineSimilarity } from "./chunker";

export interface RetrievalOptions {
  topK?: number;          // how many chunks to return (default 5)
  docIds?: string[];      // restrict to specific documents
  minScore?: number;      // minimum relevance score for keyword fallback (default 0.1)
  queryEmbedding?: number[]; // if provided, use cosine similarity instead of keywords
}

export interface ScoredChunk extends Chunk {
  score: number;
}

/**
 * Retrieve the most relevant chunks for a query
 */
export function retrieveChunks(
  query: string,
  options: RetrievalOptions = {}
): ScoredChunk[] {
  const { topK = 5, docIds, minScore = 0.1, queryEmbedding } = options;

  // Get all chunks (optionally filtered by doc)
  let chunks: Chunk[];
  if (docIds && docIds.length > 0) {
    chunks = docIds.flatMap((id) => getChunksForDoc(id));
  } else {
    chunks = getAllChunks();
  }

  if (chunks.length === 0) return [];

  // Use cosine similarity when a query embedding is available and chunks have embeddings
  const useEmbeddings =
    queryEmbedding != null &&
    queryEmbedding.length > 0 &&
    chunks.some((c) => c.embedding != null);

  const scored: ScoredChunk[] = chunks
    .map((chunk) => ({
      ...chunk,
      score:
        useEmbeddings && chunk.embedding
          ? cosineSimilarity(queryEmbedding!, chunk.embedding)
          : keywordScore(chunk.text, query),
    }))
    .filter((c) => c.score >= (useEmbeddings ? 0.3 : minScore))
    .sort((a, b) => b.score - a.score)
    .slice(0, topK);

  return scored;
}

/**
 * Build a context string from retrieved chunks for the LLM prompt
 */
export function buildContext(chunks: ScoredChunk[]): string {
  if (chunks.length === 0) {
    return "No relevant document sections found.";
  }

  return chunks
    .map((c, i) => {
      const location =
        c.pageNumbers && c.pageNumbers.length > 0
          ? `page${c.pageNumbers.length > 1 ? "s" : ""} ${c.pageNumbers.join("\u2013")}`
          : `section ${c.index + 1}`;
      return `[Source ${i + 1}: "${c.docName}", ${location}]\n${c.text}`;
    })
    .join("\n\n---\n\n");
}

/**
 * Build system prompt for document Q&A
 */
export function buildSystemPrompt(context: string, webResults?: string): string {
  let prompt = `You are DocMind, an intelligent document assistant. You help users understand and extract insights from their uploaded documents.

DOCUMENT CONTEXT:
${context}

INSTRUCTIONS:
- Answer questions based primarily on the document context above
- Always cite which source/section your answer comes from (e.g. "According to Source 1...")
- If the answer isn't in the documents, say so clearly
- Be concise but thorough
- Format your response with markdown when helpful (bullet points, bold key terms, etc.)`;

  if (webResults) {
    prompt += `

WEB SEARCH RESULTS (for cross-referencing):
${webResults}

When web results are provided, compare them with document content and highlight any agreements or discrepancies.`;
  }

  return prompt;
}
