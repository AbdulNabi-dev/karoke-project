"use client";

import { useRef, useState } from "react";
import { FileText, Plus, Save, Timer, Trash2, Upload } from "lucide-react";
import type { LyricLine } from "@/lib/types";

interface LyricsEditorProps {
  initialLines: LyricLine[];
  language: string;
  currentTimeMs: number;
  onSave: (language: string, lines: LyricLine[]) => Promise<void>;
  onImport: (content: string, format: "auto" | "lrc" | "json", language: string) => Promise<void>;
  onSeekMs: (ms: number) => void;
}

function redistributeWords(line: LyricLine): LyricLine {
  const tokens = line.text.trim().split(/\s+/).filter(Boolean);
  if (!tokens.length) return { ...line, words: [] };
  const span = Math.max(150, line.end_ms - line.start_ms);
  const step = span / tokens.length;
  return {
    ...line,
    words: tokens.map((word, idx) => ({
      word_index: idx,
      word,
      start_ms: Math.round(line.start_ms + idx * step),
      end_ms: Math.round(line.start_ms + (idx + 1) * step),
      confidence: null,
    })),
  };
}

export function LyricsEditor({
  initialLines,
  language: initialLang,
  currentTimeMs,
  onSave,
  onImport,
  onSeekMs,
}: LyricsEditorProps) {
  const [lines, setLines] = useState<LyricLine[]>(initialLines);
  const [language, setLanguage] = useState(initialLang || "en");
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [tapIdx, setTapIdx] = useState(0);

  const [showImport, setShowImport] = useState(false);
  const [importText, setImportText] = useState("");
  const [importFormat, setImportFormat] = useState<"auto" | "lrc" | "json">("auto");
  const [importing, setImporting] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const updateLine = (idx: number, patch: Partial<LyricLine>, recomputeWords = false) => {
    setLines((prev) =>
      prev.map((line, i) => {
        if (i !== idx) return line;
        const merged = { ...line, ...patch };
        return recomputeWords ? redistributeWords(merged) : merged;
      }),
    );
  };

  const addLine = () => {
    const start = Math.round(currentTimeMs);
    const end = start + 3000;
    const next: LyricLine = redistributeWords({
      line_index: lines.length,
      text: "New lyric line",
      start_ms: start,
      end_ms: end,
      words: [],
    });
    setLines((prev) => [...prev, next]);
  };

  const removeLine = (idx: number) => {
    setLines((prev) =>
      prev.filter((_, i) => i !== idx).map((line, i) => ({ ...line, line_index: i })),
    );
  };

  const handleTapSync = () => {
    if (!lines.length || tapIdx >= lines.length) return;
    const nowMs = Math.round(currentTimeMs);
    setLines((prev) => {
      const copy = [...prev];
      const curr = { ...copy[tapIdx], start_ms: nowMs };
      if (curr.end_ms <= curr.start_ms) curr.end_ms = curr.start_ms + 2500;
      copy[tapIdx] = redistributeWords(curr);
      if (tapIdx > 0) {
        const prevLine = { ...copy[tapIdx - 1] };
        if (nowMs > prevLine.start_ms + 200) {
          prevLine.end_ms = nowMs;
          copy[tapIdx - 1] = redistributeWords(prevLine);
        }
      }
      return copy;
    });
    setTapIdx((prev) => Math.min(lines.length, prev + 1));
  };

  const handleSave = async () => {
    setSaving(true);
    setSavedNotice(false);
    try {
      const normalized = lines.map((line, idx) => ({
        ...line,
        line_index: idx,
        end_ms: Math.max(line.start_ms, line.end_ms),
      }));
      await onSave(language, normalized);
      setSavedNotice(true);
      setTimeout(() => setSavedNotice(false), 2500);
    } finally {
      setSaving(false);
    }
  };

  const handleImportSubmit = async () => {
    if (!importText.trim()) return;
    setImporting(true);
    setImportError(null);
    try {
      await onImport(importText, importFormat, language);
      setShowImport(false);
      setImportText("");
    } catch (err: unknown) {
      setImportError(err instanceof Error ? err.message : "Failed to import lyrics");
    } finally {
      setImporting(false);
    }
  };

  const handleImportFile = async (file: File) => {
    const content = await file.text();
    setImportText(content);
    setShowImport(true);
    if (file.name.toLowerCase().endsWith(".json")) setImportFormat("json");
    else if (file.name.toLowerCase().endsWith(".lrc")) setImportFormat("lrc");
    else setImportFormat("auto");
  };

  return (
    <div className="space-y-4 rounded-2xl border border-stage-border bg-stage-card p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-sm font-medium text-zinc-200">Timestamped Lyrics Editor</h3>
          <input
            value={language}
            onChange={(e) => setLanguage(e.target.value)}
            className="w-16 rounded-md border border-stage-border bg-stage-surface px-2 py-1 text-xs text-zinc-200"
            title="Language code"
          />
          <button
            type="button"
            onClick={handleTapSync}
            disabled={!lines.length || tapIdx >= lines.length}
            className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-500/40 bg-cyan-500/10 px-3 py-1.5 text-xs font-medium text-cyan-200 hover:bg-cyan-500/20 disabled:opacity-40"
          >
            <Timer className="h-3.5 w-3.5" />
            Tap-to-Sync Line {Math.min(tapIdx + 1, Math.max(1, lines.length))}
          </button>
          <button
            type="button"
            onClick={() => setTapIdx(0)}
            className="rounded-lg border border-stage-border px-2 py-1.5 text-xs text-zinc-400 hover:text-white"
          >
            Reset Tap
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={fileInputRef}
            type="file"
            accept=".lrc,.txt,.json"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void handleImportFile(file);
              e.target.value = "";
            }}
          />
          <button
            type="button"
            onClick={() => setShowImport((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-1.5 text-xs font-medium text-emerald-200 hover:bg-emerald-500/20"
          >
            <FileText className="h-3.5 w-3.5" /> Import LRC / JSON
          </button>
          <button
            type="button"
            onClick={addLine}
            className="inline-flex items-center gap-1 rounded-lg border border-stage-border bg-stage-surface px-3 py-1.5 text-xs text-zinc-200 hover:border-zinc-500"
          >
            <Plus className="h-3.5 w-3.5" /> Add Line
          </button>
          <button
            type="button"
            onClick={() => void handleSave()}
            disabled={saving}
            className="inline-flex items-center gap-1.5 rounded-lg bg-stage-accent px-3.5 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-cyan-300 disabled:opacity-50"
          >
            <Save className="h-3.5 w-3.5" />
            {saving ? "Saving..." : savedNotice ? "Saved!" : "Save & Sync"}
          </button>
        </div>
      </div>

      {showImport && (
        <div className="space-y-3 rounded-xl border border-emerald-500/30 bg-stage-surface p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-medium text-emerald-200">
              Paste or load user-supplied LRC, Enhanced word-timed LRC, or JSON lyrics
            </p>
            <div className="flex items-center gap-2">
              <select
                value={importFormat}
                onChange={(e) => setImportFormat(e.target.value as "auto" | "lrc" | "json")}
                className="rounded border border-stage-border bg-stage-bg px-2 py-1 text-xs text-zinc-200"
              >
                <option value="auto">Auto-detect</option>
                <option value="lrc">LRC / Enhanced LRC</option>
                <option value="json">JSON</option>
              </select>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1 rounded border border-stage-border bg-stage-card px-2.5 py-1 text-xs text-zinc-200 hover:border-emerald-400"
              >
                <Upload className="h-3 w-3" /> Load File
              </button>
            </div>
          </div>

          <textarea
            rows={6}
            value={importText}
            onChange={(e) => setImportText(e.target.value)}
            placeholder={`[00:12.00]<00:12.00>First <00:12.60>sung <00:13.20>line\n[00:16.50]Second line with automatic word spacing`}
            className="w-full rounded-lg border border-stage-border bg-stage-bg p-3 font-mono text-xs text-zinc-100 outline-none focus:border-emerald-400"
          />

          {importError && <p className="text-xs text-rose-300">{importError}</p>}

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowImport(false)}
              className="rounded-lg border border-stage-border px-3 py-1.5 text-xs text-zinc-400 hover:text-white"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={importing || !importText.trim()}
              onClick={() => void handleImportSubmit()}
              className="rounded-lg bg-emerald-400 px-3.5 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-emerald-300 disabled:opacity-40"
            >
              {importing ? "Importing..." : "Import & Push to Mobile"}
            </button>
          </div>
        </div>
      )}

      <div className="max-h-[380px] space-y-2 overflow-y-auto pr-1">
        {lines.map((line, idx) => (
          <div
            key={idx}
            className={`grid grid-cols-1 gap-2 rounded-xl border p-3 sm:grid-cols-12 sm:items-center ${
              idx === tapIdx ? "border-stage-accent/60 bg-cyan-500/5" : "border-stage-border bg-stage-surface"
            }`}
          >
            <input
              value={line.text}
              onChange={(e) => updateLine(idx, { text: e.target.value }, true)}
              className="rounded-lg border border-stage-border bg-stage-bg px-2.5 py-1.5 text-sm text-white outline-none focus:border-stage-accent sm:col-span-6"
            />
            <div className="flex items-center gap-1.5 sm:col-span-2">
              <span className="text-[10px] text-zinc-500">IN</span>
              <input
                type="number"
                step={50}
                value={Math.round(line.start_ms)}
                onChange={(e) => updateLine(idx, { start_ms: Number(e.target.value) || 0 }, true)}
                className="w-full rounded border border-stage-border bg-stage-bg px-2 py-1 text-xs text-zinc-200"
              />
            </div>
            <div className="flex items-center gap-1.5 sm:col-span-2">
              <span className="text-[10px] text-zinc-500">OUT</span>
              <input
                type="number"
                step={50}
                value={Math.round(line.end_ms)}
                onChange={(e) => updateLine(idx, { end_ms: Number(e.target.value) || 0 }, true)}
                className="w-full rounded border border-stage-border bg-stage-bg px-2 py-1 text-xs text-zinc-200"
              />
            </div>
            <div className="flex items-center justify-end gap-1 sm:col-span-2">
              <button
                type="button"
                onClick={() => onSeekMs(line.start_ms)}
                className="rounded border border-stage-border px-2 py-1 text-[11px] text-zinc-300 hover:border-stage-accent"
              >
                Seek
              </button>
              <button
                type="button"
                onClick={() => removeLine(idx)}
                className="rounded p-1 text-zinc-400 hover:text-rose-300"
                aria-label="Delete lyric line"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        ))}
        {!lines.length && (
          <p className="py-8 text-center text-xs text-zinc-500">
            Click &ldquo;Import LRC / JSON&rdquo; to load timestamped lyrics, or &ldquo;Add Line&rdquo; to time them
            manually with Tap-to-Sync.
          </p>
        )}
      </div>
    </div>
  );
}
