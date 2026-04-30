# DocMind — Intelligent Document Assistant

A Next.js app that lets you upload PDFs, DOCX, and text files, then ask questions about them using Claude AI with RAG (Retrieval-Augmented Generation).

## Features

- **Upload** PDF, DOCX, TXT, and Markdown files
- **RAG pipeline** — chunks documents and retrieves the most relevant sections per question
- **Streaming answers** with source citations showing which document section was used
- **Web cross-check** — optionally searches the web and compares with document content
- **Multi-document** — upload several docs and filter which ones to search

## Quick Start

### 1. Install dependencies

```bash
cd docmind
npm install
```

### 2. Set up environment variables

```bash
cp .env.local.example .env.local
```

Edit `.env.local` and add your Anthropic API key:

```
ANTHROPIC_API_KEY=sk-ant-your-key-here
```

Get a key at: https://console.anthropic.com

### 3. Run the dev server

```bash
npm run dev
```

Open http://localhost:3000

---

## Using a Local LLM (Ollama) Instead

If you want to run a local model instead of using the Claude API:

### 1. Install Ollama

```bash
# macOS
brew install ollama

# Linux
curl -fsSL https://ollama.com/install.sh | sh
```

### 2. Pull a model

```bash
ollama pull llama3.2        # 2GB, good quality
ollama pull mistral         # 4GB, better quality
ollama pull phi3:mini       # 2GB, fastest
```

### 3. Update .env.local

```
LLM_PROVIDER=local
OLLAMA_BASE_URL=http://localhost:11434
OLLAMA_MODEL=llama3.2
```

### 4. Update the chat route

In `app/api/chat/route.ts`, replace the Anthropic client section with:

```typescript
const response = await fetch(`${process.env.OLLAMA_BASE_URL}/api/chat`, {
  method: "POST",
  body: JSON.stringify({
    model: process.env.OLLAMA_MODEL ?? "llama3.2",
    messages: [{ role: "system", content: systemPrompt }, ...messages],
    stream: true,
  }),
});
```

---

## Architecture

```
User uploads file
    ↓
/api/upload
    ├── Extract text (pdf-parse / mammoth / fs)
    ├── Chunk into 1500-char overlapping segments
    └── Store in memory (Map)

User sends question
    ↓
/api/chat
    ├── Keyword search → top 6 relevant chunks (RAG)
    ├── Optional: web search via Claude tools
    ├── Build system prompt with context + sources
    └── Stream Claude response → SSE to browser
```

## Production Upgrade Path

| Component    | Dev (current)   | Production                    |
| ------------ | --------------- | ----------------------------- |
| Vector store | In-memory Map   | Pinecone / pgvector           |
| File storage | Memory buffer   | S3 / Cloudflare R2            |
| Embeddings   | Keyword scoring | OpenAI text-embedding-3-small |
| Auth         | None            | Clerk / NextAuth              |
| DB           | None            | Postgres / Supabase           |

## Folder Structure

```
docmind/
├── app/
│   ├── api/
│   │   ├── upload/route.ts     ← File upload + text extraction
│   │   ├── chat/route.ts       ← RAG retrieval + Claude streaming
│   │   └── documents/route.ts  ← List/delete documents
│   ├── lib/
│   │   ├── store.ts            ← In-memory document store
│   │   ├── chunker.ts          ← Text extraction + chunking
│   │   └── retrieval.ts        ← Chunk retrieval + prompt building
│   ├── page.tsx                ← Main UI
│   ├── layout.tsx
│   └── globals.css
├── .env.local.example
├── next.config.ts
└── package.json
```
