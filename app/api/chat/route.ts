import { NextRequest, NextResponse } from "next/server";
import Anthropic from "@anthropic-ai/sdk";
import OpenAI from "openai";
import { retrieveChunks, buildContext, buildSystemPrompt } from "@/app/lib/retrieval";
import type { ProviderId } from "@/app/lib/providers";

export const runtime = "nodejs";
export const maxDuration = 60;

export interface ChatMessage {
  role: "user" | "assistant";
  content: string;
}

// ---------------------------------------------------------------------------
// Provider-specific streaming helpers
// ---------------------------------------------------------------------------

async function streamAnthropic(
  apiKey: string,
  systemPrompt: string,
  messages: ChatMessage[],
  onToken: (text: string) => void
): Promise<void> {
  const client = new Anthropic({ apiKey });
  const stream = await client.messages.stream({
    model: "claude-sonnet-4-20250514",
    max_tokens: 2048,
    system: systemPrompt,
    messages: messages.map((m) => ({ role: m.role, content: m.content })),
  });
  for await (const event of stream) {
    if (event.type === "content_block_delta" && event.delta.type === "text_delta") {
      onToken(event.delta.text);
    }
  }
}

async function streamOpenAI(
  apiKey: string,
  systemPrompt: string,
  messages: ChatMessage[],
  onToken: (text: string) => void
): Promise<void> {
  const client = new OpenAI({ apiKey });
  const stream = await client.chat.completions.create({
    model: "gpt-4o",
    max_tokens: 2048,
    stream: true,
    messages: [
      { role: "system", content: systemPrompt },
      ...messages.map((m) => ({ role: m.role as "user" | "assistant", content: m.content })),
    ],
  });
  for await (const chunk of stream) {
    const text = chunk.choices[0]?.delta?.content ?? "";
    if (text) onToken(text);
  }
}

async function streamOllama(
  baseUrl: string,
  model: string,
  systemPrompt: string,
  messages: ChatMessage[],
  onToken: (text: string) => void
): Promise<void> {
  // Ollama exposes an OpenAI-compatible endpoint at /v1
  const client = new OpenAI({
    apiKey: "ollama", // value is required by the SDK but ignored by Ollama
    baseURL: `${baseUrl.replace(/\/$/, "")}/v1`,
  });
  const stream = await client.chat.completions.create({
    model,
    max_tokens: 2048,
    stream: true,
    messages: [
      { role: "system", content: systemPrompt },
      ...messages.map((m) => ({ role: m.role as "user" | "assistant", content: m.content })),
    ],
  });
  for await (const chunk of stream) {
    const text = chunk.choices[0]?.delta?.content ?? "";
    if (text) onToken(text);
  }
}

// ---------------------------------------------------------------------------
// Web-search helper (Anthropic only — falls back silently for others)
// ---------------------------------------------------------------------------

async function fetchWebResults(query: string, apiKey: string): Promise<string | undefined> {
  try {
    const client = new Anthropic({ apiKey });
    const resp = await client.messages.create({
      model: "claude-sonnet-4-20250514",
      max_tokens: 1024,
      // @ts-ignore
      tools: [{ type: "web_search_20250305" as "web_search_20250305", name: "web_search" }],
      messages: [
        {
          role: "user",
          content: `Search the web for information about: ${query}\n\nReturn a brief summary of what you find.`,
        },
      ],
    });
    const textBlocks = resp.content.filter((b) => b.type === "text");
    return textBlocks.length > 0
      ? textBlocks.map((b) => (b as { type: "text"; text: string }).text).join("\n")
      : undefined;
  } catch (err) {
    console.warn("Web search failed:", err);
    return undefined;
  }
}

// ---------------------------------------------------------------------------
// POST handler
// ---------------------------------------------------------------------------

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const {
      messages,
      docIds,
      webSearch = false,
      provider = "anthropic",
      apiKey: clientApiKey = "",
      ollamaModel = "llama3",
      ollamaBaseUrl = "http://localhost:11434",
    }: {
      messages: ChatMessage[];
      docIds?: string[];
      webSearch?: boolean;
      provider?: ProviderId;
      apiKey?: string;
      ollamaModel?: string;
      ollamaBaseUrl?: string;
    } = body;

    // Resolve API key: client-supplied takes precedence, then env vars
    const resolvedApiKey =
      clientApiKey ||
      (provider === "anthropic"
        ? process.env.ANTHROPIC_API_KEY ?? ""
        : provider === "openai"
        ? process.env.OPENAI_API_KEY ?? ""
        : "");

    if (!messages || messages.length === 0) {
      return NextResponse.json({ error: "No messages provided" }, { status: 400 });
    }

    const latestUserMessage = messages[messages.length - 1];
    if (latestUserMessage.role !== "user") {
      return NextResponse.json({ error: "Last message must be from user" }, { status: 400 });
    }

    // Validate that cloud providers have a key
    if ((provider === "anthropic" || provider === "openai") && !resolvedApiKey) {
      return NextResponse.json(
        { error: `No API key provided for ${provider}. Set one in Settings.` },
        { status: 400 }
      );
    }

    const query = latestUserMessage.content;

    // 1. Retrieve relevant chunks (RAG)
    const relevantChunks = retrieveChunks(query, {
      topK: 6,
      docIds: docIds && docIds.length > 0 ? docIds : undefined,
    });

    // 2. Build document context
    const context = buildContext(relevantChunks);

    // 3. Optional web search (Anthropic only)
    let webResults: string | undefined;
    if (webSearch && provider === "anthropic" && resolvedApiKey) {
      webResults = await fetchWebResults(query, resolvedApiKey);
    }

    // 4. Build system prompt
    const systemPrompt = buildSystemPrompt(context, webResults);

    // 5. Stream response using the selected provider
    const encoder = new TextEncoder();

    const readable = new ReadableStream({
      async start(controller) {
        const enqueue = (obj: object) =>
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(obj)}\n\n`));

        // Send retrieved sources as first event
        enqueue({
          type: "sources",
          sources: relevantChunks.map((c) => ({
            docName: c.docName,
            index: c.index,
            score: c.score,
            preview: c.text.slice(0, 120) + "...",
          })),
        });

        const onToken = (text: string) => enqueue({ type: "text", text });

        if (provider === "anthropic") {
          await streamAnthropic(resolvedApiKey, systemPrompt, messages, onToken);
        } else if (provider === "openai") {
          await streamOpenAI(resolvedApiKey, systemPrompt, messages, onToken);
        } else {
          await streamOllama(ollamaBaseUrl, ollamaModel, systemPrompt, messages, onToken);
        }

        enqueue({ type: "done" });
        controller.close();
      },
    });

    return new Response(readable, {
      headers: {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache",
        Connection: "keep-alive",
      },
    });
  } catch (err) {
    console.error("Chat error:", err);
    return NextResponse.json(
      { error: "Failed to process chat request." },
      { status: 500 }
    );
  }
}

// GET: list documents
export async function GET() {
  const { getDocuments } = await import("@/app/lib/store");
  return NextResponse.json({ documents: getDocuments() });
}
