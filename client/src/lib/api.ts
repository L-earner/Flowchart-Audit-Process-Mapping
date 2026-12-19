import { validateProcessGraph } from "@shared/processGraph.ts";
import type { ProcessGraph, ViewMode } from "../types";
import type { DiagramSummary } from "../types";
import type { GraphOp } from "@shared/graphOps.ts";

async function asJson<T>(res: Response): Promise<T> {
  const body = await res.json().catch(() => null);
  if (body?.error) throw new Error(body.error);
  if ([502, 503, 504].includes(res.status)) {
    throw new Error(`The server connection was interrupted (${res.status}). Keep this tab open and retry in a moment.`);
  }
  if (!res.ok) throw new Error(`Request failed (${res.status})`);
  if (!body) throw new Error("The response was incomplete. Keep this tab open and try again.");
  return body as T;
}

async function graphResponse<T extends { graph: ProcessGraph }>(res: Response): Promise<T> {
  const body = await asJson<T>(res);
  if (!validateProcessGraph(body.graph).ok) {
    throw new Error("The server returned an incomplete or invalid map. Keep this tab open and try again.");
  }
  return body;
}

/** Extract a graph from pasted text and/or uploaded files. */
export async function extract(opts: {
  text?: string;
  files?: File[];
  model?: string;
}): Promise<ProcessGraph> {
  const form = new FormData();
  if (opts.text) form.append("text", opts.text);
  if (opts.model) form.append("model", opts.model);
  for (const f of opts.files ?? []) form.append("files", f);
  const ticket = crypto.randomUUID();
  form.append("ticket", ticket);
  const deadline = Date.now() + 5 * 60_000;
  let failures = 0;
  // Submit once. Only check the original result after a gateway failure.
  for (let attempt = 0; Date.now() < deadline; attempt++) {
    let response: Response | undefined;
    try {
      response = attempt === 0
        ? await fetch("/api/extract", { method: "POST", body: form, signal: AbortSignal.timeout(5 * 60_000) })
        : await fetch("/api/extract/result", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ ticket }),
            signal: AbortSignal.timeout(10_000),
          });
    } catch {
      // Network interruption. A result may still be available on the server.
    }
    if (!response || [502, 504].includes(response.status)) {
      if (++failures >= 4) break;
    } else if (response.status === 202) {
      failures = 0;
    } else {
      const result = await graphResponse<{ graph: ProcessGraph }>(response);
      return result.graph;
    }
    await new Promise((resolve) => setTimeout(resolve, 1500));
  }
  throw new Error("Could not retrieve the map. Keep this tab open, copy your transcript and try again.");
}

/** Merge a transcript chunk into the current graph (live mode). */
export async function refine(
  graph: ProcessGraph | null,
  transcriptChunk: string,
  model?: string,
): Promise<ProcessGraph> {
  const res = await fetch("/api/extract/refine", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ graph, transcriptChunk, model }),
  });
  return (await graphResponse<{ graph: ProcessGraph }>(res)).graph;
}

// ----- live mode (incremental ops) -----

/** The server forgot the session (restart / TTL) — start a new one and retry. */
export class SessionExpiredError extends Error {
  constructor() {
    super("Live session expired");
  }
}

export interface LiveChunkResult {
  ops: GraphOp[];
  note?: string;
  rejected: string[];
  version: number;
  graph: ProcessGraph;
}

export async function liveStart(
  graph: ProcessGraph | null,
): Promise<{ sessionId: string; version: number }> {
  const res = await fetch("/api/live/start", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ graph }),
  });
  return asJson(res);
}

export async function liveChunk(
  sessionId: string,
  chunk: string,
  graph: ProcessGraph | null,
  model?: string,
): Promise<LiveChunkResult> {
  const res = await fetch("/api/live/chunk", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ sessionId, chunk, graph, model }),
  });
  if (res.status === 410) throw new SessionExpiredError();
  return graphResponse<LiveChunkResult>(res);
}

export async function liveEnd(sessionId: string): Promise<void> {
  await fetch("/api/live/end", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ sessionId }),
  }).catch(() => {});
}

export interface Health {
  ok: boolean;
  hasGeminiKey: boolean;
  hasOpenRouterKey: boolean;
  demoMode: boolean;
}

export async function health(): Promise<Health> {
  const res = await fetch("/api/health");
  return asJson<Health>(res);
}

export async function listDiagrams(): Promise<DiagramSummary[]> {
  const res = await fetch("/api/diagrams");
  return (await asJson<{ diagrams: DiagramSummary[] }>(res)).diagrams;
}

export async function loadDiagram(
  id: string,
): Promise<{ id: string; title: string; graph: ProcessGraph; viewMode: ViewMode }> {
  const res = await fetch(`/api/diagrams/${id}`);
  return (await asJson<{ diagram: { id: string; title: string; graph: ProcessGraph; viewMode: ViewMode } }>(res)).diagram;
}

export async function createDiagram(
  graph: ProcessGraph,
  viewMode: ViewMode,
): Promise<{ id: string }> {
  const res = await fetch("/api/diagrams", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ graph, viewMode }),
  });
  return (await asJson<{ diagram: { id: string } }>(res)).diagram;
}

export async function saveDiagram(
  id: string,
  graph: ProcessGraph,
  viewMode: ViewMode,
): Promise<void> {
  const res = await fetch(`/api/diagrams/${id}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ graph, viewMode }),
  });
  await asJson(res);
}

export async function deleteDiagram(id: string): Promise<void> {
  const res = await fetch(`/api/diagrams/${id}`, { method: "DELETE" });
  await asJson(res);
}
