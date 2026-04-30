"use client";

import { useState, useEffect, useRef } from "react";
import {
  ProviderConfig,
  ProviderMeta,
  PROVIDERS,
  ProviderId,
  loadProviderConfig,
  saveProviderConfig,
} from "@/app/lib/providers";

interface Props {
  onClose: () => void;
  onSave: (cfg: ProviderConfig) => void;
}

export default function SettingsPanel({ onClose, onSave }: Props) {
  const [cfg, setCfg] = useState<ProviderConfig>(loadProviderConfig);
  const [showKey, setShowKey] = useState(false);
  const [saved, setSaved] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);

  // Close on Escape
  useEffect(() => {
    function handleKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [onClose]);

  // Close on backdrop click
  function handleBackdrop(e: React.MouseEvent) {
    if (panelRef.current && !panelRef.current.contains(e.target as Node)) {
      onClose();
    }
  }

  function selectProvider(id: ProviderId) {
    setCfg((prev) => ({ ...prev, provider: id }));
    setSaved(false);
  }

  function handleSave() {
    saveProviderConfig(cfg);
    onSave(cfg);
    setSaved(true);
    setTimeout(() => {
      setSaved(false);
      onClose();
    }, 800);
  }

  const activeMeta = PROVIDERS.find((p) => p.id === cfg.provider)!;

  return (
    <div className="settings-backdrop" onClick={handleBackdrop}>
      <div className="settings-panel" ref={panelRef}>
        {/* Header */}
        <div className="settings-header">
          <div className="settings-title">LLM Provider</div>
          <button className="settings-close" onClick={onClose} aria-label="Close">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" width="16" height="16">
              <path d="M18 6L6 18M6 6l12 12" />
            </svg>
          </button>
        </div>

        <div className="settings-body">
          {/* Provider picker */}
          <div className="settings-section-label">Choose provider</div>
          <div className="provider-list">
            {PROVIDERS.map((meta: ProviderMeta) => (
              <button
                key={meta.id}
                className={`provider-option ${cfg.provider === meta.id ? "selected" : ""}`}
                onClick={() => selectProvider(meta.id)}
              >
                <div className="provider-option-left">
                  <ProviderIcon id={meta.id} />
                  <div>
                    <div className="provider-option-name">{meta.label}</div>
                    <div className="provider-option-desc">{meta.description}</div>
                  </div>
                </div>
                <span className={`provider-badge provider-badge-${meta.badgeColor}`}>
                  {meta.badge}
                </span>
              </button>
            ))}
          </div>

          {/* Dynamic fields based on selected provider */}
          {activeMeta.requiresKey && (
            <div className="settings-field">
              <label className="settings-label">{activeMeta.keyLabel}</label>
              <div className="settings-input-wrap">
                <input
                  className="settings-input"
                  type={showKey ? "text" : "password"}
                  value={cfg.apiKey}
                  onChange={(e) => {
                    setCfg((prev) => ({ ...prev, apiKey: e.target.value }));
                    setSaved(false);
                  }}
                  placeholder={activeMeta.keyPlaceholder}
                  autoComplete="off"
                  spellCheck={false}
                />
                <button
                  className="settings-eye"
                  onClick={() => setShowKey((v) => !v)}
                  type="button"
                  aria-label={showKey ? "Hide key" : "Show key"}
                >
                  {showKey ? <EyeOffIcon /> : <EyeIcon />}
                </button>
              </div>
              <div className="settings-hint">
                Your key is stored only in your browser's Local Storage — never sent to any server other than the chosen provider.
              </div>
            </div>
          )}

          {cfg.provider === "ollama" && (
            <>
              <div className="settings-field">
                <label className="settings-label">Base URL</label>
                <input
                  className="settings-input"
                  type="text"
                  value={cfg.ollamaBaseUrl}
                  onChange={(e) => {
                    setCfg((prev) => ({ ...prev, ollamaBaseUrl: e.target.value }));
                    setSaved(false);
                  }}
                  placeholder="http://localhost:11434"
                />
              </div>
              <div className="settings-field">
                <label className="settings-label">Model name</label>
                <input
                  className="settings-input"
                  type="text"
                  value={cfg.ollamaModel}
                  onChange={(e) => {
                    setCfg((prev) => ({ ...prev, ollamaModel: e.target.value }));
                    setSaved(false);
                  }}
                  placeholder="llama3"
                />
                <div className="settings-hint">
                  Must be pulled in Ollama first: <code>ollama pull {cfg.ollamaModel || "llama3"}</code>
                </div>
              </div>
            </>
          )}
        </div>

        {/* Footer */}
        <div className="settings-footer">
          <button className="settings-cancel" onClick={onClose}>Cancel</button>
          <button className="settings-save" onClick={handleSave}>
            {saved ? "✓ Saved" : "Save"}
          </button>
        </div>
      </div>
    </div>
  );
}

// --- Small inline SVG icons ---

function ProviderIcon({ id }: { id: ProviderId }) {
  if (id === "anthropic") {
    return (
      <svg className="provider-icon" viewBox="0 0 32 32" fill="none">
        <rect width="32" height="32" rx="8" fill="#c8a96e" fillOpacity="0.15"/>
        <text x="16" y="21" textAnchor="middle" fontSize="14" fill="#c8a96e" fontFamily="serif" fontWeight="bold">A</text>
      </svg>
    );
  }
  if (id === "openai") {
    return (
      <svg className="provider-icon" viewBox="0 0 32 32" fill="none">
        <rect width="32" height="32" rx="8" fill="#74b9ff" fillOpacity="0.15"/>
        <text x="16" y="21" textAnchor="middle" fontSize="13" fill="#74b9ff" fontFamily="sans-serif" fontWeight="bold">⊙</text>
      </svg>
    );
  }
  // ollama
  return (
    <svg className="provider-icon" viewBox="0 0 32 32" fill="none">
      <rect width="32" height="32" rx="8" fill="#5a9e7a" fillOpacity="0.15"/>
      <text x="16" y="21" textAnchor="middle" fontSize="13" fill="#5a9e7a" fontFamily="sans-serif">⬡</text>
    </svg>
  );
}

function EyeIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" width="15" height="15" strokeLinecap="round" strokeLinejoin="round">
      <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/>
      <circle cx="12" cy="12" r="3"/>
    </svg>
  );
}

function EyeOffIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" width="15" height="15" strokeLinecap="round" strokeLinejoin="round">
      <path d="M17.94 17.94A10.07 10.07 0 0112 20c-7 0-11-8-11-8a18.45 18.45 0 015.06-5.94"/>
      <path d="M9.9 4.24A9.12 9.12 0 0112 4c7 0 11 8 11 8a18.5 18.5 0 01-2.16 3.19"/>
      <line x1="1" y1="1" x2="23" y2="23"/>
    </svg>
  );
}
