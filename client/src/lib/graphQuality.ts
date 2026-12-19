import { missingDetail, type ProcessGraph } from "../types";

export interface GraphQuality {
  checks: Array<{ label: string; value: number; status: "good" | "warning" }>;
  warnings: Array<{ message: string; nodeId?: string }>;
}

function reachable(seeds: string[], adjacent: Map<string, string[]>) {
  const seen = new Set(seeds);
  for (const id of seen) {
    for (const next of adjacent.get(id) ?? []) seen.add(next);
  }
  return seen;
}

export function assessGraph(graph: ProcessGraph): GraphQuality {
  const warnings: GraphQuality["warnings"] = [];
  const ids = (type: string) => graph.nodes.filter((n) => n.type === type).map((n) => n.id);
  const starts = ids("start");
  const ends = ids("end");
  const forward = new Map<string, string[]>();
  const reverse = new Map<string, string[]>();
  const labels = new Map<string, string[]>();
  for (const edge of graph.edges) {
    if (!forward.has(edge.source)) forward.set(edge.source, []);
    if (!reverse.has(edge.target)) reverse.set(edge.target, []);
    if (!labels.has(edge.source)) labels.set(edge.source, []);
    forward.get(edge.source)!.push(edge.target);
    reverse.get(edge.target)!.push(edge.source);
    labels.get(edge.source)!.push(edge.label?.trim().toLowerCase() ?? "");
  }
  const fromStart = reachable(starts, forward);
  const toEnd = reachable(ends, reverse);
  if (!starts.length) warnings.push({ message: "Add a start to show the process trigger." });
  if (!ends.length) warnings.push({ message: "Add an end to show the outcome." });

  const references = new Set<string>();
  const roles = new Map(graph.actors.map((a) => [a.id, a.name]));
  for (const node of graph.nodes) {
    const warn = (reason: string) => warnings.push({ nodeId: node.id, message: `${node.label} — ${reason}` });
    if (starts.length && !fromStart.has(node.id)) warn("unreachable from any start");
    else if (ends.length && !toEnd.has(node.id)) warn("no route to an end");
    if (node.type === "end" && forward.has(node.id)) warn("an end has outgoing steps");
    if (node.type === "start" && reverse.has(node.id)) warn("a start has incoming steps");
    if (!node.label.trim()) warn("enter a step name");
    if (node.type !== "start" && node.type !== "end" &&
        (!node.actorId || !roles.get(node.actorId)?.trim() || roles.get(node.actorId) === "Owner to confirm")) {
      warn("confirm the responsible role");
    }
    if (node.type === "decision") {
      const outcomes = labels.get(node.id) ?? [];
      if (outcomes.length < 2 || outcomes.includes("") || new Set(outcomes).size !== outcomes.length ||
          new Set(forward.get(node.id)).size < 2) {
        warn("add at least two distinct, labelled outcomes");
      }
    }
    if (node.type === "control") {
      const c = node.control;
      const ref = c?.controlId?.trim().toUpperCase();
      if (ref && references.has(ref)) warn(`duplicate control ID ${ref}`);
      if (ref) references.add(ref);
      const missing = [];
      if (!c?.controlType || c.controlType === "unknown") missing.push("purpose");
      if (!c?.executionMethod || c.executionMethod === "unknown") missing.push("method");
      if (missingDetail(c?.riskAddressed)) missing.push("risk");
      if (missingDetail(c?.frequency)) missing.push("frequency");
      if (missing.length) warn(`confirm ${missing.join(", ")}`);
    }
  }

  const count = (label: string, value: number, warning = false) =>
    ({ label, value, status: warning ? "warning" as const : "good" as const });
  return {
    warnings,
    checks: [
      count("Roles", graph.actors.length),
      count("Steps", graph.nodes.length, !starts.length || !ends.length),
      count("Controls", ids("control").length),
      count("Decisions", ids("decision").length),
    ],
  };
}

export function reviewSummary(graph: ProcessGraph) {
  const outstanding = graph.openPoints?.filter((p) => !p.resolution).length ?? 0;
  const warnings = assessGraph(graph).warnings.map((w) => w.message);
  const details = [
    outstanding && `${outstanding} open question${outstanding === 1 ? "" : "s"}`,
    warnings.length && `${warnings.length} map warning${warnings.length === 1 ? "" : "s"}`,
  ].filter(Boolean);
  const status = details.length
    ? `Draft · ${details.join(" · ")}`
    : "Review against the walkthrough before relying on this map.";
  return { outstanding, warnings, status };
}
