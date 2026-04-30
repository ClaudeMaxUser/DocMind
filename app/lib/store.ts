// lib/store.ts
// In-memory document store. For production, replace with a vector DB
// like Pinecone, pgvector, or Qdrant.

export interface Chunk {
  id: string;
  docId: string;
  docName: string;
  text: string;
  index: number;
  embedding?: number[];
}

export interface Document {
  id: string;
  name: string;
  type: string;
  uploadedAt: Date;
  chunkCount: number;
  preview: string; // first 300 chars
}

// Simple in-memory store (resets on server restart)
// Replace with Redis/DB for production
const store = {
  documents: new Map<string, Document>(),
  chunks: new Map<string, Chunk[]>(), // keyed by docId
};

export function addDocument(doc: Document) {
  store.documents.set(doc.id, doc);
}

export function addChunks(docId: string, chunks: Chunk[]) {
  store.chunks.set(docId, chunks);
}

export function getDocuments(): Document[] {
  return Array.from(store.documents.values()).sort(
    (a, b) => b.uploadedAt.getTime() - a.uploadedAt.getTime()
  );
}

export function getDocument(id: string): Document | undefined {
  return store.documents.get(id);
}

export function getAllChunks(): Chunk[] {
  const all: Chunk[] = [];
  for (const chunks of store.chunks.values()) {
    all.push(...chunks);
  }
  return all;
}

export function getChunksForDoc(docId: string): Chunk[] {
  return store.chunks.get(docId) ?? [];
}

export function deleteDocument(id: string) {
  store.documents.delete(id);
  store.chunks.delete(id);
}

export function clearAll() {
  store.documents.clear();
  store.chunks.clear();
}
