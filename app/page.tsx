"use client";

import { useState, useRef, useEffect, useCallback } from "react";
import ReactMarkdown from "react-markdown";
import SettingsPanel from "@/app/components/SettingsPanel";
import { ProviderConfig, loadProviderConfig, PROVIDERS } from "@/app/lib/providers";

interface Document {
  id: string;
  name: string;
  type: string;
  uploadedAt: string;
  chunkCount: number;
  preview: string;
}

interface Source {
  docName: string;
  index: number;
  score: number;
  pages?: number[];
  preview: string;
}

interface Message {
  id: string;
  role: "user" | "assistant";
  content: string;
  sources?: Source[];
  isStreaming?: boolean;
  webSearchAuto?: boolean;
}

interface Toast {
  id: string;
  message: string;
  type: "success" | "error";
}

function getFileExt(name: string): string {
  return name.split(".").pop()?.toUpperCase().slice(0, 4) ?? "DOC";
}

function formatDate(dateStr: string): string {
  const d = new Date(dateStr);
  return d.toLocaleDateString("en", { month: "short", day: "numeric" });
}

export default function Home() {
  const [documents, setDocuments] = useState<Document[]>([]);
  const [activeDocIds, setActiveDocIds] = useState<string[]>([]);
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [streaming, setStreaming] = useState(false);
  const [webSearch, setWebSearch] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [showSettings, setShowSettings] = useState(false);
  const [providerConfig, setProviderConfig] = useState<ProviderConfig>(loadProviderConfig);

  const chatEndRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    fetchDocuments();
  }, []);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  async function fetchDocuments() {
    try {
      const res = await fetch("/api/documents");
      const data = await res.json();
      setDocuments(data.documents ?? []);
    } catch {
      // ignore
    }
  }

  function showToast(message: string, type: "success" | "error") {
    const id = crypto.randomUUID();
    setToasts((prev) => [...prev, { id, message, type }]);
    setTimeout(() => setToasts((prev) => prev.filter((t) => t.id !== id)), 3500);
  }

  async function handleUpload(file: File) {
    if (uploading) return;
    setUploading(true);
    setUploadProgress(20);

    const formData = new FormData();
    formData.append("file", file);
    // Send client API key so the server can generate embeddings at index time
    if (providerConfig.provider === "openai" && providerConfig.apiKey) {
      formData.append("openaiApiKey", providerConfig.apiKey);
    }

    try {
      setUploadProgress(50);
      const res = await fetch("/api/upload", {
        method: "POST",
        body: formData,
      });

      setUploadProgress(90);
      const data = await res.json();

      if (!res.ok) {
        showToast(data.error ?? "Upload failed", "error");
        return;
      }

      showToast(`"${file.name}" uploaded — ${data.chunkCount} sections indexed`, "success");
      await fetchDocuments();

      // Auto-select newly uploaded doc
      setActiveDocIds((prev) => [...new Set([...prev, data.docId])]);
    } catch {
      showToast("Upload failed. Check your connection.", "error");
    } finally {
      setUploading(false);
      setUploadProgress(0);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (file) handleUpload(file);
  }

  function handleDrop(e: React.DragEvent) {
    e.preventDefault();
    setDragOver(false);
    const file = e.dataTransfer.files?.[0];
    if (file) handleUpload(file);
  }

  async function deleteDocument(id: string) {
    await fetch(`/api/documents?id=${id}`, { method: "DELETE" });
    setDocuments((prev) => prev.filter((d) => d.id !== id));
    setActiveDocIds((prev) => prev.filter((did) => did !== id));
    showToast("Document removed", "success");
  }

  function toggleDocActive(id: string) {
    setActiveDocIds((prev) =>
      prev.includes(id) ? prev.filter((d) => d !== id) : [...prev, id]
    );
  }

  async function sendMessage(text?: string) {
    const content = (text ?? input).trim();
    if (!content || streaming) return;

    if (documents.length === 0) {
      showToast("Upload a document first to ask questions", "error");
      return;
    }

    const userMsg: Message = {
      id: crypto.randomUUID(),
      role: "user",
      content,
    };

    const assistantMsgId = crypto.randomUUID();
    const assistantMsg: Message = {
      id: assistantMsgId,
      role: "assistant",
      content: "",
      sources: [],
      isStreaming: true,
    };

    setMessages((prev) => [...prev, userMsg, assistantMsg]);
    setInput("");
    setStreaming(true);

    if (textareaRef.current) {
      textareaRef.current.style.height = "48px";
    }

    try {
      const allMessages = [
        ...messages.map((m) => ({ role: m.role, content: m.content })),
        { role: "user" as const, content },
      ];

      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          messages: allMessages,
          docIds: activeDocIds.length > 0 ? activeDocIds : undefined,
          webSearch,
          provider: providerConfig.provider,
          apiKey: providerConfig.apiKey,
          ollamaModel: providerConfig.ollamaModel,
          ollamaBaseUrl: providerConfig.ollamaBaseUrl,
        }),
      });

      if (!res.ok || !res.body) {
        throw new Error("Chat request failed");
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n\n");
        buffer = lines.pop() ?? "";

        for (const line of lines) {
          if (!line.startsWith("data: ")) continue;
          try {
            const event = JSON.parse(line.slice(6));

            if (event.type === "sources") {
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantMsgId
                    ? { ...m, sources: event.sources, webSearchAuto: event.webSearchAuto }
                    : m
                )
              );
            } else if (event.type === "text") {
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantMsgId
                    ? { ...m, content: m.content + event.text }
                    : m
                )
              );
            } else if (event.type === "done") {
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantMsgId ? { ...m, isStreaming: false } : m
                )
              );
            }
          } catch {
            // skip malformed events
          }
        }
      }
    } catch {
      setMessages((prev) =>
        prev.map((m) =>
          m.id === assistantMsgId
            ? {
                ...m,
                content: "Something went wrong. Please check your API key and try again.",
                isStreaming: false,
              }
            : m
        )
      );
      showToast("Request failed", "error");
    } finally {
      setStreaming(false);
    }
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      sendMessage();
    }
  }

  function autoResize(e: React.ChangeEvent<HTMLTextAreaElement>) {
    setInput(e.target.value);
    const el = e.target;
    el.style.height = "48px";
    el.style.height = Math.min(el.scrollHeight, 160) + "px";
  }

  const hintQuestions = [
    "Summarise the key points",
    "What are the main conclusions?",
    "List any dates or deadlines",
    "What risks are mentioned?",
    "Compare with current research",
  ];

  const hasMessages = messages.length > 0;

  return (
    <div className="app">
      {/* Header */}
      <header className="header">
        <div className="header-logo">
          Doc<span>Mind</span>
        </div>
        <div className="header-divider" />
        <div className="header-subtitle">Document Intelligence</div>
        <div className="header-actions">
          {documents.length > 0 && (
            <span className="badge badge-green">
              {documents.length} doc{documents.length !== 1 ? "s" : ""} loaded
            </span>
          )}
          <button
            className="settings-trigger"
            onClick={() => setShowSettings(true)}
            title="LLM Provider settings"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" width="16" height="16" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="12" r="3"/>
              <path d="M19.4 15a1.65 1.65 0 00.33 1.82l.06.06a2 2 0 010 2.83 2 2 0 01-2.83 0l-.06-.06a1.65 1.65 0 00-1.82-.33 1.65 1.65 0 00-1 1.51V21a2 2 0 01-4 0v-.09A1.65 1.65 0 009 19.4a1.65 1.65 0 00-1.82.33l-.06.06a2 2 0 01-2.83-2.83l.06-.06A1.65 1.65 0 004.68 15a1.65 1.65 0 00-1.51-1H3a2 2 0 010-4h.09A1.65 1.65 0 004.6 9a1.65 1.65 0 00-.33-1.82l-.06-.06a2 2 0 012.83-2.83l.06.06A1.65 1.65 0 009 4.68a1.65 1.65 0 001-1.51V3a2 2 0 014 0v.09a1.65 1.65 0 001 1.51 1.65 1.65 0 001.82-.33l.06-.06a2 2 0 012.83 2.83l-.06.06A1.65 1.65 0 0019.4 9a1.65 1.65 0 001.51 1H21a2 2 0 010 4h-.09a1.65 1.65 0 00-1.51 1z"/>
            </svg>
            <span className="settings-trigger-label">
              {PROVIDERS.find(p => p.id === providerConfig.provider)?.label.split(" ")[0] ?? "Settings"}
            </span>
          </button>
        </div>
      </header>

      {/* Sidebar */}
      <aside className="sidebar">
        {/* Upload */}
        <div className="sidebar-section">
          <div className="sidebar-label">Upload Document</div>
          <div
            className={`upload-zone ${dragOver ? "drag-over" : ""}`}
            onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
            onDragLeave={() => setDragOver(false)}
            onDrop={handleDrop}
          >
            <input
              type="file"
              ref={fileInputRef}
              accept=".pdf,.docx,.txt,.md"
              onChange={handleFileChange}
              disabled={uploading}
            />
            <svg className="upload-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
              <path d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1M12 12V4m0 0l-3 3m3-3l3 3" strokeLinecap="round" strokeLinejoin="round"/>
            </svg>
            <div className="upload-text">
              {uploading ? "Uploading…" : "Drop a file or click to browse"}
            </div>
            <div className="upload-types">PDF · DOCX · TXT · MD</div>
            {uploading && (
              <div className="upload-progress">
                <div className="upload-progress-bar" style={{ width: `${uploadProgress}%` }} />
              </div>
            )}
          </div>
        </div>

        {/* Document list */}
        <div className="sidebar-section" style={{ paddingBottom: 8 }}>
          <div className="sidebar-label">
            Documents
            {activeDocIds.length > 0 && (
              <span style={{ marginLeft: 6, color: "var(--accent)", fontFamily: "var(--font-mono)" }}>
                · {activeDocIds.length} active
              </span>
            )}
          </div>
        </div>

        <div className="doc-list">
          {documents.length === 0 ? (
            <div className="empty-docs">
              No documents yet.<br />Upload one to start asking questions.
            </div>
          ) : (
            documents.map((doc) => (
              <div
                key={doc.id}
                className={`doc-item ${activeDocIds.includes(doc.id) ? "active" : ""}`}
                onClick={() => toggleDocActive(doc.id)}
              >
                <div className="doc-icon">{getFileExt(doc.name)}</div>
                <div className="doc-info">
                  <div className="doc-name" title={doc.name}>{doc.name}</div>
                  <div className="doc-meta">
                    {doc.chunkCount} sections · {formatDate(doc.uploadedAt)}
                  </div>
                </div>
                <button
                  className="doc-delete"
                  onClick={(e) => { e.stopPropagation(); deleteDocument(doc.id); }}
                  title="Remove document"
                >
                  ×
                </button>
              </div>
            ))
          )}
        </div>
      </aside>

      {/* Main chat area */}
      <main className="main">
        <div className="chat-area">
          {!hasMessages ? (
            <div className="welcome">
              <div className="welcome-title">
                Ask anything about your <em>documents</em>
              </div>
              <div className="welcome-sub">
                Upload PDFs, Word docs, or text files. DocMind reads them, finds the relevant parts, and answers with citations.
              </div>
              <div className="welcome-hints">
                {hintQuestions.map((q) => (
                  <button
                    key={q}
                    className="hint-pill"
                    onClick={() => sendMessage(q)}
                    disabled={documents.length === 0}
                  >
                    {q}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((msg) => (
              <div key={msg.id} className={`message ${msg.role}`}>
                {/* Sources (for assistant messages) */}
                {msg.role === "assistant" && msg.sources && msg.sources.length > 0 && (
                  <div className="sources">
                    {msg.sources.map((s, i) => {
                      const loc =
                        s.pages && s.pages.length > 0
                          ? `p. ${s.pages[0]}${s.pages.length > 1 ? `\u2013${s.pages[s.pages.length - 1]}` : ""}`
                          : `\u00a7${s.index + 1}`;
                      return (
                        <span key={i} className="source-chip" title={s.preview}>
                          {s.docName} · {loc}
                        </span>
                      );
                    })}
                    {msg.webSearchAuto && (
                      <span className="source-chip" style={{ opacity: 0.65 }} title="Web search was triggered automatically">
                        🔍 Web (auto)
                      </span>
                    )}
                  </div>
                )}

                {/* Message bubble */}
                {msg.role === "assistant" && msg.isStreaming && msg.content === "" ? (
                  <div className="typing">
                    <div className="typing-dot" />
                    <div className="typing-dot" />
                    <div className="typing-dot" />
                  </div>
                ) : (
                  <div className="message-bubble">
                    {msg.role === "assistant" ? (
                      <ReactMarkdown>{msg.content}</ReactMarkdown>
                    ) : (
                      msg.content
                    )}
                    {msg.isStreaming && (
                      <span style={{ display: "inline-block", width: 8, height: 14, background: "var(--accent)", borderRadius: 1, marginLeft: 2, animation: "bounce 0.8s ease infinite", verticalAlign: "text-bottom" }} />
                    )}
                  </div>
                )}
              </div>
            ))
          )}
          <div ref={chatEndRef} />
        </div>

        {/* Input bar */}
        <div className="input-bar">
          {documents.length === 0 && (
            <div className="no-docs-warning">
              ↑ Upload a document in the sidebar to start chatting
            </div>
          )}

          <div className="input-options">
            {activeDocIds.length > 0 && (
              <button
                className={`option-toggle ${activeDocIds.length === documents.length ? "active" : ""}`}
                onClick={() =>
                  setActiveDocIds(
                    activeDocIds.length === documents.length
                      ? []
                      : documents.map((d) => d.id)
                  )
                }
              >
                <span className="option-dot" />
                All docs ({documents.length})
              </button>
            )}
            <button
              className={`option-toggle ${webSearch ? "active" : ""}`}
              onClick={() => setWebSearch((v) => !v)}
            >
              <span className="option-dot" />
              Web cross-check
            </button>
            {messages.length > 0 && (
              <button
                className="option-toggle"
                onClick={() => setMessages([])}
                style={{ marginLeft: "auto" }}
              >
                Clear chat
              </button>
            )}
          </div>

          <div className="input-row">
            <textarea
              ref={textareaRef}
              className="input-field"
              value={input}
              onChange={autoResize}
              onKeyDown={handleKeyDown}
              placeholder={
                documents.length === 0
                  ? "Upload a document to begin…"
                  : "Ask a question about your documents… (Enter to send)"
              }
              disabled={streaming || documents.length === 0}
              rows={1}
            />
            <button
              className="send-btn"
              onClick={() => sendMessage()}
              disabled={streaming || !input.trim() || documents.length === 0}
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M22 2L11 13M22 2L15 22l-4-9-9-4 20-7z" />
              </svg>
            </button>
          </div>
        </div>
      </main>

      {/* Toasts */}
      {toasts.map((toast) => (
        <div key={toast.id} className={`toast toast-${toast.type}`}>
          {toast.message}
        </div>
      ))}

      {/* Settings panel */}
      {showSettings && (
        <SettingsPanel
          onClose={() => setShowSettings(false)}
          onSave={(cfg) => setProviderConfig(cfg)}
        />
      )}
    </div>
  );
}
