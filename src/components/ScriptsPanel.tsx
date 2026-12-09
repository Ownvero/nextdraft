"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  ArrowLeft,
  Check,
  Copy,
  FileText,
  Folder,
  FolderPlus,
  Plus,
  Trash2,
} from "lucide-react";
import { AgentAvatar } from "./AgentAvatar";
import type { ContentCard, SavedScript } from "@/lib/types";

export function extractScriptTitle(content: string, fallback: string): string {
  const lines = content
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  for (const line of lines.slice(0, 4)) {
    const headingMatch = line.match(
      /^#{1,4}\s*(?:script\s*[:\-]\s*)?(.+)$/i
    );
    if (headingMatch?.[1]) {
      return headingMatch[1].replace(/\*\*/g, "").trim().slice(0, 64);
    }
    const boldTitle = line.match(/^\*\*(?:script\s*[:\-]\s*)?([^*]+)\*\*$/i);
    if (boldTitle?.[1] && !/^\[/.test(boldTitle[1].trim())) {
      return boldTitle[1].trim().slice(0, 64);
    }
  }
  const firstClean = (lines[0] || "")
    .replace(/[#*\[\]]/g, "")
    .trim()
    .slice(0, 52);
  return firstClean || fallback || "Untitled Script";
}

export function normalizeCardScripts(card: ContentCard): SavedScript[] {
  if (Array.isArray(card.scripts)) {
    return card.scripts;
  }
  if (card.script?.trim()) {
    return [
      {
        id: `legacy-${card.id}`,
        title: extractScriptTitle(card.script, card.title),
        folder: "Main",
        content: card.script,
        createdAt: card.createdAt,
        updatedAt: card.updatedAt,
      },
    ];
  }
  return [];
}

interface ScriptsPanelProps {
  card: ContentCard;
  allCards: ContentCard[];
  activeFolder: string;
  onChangeActiveFolder: (folder: string) => void;
  working: boolean;
  onSaveScripts: (
    nextScripts: SavedScript[],
    nextFolders: string[],
    toastMsg?: string
  ) => Promise<void>;
  onMoveScriptToProject: (
    script: SavedScript,
    targetCardId: string
  ) => Promise<void>;
  onToast: (msg: string) => void;
}

export default function ScriptsPanel({
  card,
  allCards,
  activeFolder,
  onChangeActiveFolder,
  working,
  onSaveScripts,
  onMoveScriptToProject,
  onToast,
}: ScriptsPanelProps) {
  const scripts = useMemo(() => normalizeCardScripts(card), [card]);

  const folders = useMemo(() => {
    const set = new Set<string>(["Main"]);
    for (const f of card.scriptFolders || []) {
      if (f.trim()) set.add(f.trim());
    }
    for (const s of scripts) {
      if (s.folder?.trim()) set.add(s.folder.trim());
    }
    return Array.from(set);
  }, [card.scriptFolders, scripts]);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [titleDraft, setTitleDraft] = useState("");
  const [contentDraft, setContentDraft] = useState("");
  const [folderDraft, setFolderDraft] = useState("Main");
  const [dirty, setDirty] = useState(false);

  const [showNewFolder, setShowNewFolder] = useState(false);
  const [newFolderName, setNewFolderName] = useState("");
  const [moveNewFolderMode, setMoveNewFolderMode] = useState(false);
  const [moveNewFolderName, setMoveNewFolderName] = useState("");
  const [copied, setCopied] = useState(false);

  // Reset open script when switching projects
  useEffect(() => {
    setSelectedId(null);
    setDirty(false);
    setShowNewFolder(false);
    setMoveNewFolderMode(false);
  }, [card.id]);

  const selectedScript = useMemo(
    () => scripts.find((s) => s.id === selectedId) || null,
    [scripts, selectedId]
  );

  // Sync editor drafts when picking a script
  useEffect(() => {
    if (selectedScript) {
      setTitleDraft(selectedScript.title);
      setContentDraft(selectedScript.content);
      setFolderDraft(selectedScript.folder || "Main");
      setDirty(false);
      setMoveNewFolderMode(false);
    }
  }, [selectedScript?.id]);

  const filteredScripts = useMemo(() => {
    if (activeFolder === "All") return scripts;
    return scripts.filter((s) => (s.folder || "Main") === activeFolder);
  }, [scripts, activeFolder]);

  const handleCreateFolder = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newFolderName.trim();
    if (!clean) return;
    const nextFolders = Array.from(new Set([...folders, clean]));
    await onSaveScripts(scripts, nextFolders, `Created folder "${clean}"`);
    onChangeActiveFolder(clean);
    setNewFolderName("");
    setShowNewFolder(false);
  };

  const handleCreateBlankScript = async () => {
    const targetFolder = activeFolder === "All" ? "Main" : activeFolder;
    const now = new Date().toISOString();
    const newItem: SavedScript = {
      id: `scr-${Date.now().toString(36)}`,
      title: `Script ${scripts.length + 1}`,
      folder: targetFolder,
      content: "",
      createdAt: now,
      updatedAt: now,
    };
    const nextScripts = [newItem, ...scripts];
    await onSaveScripts(nextScripts, folders, "New script created");
    setSelectedId(newItem.id);
  };

  const handleSaveCurrent = async () => {
    if (!selectedScript) return;
    const now = new Date().toISOString();
    const cleanFolder = folderDraft.trim() || "Main";
    const nextFolders = Array.from(new Set([...folders, cleanFolder]));
    const nextScripts = scripts.map((s) =>
      s.id === selectedScript.id
        ? {
            ...s,
            title: titleDraft.trim() || "Untitled Script",
            folder: cleanFolder,
            content: contentDraft,
            updatedAt: now,
          }
        : s
    );
    await onSaveScripts(nextScripts, nextFolders, "Script saved");
    setDirty(false);
  };

  const handleMoveFolderImmediate = async (
    script: SavedScript,
    nextFolder: string
  ) => {
    const cleanFolder = nextFolder.trim() || "Main";
    const now = new Date().toISOString();
    const nextFolders = Array.from(new Set([...folders, cleanFolder]));
    const nextScripts = scripts.map((s) =>
      s.id === script.id
        ? {
            ...s,
            title: selectedId === script.id ? titleDraft.trim() || s.title : s.title,
            content: selectedId === script.id ? contentDraft : s.content,
            folder: cleanFolder,
            updatedAt: now,
          }
        : s
    );
    setFolderDraft(cleanFolder);
    setDirty(false);
    await onSaveScripts(nextScripts, nextFolders, `Moved to "${cleanFolder}"`);
  };

  const handleDeleteScript = async (id: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    const nextScripts = scripts.filter((s) => s.id !== id);
    if (selectedId === id) {
      setSelectedId(null);
      setDirty(false);
    }
    await onSaveScripts(nextScripts, folders, "Script deleted");
  };

  const handleDeleteFolder = async (folderName: string) => {
    if (folderName === "Main") return;
    const nextFolders = folders.filter((f) => f !== folderName);
    const nextScripts = scripts.map((s) =>
      s.folder === folderName ? { ...s, folder: "Main" } : s
    );
    if (activeFolder === folderName) onChangeActiveFolder("All");
    await onSaveScripts(
      nextScripts,
      nextFolders,
      `Removed "${folderName}" (scripts moved to Main)`
    );
  };

  // ========================================================
  // VIEW 2: OPEN SCRIPT EDITOR
  // ========================================================
  if (selectedScript) {
    return (
      <div className="flex min-h-0 flex-1 flex-col gap-2.5">
        {/* Top Editor Action Bar */}
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setSelectedId(null)}
            className="inline-flex items-center gap-1 rounded-lg border border-[var(--color-border)] bg-[var(--color-background-muted)] px-2 py-1 text-[11px] font-medium text-primary hover:border-[var(--color-border-emphasized)]"
          >
            <ArrowLeft className="h-3 w-3" /> All Scripts
          </button>
          <div className="flex items-center gap-1.5">
            {dirty && (
              <button
                type="button"
                onClick={handleSaveCurrent}
                className="hud-cta rounded-md px-2.5 py-1 text-[10px] font-semibold"
              >
                Save
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                navigator.clipboard.writeText(contentDraft);
                setCopied(true);
                onToast("Script copied");
                setTimeout(() => setCopied(false), 1500);
              }}
              className="inline-flex items-center gap-1 rounded-md border border-[var(--color-border)] bg-[var(--color-background-muted)] px-2 py-1 text-[10px] font-medium text-primary hover:border-[var(--color-border-emphasized)]"
            >
              {copied ? (
                <Check className="h-3 w-3 text-[var(--color-text-success)]" />
              ) : (
                <Copy className="h-3 w-3" />
              )}
              Copy
            </button>
            <button
              type="button"
              onClick={() => handleDeleteScript(selectedScript.id)}
              title="Delete script"
              className="rounded-md border border-[var(--color-border)] bg-[var(--color-background-muted)] p-1 text-secondary hover:border-red-400/40 hover:text-[var(--color-text-error)]"
            >
              <Trash2 className="h-3 w-3" />
            </button>
          </div>
        </div>

        {/* Editable Script Title */}
        <input
          value={titleDraft}
          onChange={(e) => {
            setTitleDraft(e.target.value);
            setDirty(true);
          }}
          placeholder="Script title"
          className="w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-background-muted)] px-3 py-1.5 text-xs font-semibold text-primary outline-none focus:border-[var(--color-border-emphasized)]"
        />

        {/* Folder & Project Move Bar */}
        <div className="flex flex-wrap items-center gap-1.5">
          <div className="flex flex-1 items-center gap-1.5 rounded-lg border border-[var(--color-border)] bg-[var(--color-background-muted)] px-2 py-1">
            <Folder className="h-3 w-3 shrink-0 text-secondary" />
            <select
              value={moveNewFolderMode ? "__new__" : folderDraft}
              onChange={(e) => {
                if (e.target.value === "__new__") {
                  setMoveNewFolderMode(true);
                  setMoveNewFolderName("");
                } else {
                  setMoveNewFolderMode(false);
                  handleMoveFolderImmediate(selectedScript, e.target.value);
                }
              }}
              className="w-full bg-transparent text-[11px] font-medium text-primary outline-none"
            >
              {folders.map((f) => (
                <option key={f} value={f}>
                  {f}
                </option>
              ))}
              <option value="__new__">+ New folder...</option>
            </select>
          </div>

          {allCards.length > 1 && (
            <select
              value={card.id}
              onChange={(e) => {
                if (e.target.value !== card.id) {
                  onMoveScriptToProject(
                    {
                      ...selectedScript,
                      title: titleDraft.trim() || selectedScript.title,
                      content: contentDraft,
                      folder: folderDraft,
                    },
                    e.target.value
                  );
                  setSelectedId(null);
                }
              }}
              title="Move to another project"
              className="max-w-[130px] truncate rounded-lg border border-[var(--color-border)] bg-[var(--color-background-muted)] px-2 py-1 text-[11px] text-secondary outline-none hover:text-primary"
            >
              {allCards.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.id === card.id ? "This project" : `-> ${c.title}`}
                </option>
              ))}
            </select>
          )}
        </div>

        {moveNewFolderMode && (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!moveNewFolderName.trim()) return;
              const target = moveNewFolderName.trim();
              setMoveNewFolderMode(false);
              setMoveNewFolderName("");
              await handleMoveFolderImmediate(selectedScript, target);
            }}
            className="flex items-center gap-1.5"
          >
            <input
              autoFocus
              value={moveNewFolderName}
              onChange={(e) => setMoveNewFolderName(e.target.value)}
              placeholder="New folder name..."
              className="flex-1 rounded-lg border border-[var(--color-border-emphasized)] bg-[var(--color-background-muted)] px-2.5 py-1 text-xs text-primary outline-none"
            />
            <button
              type="submit"
              className="hud-cta rounded-lg px-2.5 py-1 text-[11px] font-semibold"
            >
              Move
            </button>
            <button
              type="button"
              onClick={() => setMoveNewFolderMode(false)}
              className="text-[11px] text-secondary hover:text-primary"
            >
              Cancel
            </button>
          </form>
        )}

        {/* Script Content Textarea */}
        <textarea
          value={contentDraft}
          onChange={(e) => {
            setContentDraft(e.target.value);
            setDirty(true);
          }}
          placeholder="Write or paste your script here..."
          className="flex-1 resize-none overflow-y-auto whitespace-pre-wrap rounded-xl border border-[var(--color-border)] bg-[var(--color-background-muted)] p-3.5 font-mono text-xs leading-relaxed text-primary outline-none placeholder:text-secondary focus:border-[var(--color-border-emphasized)]"
        />
      </div>
    );
  }

  // ========================================================
  // VIEW 1: ORGANIZED FOLDERS + SCRIPT FILES LIST
  // ========================================================
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* Header */}
      <div className="mb-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <AgentAvatar persona="script" size={28} working={working} />
          <h3 className="text-sm font-semibold text-primary">
            Scripts
            {scripts.length > 0 && (
              <span className="ml-1.5 text-xs font-normal text-secondary">
                ({scripts.length})
              </span>
            )}
          </h3>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setShowNewFolder((v) => !v)}
            className="inline-flex items-center gap-1 rounded-md border border-[var(--color-border)] bg-[var(--color-background-muted)] px-2 py-1 text-[10px] font-medium text-primary hover:border-[var(--color-border-emphasized)]"
          >
            <FolderPlus className="h-3 w-3" /> Folder
          </button>
          <button
            type="button"
            onClick={handleCreateBlankScript}
            className="inline-flex items-center gap-1 rounded-md border border-[var(--color-border)] bg-[var(--color-background-muted)] px-2 py-1 text-[10px] font-medium text-primary hover:border-[var(--color-border-emphasized)]"
          >
            <Plus className="h-3 w-3" /> New
          </button>
        </div>
      </div>

      {/* Inline New Folder Input */}
      {showNewFolder && (
        <form
          onSubmit={handleCreateFolder}
          className="mb-2.5 flex items-center gap-1.5"
        >
          <input
            autoFocus
            value={newFolderName}
            onChange={(e) => setNewFolderName(e.target.value)}
            placeholder="Folder name (e.g. Hooks, Alt Takes)"
            className="flex-1 rounded-lg border border-[var(--color-border-emphasized)] bg-[var(--color-background-muted)] px-2.5 py-1 text-xs text-primary outline-none"
          />
          <button
            type="submit"
            className="hud-cta rounded-lg px-2.5 py-1 text-[11px] font-semibold"
          >
            Add
          </button>
        </form>
      )}

      {/* Folder Tabs Strip */}
      <div className="mb-3 flex flex-wrap items-center gap-1.5">
        {["All", ...folders].map((folder) => {
          const count =
            folder === "All"
              ? scripts.length
              : scripts.filter((s) => (s.folder || "Main") === folder).length;
          const active = activeFolder === folder;
          return (
            <div key={folder} className="group inline-flex items-center">
              <button
                type="button"
                onClick={() => onChangeActiveFolder(folder)}
                className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-medium transition ${
                  active
                    ? "border-[var(--color-border-emphasized)] bg-[var(--color-overlay-hover)] text-primary"
                    : "border-[var(--color-border)] bg-[var(--color-background-muted)] text-secondary hover:text-primary"
                }`}
              >
                {folder !== "All" && <Folder className="h-2.5 w-2.5" />}
                <span>{folder}</span>
                <span className="text-[10px] opacity-70">{count}</span>
              </button>
              {folder !== "All" && folder !== "Main" && active && (
                <button
                  type="button"
                  onClick={() => handleDeleteFolder(folder)}
                  title={`Delete folder "${folder}"`}
                  className="ml-0.5 rounded p-0.5 text-secondary hover:text-[var(--color-text-error)]"
                >
                  <Trash2 className="h-2.5 w-2.5" />
                </button>
              )}
            </div>
          );
        })}
      </div>

      {/* Organized Script Files List */}
      <div className="flex-1 space-y-2 overflow-y-auto pr-0.5">
        {filteredScripts.length === 0 ? (
          <div className="flex h-full min-h-[160px] flex-col items-center justify-center rounded-xl border border-dashed border-[var(--color-border)] p-5 text-center text-xs text-secondary">
            <FileText className="mb-2 h-5 w-5 opacity-40" />
            <p>
              {scripts.length === 0
                ? 'No scripts saved yet. Click "Confirm as Script" on any chat reply.'
                : `No scripts in "${activeFolder}".`}
            </p>
          </div>
        ) : (
          filteredScripts.map((script) => {
            const preview = script.content
              .replace(/^#+\s.*$/gm, "")
              .replace(/\*\*/g, "")
              .replace(/\s+/g, " ")
              .trim();
            return (
              <div
                key={script.id}
                onClick={() => setSelectedId(script.id)}
                className="group cursor-pointer rounded-xl border border-[var(--color-border)] bg-[var(--color-background-muted)] p-3 transition hover:border-[var(--color-border-emphasized)]"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <FileText className="h-3.5 w-3.5 shrink-0 text-[var(--color-text-warning)]" />
                    <span className="truncate text-xs font-semibold text-primary">
                      {script.title}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={(e) => handleDeleteScript(script.id, e)}
                    title="Delete script"
                    className="shrink-0 rounded p-0.5 text-secondary opacity-0 transition hover:text-[var(--color-text-error)] group-hover:opacity-100"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
                {preview && (
                  <p className="mt-1 line-clamp-2 text-[11px] leading-relaxed text-secondary">
                    {preview}
                  </p>
                )}
                <div className="mt-2 flex items-center justify-between gap-2 text-[10px] text-secondary">
                  <span className="inline-flex items-center gap-1 rounded-md border border-[var(--color-border)] bg-[var(--color-background-surface)] px-1.5 py-0.5 font-medium text-primary">
                    <Folder className="h-2.5 w-2.5 text-secondary" />
                    {script.folder || "Main"}
                  </span>
                  <select
                    value={script.folder || "Main"}
                    onClick={(e) => e.stopPropagation()}
                    onChange={(e) => {
                      e.stopPropagation();
                      handleMoveFolderImmediate(script, e.target.value);
                    }}
                    className="rounded border border-transparent bg-transparent px-1 py-0.5 text-[10px] text-secondary opacity-75 hover:border-[var(--color-border)] hover:text-primary hover:opacity-100"
                    title="Move to folder"
                  >
                    {folders.map((f) => (
                      <option key={f} value={f}>
                        Move: {f}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
