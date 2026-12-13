"use client";

import { useCallback, useEffect, useState } from "react";
import {
  BookOpen,
  Brain,
  FileCode2,
  FolderKanban,
  Loader2,
  Pin,
  Plus,
  Save,
  Search,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import type {
  ChronicleCategory,
  ChronicleFact,
  ProjectContext,
} from "@/lib/memory/chronicles";
import type { ConversationMessage } from "@/lib/db/rias-repo";
import type { SkillDefinition } from "@/lib/skills/registry";
import { useJarvis } from "./JarvisContext";

type DrawerTab = "chronicles" | "projects" | "sessions" | "soul" | "skills";

const CATEGORIES: ChronicleCategory[] = [
  "identity",
  "preference",
  "project",
  "goal",
  "relationship",
  "internship",
];

export function ChroniclesDrawer() {
  const { chroniclesOpen, setChroniclesOpen, coreColor } = useJarvis();
  const [tab, setTab] = useState<DrawerTab>("chronicles");
  const [loading, setLoading] = useState(false);

  const [facts, setFacts] = useState<ChronicleFact[]>([]);
  const [projects, setProjects] = useState<ProjectContext[]>([]);
  const [sessions, setSessions] = useState<ConversationMessage[]>([]);
  const [skills, setSkills] = useState<SkillDefinition[]>([]);
  const [soulText, setSoulText] = useState("");
  const [soulSource, setSoulSource] = useState("");
  const [soulSaving, setSoulSaving] = useState(false);

  const [newFactCategory, setNewFactCategory] =
    useState<ChronicleCategory>("preference");
  const [newFactText, setNewFactText] = useState("");
  const [newFactPinned, setNewFactPinned] = useState(true);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingText, setEditingText] = useState("");

  const [searchQuery, setSearchQuery] = useState("");
  const [selectedSkill, setSelectedSkill] = useState<SkillDefinition | null>(
    null
  );

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [chronRes, soulRes, skillRes] = await Promise.all([
        fetch("/api/chronicles").then((r) => r.json()),
        fetch("/api/soul").then((r) => r.json()),
        fetch("/api/skills").then((r) => r.json()),
      ]);
      setFacts(chronRes.facts || []);
      setProjects(chronRes.projects || []);
      setSoulText(soulRes.content || "");
      setSoulSource(soulRes.source || "filesystem");
      setSkills(skillRes.skills || []);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (chroniclesOpen) {
      void loadAll();
    }
  }, [chroniclesOpen, loadAll]);

  async function handleAddFact(e: React.FormEvent) {
    e.preventDefault();
    if (!newFactText.trim()) return;
    await fetch("/api/chronicles", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        type: "fact",
        category: newFactCategory,
        content: newFactText.trim(),
        pinned: newFactPinned,
      }),
    });
    setNewFactText("");
    await loadAll();
  }

  async function handleTogglePin(fact: ChronicleFact) {
    await fetch("/api/chronicles", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: fact.id, pinned: !fact.pinned }),
    });
    await loadAll();
  }

  async function handleSaveEdit(fact: ChronicleFact) {
    if (!editingText.trim()) return;
    await fetch("/api/chronicles", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: fact.id, content: editingText.trim() }),
    });
    setEditingId(null);
    await loadAll();
  }

  async function handleDeleteFact(id: string) {
    await fetch(`/api/chronicles?id=${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
    await loadAll();
  }

  async function handleSearchSessions(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch(
      `/api/chronicles?q=${encodeURIComponent(searchQuery.trim())}`
    ).then((r) => r.json());
    setSessions(res.searchResults || []);
  }

  async function handleSaveSoul() {
    setSoulSaving(true);
    try {
      await fetch("/api/soul", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content: soulText }),
      });
      await loadAll();
    } finally {
      setSoulSaving(false);
    }
  }

  if (!chroniclesOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/75 backdrop-blur-sm">
      <div className="flex h-full w-full max-w-2xl flex-col border-l border-white/15 bg-[#040711] text-zinc-100 shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-white/10 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <Brain className="h-5 w-5" style={{ color: coreColor }} />
            <div>
              <h2 className="text-sm font-mono font-bold tracking-wider text-white">
                RIAS CHRONICLES &amp; SOUL STUDIO
              </h2>
              <p className="text-[11px] font-mono text-zinc-400">
                Inspectable 3-Layer Memory, Project Contexts, SOUL.md &amp; Skills
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setChroniclesOpen(false)}
            className="rounded-lg border border-white/10 bg-white/5 p-1.5 text-zinc-400 hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Navigation Tabs */}
        <div className="flex flex-wrap gap-1.5 border-b border-white/10 px-5 py-2.5 bg-black/40">
          {(
            [
              { id: "chronicles", label: `Facts (${facts.length})`, icon: Sparkles },
              {
                id: "projects",
                label: `Projects (${projects.length})`,
                icon: FolderKanban,
              },
              { id: "sessions", label: "Past Sessions", icon: Search },
              { id: "soul", label: "SOUL.md", icon: FileCode2 },
              { id: "skills", label: `Skills (${skills.length})`, icon: BookOpen },
            ] as const
          ).map((t) => {
            const Icon = t.icon;
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-mono cursor-pointer transition ${
                  active
                    ? "border-white/30 bg-white/15 text-white font-semibold"
                    : "border-white/10 bg-white/[0.03] text-zinc-400 hover:text-white"
                }`}
              >
                <Icon className="h-3 w-3" style={active ? { color: coreColor } : undefined} />
                {t.label}
              </button>
            );
          })}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
          {loading && (
            <div className="flex items-center gap-2 font-mono text-zinc-400">
              <Loader2 className="h-4 w-4 animate-spin" />
              Synchronizing with MongoDB &amp; .rias-data...
            </div>
          )}

          {tab === "chronicles" && (
            <>
              <form
                onSubmit={(e) => void handleAddFact(e)}
                className="rounded-2xl border border-white/10 bg-black/50 p-3.5 space-y-2.5"
              >
                <div className="text-[11px] font-mono font-bold text-zinc-300">
                  PIN NEW DURABLE MEMORY FACT
                </div>
                <div className="flex flex-wrap gap-2">
                  <select
                    value={newFactCategory}
                    onChange={(e) =>
                      setNewFactCategory(e.target.value as ChronicleCategory)
                    }
                    className="rounded-lg border border-white/15 bg-[#070b17] px-2.5 py-1.5 text-xs font-mono text-white"
                  >
                    {CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                  <label className="inline-flex items-center gap-1.5 text-[11px] font-mono text-zinc-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={newFactPinned}
                      onChange={(e) => setNewFactPinned(e.target.checked)}
                    />
                    Pinned
                  </label>
                </div>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={newFactText}
                    onChange={(e) => setNewFactText(e.target.value)}
                    placeholder="e.g., Target role: AI/ML & Backend SWE Intern 2027..."
                    className="flex-1 rounded-lg border border-white/15 bg-black/60 px-3 py-1.5 text-xs text-white placeholder:text-zinc-500"
                  />
                  <button
                    type="submit"
                    className="inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-mono font-bold text-zinc-950 cursor-pointer"
                    style={{ backgroundColor: coreColor }}
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Add
                  </button>
                </div>
              </form>

              <div className="space-y-2">
                {facts.map((fact) => (
                  <div
                    key={fact.id}
                    className="rounded-xl border border-white/10 bg-white/[0.03] p-3 space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 font-mono text-[10px]">
                        <span
                          className="rounded px-1.5 py-0.5 uppercase font-bold"
                          style={{
                            backgroundColor: `rgba(var(--jarvis-rgb), 0.18)`,
                            color: coreColor,
                          }}
                        >
                          {fact.category}
                        </span>
                        <span className="text-zinc-500">
                          src: {fact.source_session_id} • conf:{" "}
                          {Math.round((fact.confidence || 0.9) * 100)}%
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => void handleTogglePin(fact)}
                          className={`rounded p-1 cursor-pointer ${
                            fact.pinned
                              ? "text-amber-300 bg-amber-500/15"
                              : "text-zinc-500 hover:text-white"
                          }`}
                          title={fact.pinned ? "Unpin" : "Pin"}
                        >
                          <Pin className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingId(fact.id);
                            setEditingText(fact.content);
                          }}
                          className="rounded px-1.5 py-0.5 font-mono text-[10px] text-zinc-400 hover:text-white cursor-pointer"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeleteFact(fact.id)}
                          className="rounded p-1 text-zinc-500 hover:text-rose-400 cursor-pointer"
                          title="Forget memory"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    {editingId === fact.id ? (
                      <div className="flex gap-2">
                        <input
                          type="text"
                          value={editingText}
                          onChange={(e) => setEditingText(e.target.value)}
                          className="flex-1 rounded border border-white/20 bg-black px-2 py-1 text-xs text-white"
                        />
                        <button
                          type="button"
                          onClick={() => void handleSaveEdit(fact)}
                          className="rounded bg-emerald-500 px-2.5 py-1 text-[11px] font-mono font-bold text-zinc-950 cursor-pointer"
                        >
                          Save
                        </button>
                      </div>
                    ) : (
                      <p className="text-zinc-200 leading-relaxed">{fact.content}</p>
                    )}
                  </div>
                ))}
              </div>
            </>
          )}

          {tab === "projects" && (
            <div className="space-y-2.5">
              {projects.map((p) => (
                <div
                  key={p.id}
                  className="rounded-xl border border-white/10 bg-white/[0.03] p-3.5 space-y-1.5"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono font-bold text-white">
                      {p.name}
                    </span>
                    <span className="rounded border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-mono text-emerald-300 uppercase">
                      {p.track} • {p.active ? "active" : "paused"}
                    </span>
                  </div>
                  <p className="text-zinc-300 leading-relaxed">{p.brief}</p>
                  {p.techStack.length > 0 && (
                    <div className="flex flex-wrap gap-1 pt-1">
                      {p.techStack.map((tech) => (
                        <span
                          key={tech}
                          className="rounded bg-white/5 border border-white/10 px-1.5 py-0.5 text-[10px] font-mono text-zinc-400"
                        >
                          {tech}
                        </span>
                      ))}
                    </div>
                  )}
                  {p.nextMilestone && (
                    <div className="text-[11px] font-mono text-zinc-400 pt-1">
                      Next milestone: {p.nextMilestone}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}

          {tab === "sessions" && (
            <div className="space-y-3">
              <form onSubmit={(e) => void handleSearchSessions(e)} className="flex gap-2">
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search past conversations in MongoDB..."
                  className="flex-1 rounded-xl border border-white/15 bg-black/60 px-3 py-2 text-xs font-mono text-white"
                />
                <button
                  type="submit"
                  className="rounded-xl px-4 py-2 text-xs font-mono font-bold text-zinc-950 cursor-pointer"
                  style={{ backgroundColor: coreColor }}
                >
                  Search
                </button>
              </form>
              <div className="space-y-2">
                {sessions.length === 0 ? (
                  <p className="font-mono text-zinc-500">
                    Enter keywords like &ldquo;LeetCode&rdquo;, &ldquo;MongoDB&rdquo;, or &ldquo;Gmail&rdquo; to query Layer 3 historical turns.
                  </p>
                ) : (
                  sessions.map((msg) => (
                    <div
                      key={msg.id}
                      className="rounded-xl border border-white/10 bg-black/50 p-3 space-y-1"
                    >
                      <div className="flex justify-between font-mono text-[10px] text-zinc-400">
                        <span className="uppercase">{msg.role}</span>
                        <span>{new Date(msg.createdAt).toLocaleString()}</span>
                      </div>
                      <p className="text-zinc-200 whitespace-pre-wrap">
                        {msg.content}
                      </p>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {tab === "soul" && (
            <div className="space-y-3">
              <div className="flex items-center justify-between font-mono text-[11px] text-zinc-400">
                <span>config/SOUL.md ({soulSource})</span>
                <button
                  type="button"
                  disabled={soulSaving}
                  onClick={() => void handleSaveSoul()}
                  className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-bold text-zinc-950 cursor-pointer disabled:opacity-60"
                  style={{ backgroundColor: coreColor }}
                >
                  <Save className="h-3.5 w-3.5" />
                  {soulSaving ? "Saving..." : "Save SOUL.md"}
                </button>
              </div>
              <textarea
                value={soulText}
                onChange={(e) => setSoulText(e.target.value)}
                rows={18}
                className="w-full rounded-xl border border-white/15 bg-black/70 p-3 font-mono text-xs text-zinc-100 leading-relaxed focus:outline-none focus:border-white/30"
              />
            </div>
          )}

          {tab === "skills" && (
            <div className="space-y-2.5">
              {skills.map((s) => (
                <div
                  key={s.name}
                  className="rounded-xl border border-white/10 bg-white/[0.03] p-3 space-y-1.5 cursor-pointer hover:border-white/25"
                  onClick={() =>
                    setSelectedSkill(selectedSkill?.name === s.name ? null : s)
                  }
                >
                  <div className="flex items-center justify-between font-mono">
                    <span className="font-bold text-white">
                      {s.name} <span className="text-zinc-500">v{s.version}</span>
                    </span>
                    <span className="rounded border border-white/15 bg-white/5 px-2 py-0.5 text-[10px] text-zinc-300">
                      {s.autonomy_tier}
                    </span>
                  </div>
                  <p className="text-zinc-400">{s.description}</p>
                  {selectedSkill?.name === s.name && (
                    <pre className="mt-2 whitespace-pre-wrap rounded-lg border border-white/10 bg-black/70 p-2.5 font-mono text-[11px] text-zinc-200">
                      {s.instructions}
                    </pre>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
