import {
  normalizeProcessGraph,
  validateProcessGraph,
  type ProcessGraph,
  type ViewMode,
} from "../types";

export interface ImportedDiagram {
  graph: ProcessGraph;
  viewMode?: ViewMode;
}

/**
 * Accept both legacy bare graphs and backups that include the view mode.
 */
export function parseImportedDiagram(text: string): ImportedDiagram {
  let data: unknown;
  try {
    data = JSON.parse(text.replace(/^﻿/, ""));
  } catch {
    throw new Error("That file isn't valid JSON.");
  }
  const wrapped =
    data && typeof data === "object" && "graph" in data
      ? (data as { graph: unknown; viewMode?: unknown })
      : null;
  const candidate = (wrapped ? wrapped.graph : data) as ProcessGraph;
  const graph = normalizeProcessGraph(candidate);
  const { ok, errors } = validateProcessGraph(graph);
  if (!ok) {
    const shown = errors.slice(0, 3).join("; ");
    throw new Error(
      `That file isn't a process map this app can open: ${shown}${errors.length > 3 ? ` (+${errors.length - 3} more)` : ""}.`,
    );
  }
  const viewMode =
    wrapped?.viewMode === "flowchart" || wrapped?.viewMode === "swimlane" ? wrapped.viewMode : undefined;
  // The original files are unavailable on import. A backup cannot attest
  // to its own quotations.
  const nodes = graph.nodes.map(({ sourceMatch, ...node }) => node);
  return { graph: { ...graph, nodes }, viewMode };
}
