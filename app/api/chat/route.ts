// app/api/chat/route.ts
import { NextRequest, NextResponse } from "next/server";
import Anthropic from "@anthropic-ai/sdk";
import { retrieveChunks, buildContext, buildSystemPrompt } from "@/app/lib/retrieval";

export const runtime = "nodejs";
export const maxDuration = 60;

const anthropic = new Anthropic({
  apiKey: process.env.ANTHROPIC_API_KEY,
});

export interface ChatMessage {
  role: "user" | "assistant";
  content: string;
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const {
      messages,
      docIds,
      webSearch = false,
    }: {
      messages: ChatMessage[];
      docIds?: string[];
      webSearch?: boolean;
    } = body;

    if (!messages || messages.length === 0) {
      return NextResponse.json({ error: "No messages provided" }, { status: 400 });
    }

    const latestUserMessage = messages[messages.length - 1];
    if (latestUserMessage.role !== "user") {
      return NextResponse.json({ error: "Last message must be from user" }, { status: 400 });
    }

    const query = latestUserMessage.content;

    // 1. Retrieve relevant chunks (RAG)
    const relevantChunks = retrieveChunks(query, {
      topK: 6,
      docIds: docIds && docIds.length > 0 ? docIds : undefined,
    });

    // 2. Build document context
    const context = buildContext(relevantChunks);

    // 3. Optional web search via Claude's web search tool
    let webResults: string | undefined;
    if (webSearch) {
      try {
        const searchResponse = await anthropic.messages.create({
          model: "claude-sonnet-4-20250514",
          max_tokens: 1024,
          tools: [{ type: "web_search_20250305" as "web_search_20250305", name: "web_search" }],
          messages: [
            {
              role: "user",
              content: `Search the web for information about: ${query}\n\nReturn a brief summary of what you find.`,
            },
          ],
        });

        const textBlocks = searchResponse.content.filter((b) => b.type === "text");
        if (textBlocks.length > 0) {
          webResults = textBlocks.map((b) => (b as { type: "text"; text: string }).text).join("\n");
        }
      } catch (err) {
        console.warn("Web search failed:", err);
        // Continue without web results
      }
    }

    // 4. Build system prompt with context
    const systemPrompt = buildSystemPrompt(context, webResults);

    // 5. Stream response from Claude
    const stream = await anthropic.messages.stream({
      model: "claude-sonnet-4-20250514",
      max_tokens: 2048,
      system: systemPrompt,
      messages: messages.map((m) => ({
        role: m.role,
        content: m.content,
      })),
    });

    // 6. Return as a streaming response
    const encoder = new TextEncoder();

    const readable = new ReadableStream({
      async start(controller) {
        // Send retrieved sources as first event
        const sourcesEvent = `data: ${JSON.stringify({
          type: "sources",
          sources: relevantChunks.map((c) => ({
            docName: c.docName,
            index: c.index,
            score: c.score,
            preview: c.text.slice(0, 120) + "...",
          })),
        })}\n\n`;
        controller.enqueue(encoder.encode(sourcesEvent));

        // Stream text tokens
        for await (const event of stream) {
          if (
            event.type === "content_block_delta" &&
            event.delta.type === "text_delta"
          ) {
            const textEvent = `data: ${JSON.stringify({
              type: "text",
              text: event.delta.text,
            })}\n\n`;
            controller.enqueue(encoder.encode(textEvent));
          }
        }

        controller.enqueue(encoder.encode(`data: ${JSON.stringify({ type: "done" })}\n\n`));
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
