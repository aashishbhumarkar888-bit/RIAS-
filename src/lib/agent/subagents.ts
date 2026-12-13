import { completeAutoRouted } from "@/lib/ai/provider-router";

export type SubAgentRole = "researcher" | "coder" | "comms" | "ops";

export interface SubAgentTaskInput {
  role: SubAgentRole;
  objective: string;
}

export interface SubAgentResult {
  role: SubAgentRole;
  objective: string;
  ok: boolean;
  output: string;
  modelUsed?: string;
  durationMs: number;
}

const ROLE_PROMPTS: Record<SubAgentRole, string> = {
  researcher:
    "You are RIAS's Research Specialist sub-agent. Synthesize accurate facts, documentation summaries, and technical trade-offs concisely.",
  coder:
    "You are RIAS's Engineering & C++17 STL Specialist sub-agent. Produce modular, bug-free code, complexity analysis, and concrete verification steps.",
  comms:
    "You are RIAS's Communications Specialist sub-agent. Triage emails/messages cleanly, extract deadlines/action items, and draft concise, polite responses.",
  ops:
    "You are RIAS's Operations & Automation Specialist sub-agent. Structure schedules, internship trackers, n8n/MCP automation steps, and verification checklists.",
};

export async function runParallelSubAgents(params: {
  overrideKeys?: {
    groq?: string;
    openai?: string;
    gemini?: string;
    zai?: string;
  };
  tasks: SubAgentTaskInput[];
  toolContextSummary: string;
  onStart?: (task: SubAgentTaskInput) => void;
  onDone?: (result: SubAgentResult) => void;
}): Promise<SubAgentResult[]> {
  const settled = await Promise.allSettled(
    params.tasks.slice(0, 4).map(async (task, idx) => {
      params.onStart?.(task);
      const started = Date.now();
      try {
        const res = await completeAutoRouted({
          rotationOffset: idx,
          maxTokens: 550,
          temperature: 0.25,
          overrideKeys: params.overrideKeys,
          messages: [
            {
              role: "system",
              content: `${ROLE_PROMPTS[task.role]}\n\nContext:\n${params.toolContextSummary.slice(0, 750)}`,
            },
            {
              role: "user",
              content: task.objective,
            },
          ],
        });
        const doneResult: SubAgentResult = {
          role: task.role,
          objective: task.objective,
          ok: true,
          output: res.content,
          modelUsed: res.modelUsed,
          durationMs: Date.now() - started,
        };
        params.onDone?.(doneResult);
        return doneResult;
      } catch (err) {
        const failResult: SubAgentResult = {
          role: task.role,
          objective: task.objective,
          ok: false,
          output: err instanceof Error ? err.message : "Sub-agent failed.",
          durationMs: Date.now() - started,
        };
        params.onDone?.(failResult);
        return failResult;
      }
    })
  );

  return settled.map((item, idx) =>
    item.status === "fulfilled"
      ? item.value
      : {
          role: params.tasks[idx].role,
          objective: params.tasks[idx].objective,
          ok: false,
          output: String(item.reason || "Sub-agent rejected"),
          durationMs: 0,
        }
  );
}
