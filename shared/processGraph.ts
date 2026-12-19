// Single source of truth for the process-flow data model.
// Claude emits this shape via structured outputs; the DB stores it; both the
// flowchart and swimlane views render from it; on-canvas edits mutate it.

/** A role / actor in the process — rendered as a swimlane. */
export interface Actor {
  id: string;
  name: string;
  description?: string;
}

export type NodeType =
  | "start"
  | "end"
  | "process"
  | "decision"
  | "control"
  | "system";

export const NODE_TYPES: NodeType[] = [
  "start",
  "end",
  "process",
  "decision",
  "control",
  "system",
];

export const CONTROL_PURPOSES = ["unknown", "preventive", "detective"] as const;
export const EXECUTION_METHODS = ["unknown", "manual", "automated"] as const;
export type ControlType = typeof CONTROL_PURPOSES[number];
export type ExecutionMethod = typeof EXECUTION_METHODS[number];

/** Extra metadata attached to `control`-type nodes (audit control points). */
export interface ControlInfo {
  controlType: ControlType;
  executionMethod: ExecutionMethod;
  /** The risk this control mitigates. */
  riskAddressed: string;
  /** How often the control runs, e.g. "per transaction", "monthly". */
  frequency?: string;
  /**
   * Reference used in the Risk & Control Matrix, e.g. "C-03". Assigned by the
   * client (assignControlIds), editable by the user, and deliberately NOT part
   * of the model's output schema — models never mint or renumber these.
   */
  controlId?: string;
}

export interface ProcessNode {
  id: string;
  type: NodeType;
  label: string;
  /** Which actor/lane owns this step; null for start/end markers. */
  actorId: string | null;
  description?: string;
  /** Present when type === "control". */
  control?: ControlInfo;
  /**
   * Short verbatim quote from the walkthrough material that supports this
   * step, so a reviewer can trace every box back to its evidence.
   */
  source?: string;
  /** A text match confirms wording only. The auditor still assesses relevance. */
  sourceMatch?: string;
  sourceChanged?: boolean;
  /** Canvas position; populated by layout/editing, not by extraction. */
  position?: { x: number; y: number };
}

export interface ProcessEdge {
  id: string;
  source: string;
  target: string;
  /** Condition / branch label, e.g. "if approved". */
  label?: string;
}

export type OpenPointKind = "gap" | "ambiguity" | "assumption";

export const OPEN_POINT_KINDS: OpenPointKind[] = ["gap", "ambiguity", "assumption"];

/**
 * Something the auditor should confirm with the process owner: a gap the
 * material doesn't cover, an ambiguity in it, or an assumption the model made.
 */
export interface OpenPoint {
  id: string;
  kind: OpenPointKind;
  /** What is missing or unclear. */
  issue: string;
  /** The follow-up question to put to the process owner. */
  question: string;
  /** The step it concerns, or null for the process as a whole. */
  nodeId: string | null;
  /** Only an auditor can resolve a question. Never part of the model schema. */
  resolution?: { response: string; date: string };
}

export interface ProcessGraph {
  title: string;
  summary?: string;
  actors: Actor[];
  nodes: ProcessNode[];
  edges: ProcessEdge[];
  /** Open points log produced by extraction (optional; older graphs have none). */
  openPoints?: OpenPoint[];
}

export type ViewMode = "flowchart" | "swimlane";

export const DEFAULT_CONTROL: ControlInfo = {
  controlType: "unknown",
  executionMethod: "unknown",
  riskAddressed: "",
};

export function missingDetail(value?: string): boolean {
  return !value?.trim() || /^(not specified|not recorded|unknown|unspecified|tbd|n\/a)\.?$/i.test(value.trim());
}

/**
 * Backfill control metadata omitted by older graphs or non-strict model output.
 * This keeps control nodes editable without inventing a specific business risk.
 */
export function normalizeProcessGraph(graph: ProcessGraph): ProcessGraph {
  if (!graph || !Array.isArray(graph.nodes)) return graph;

  const tidiedPoints = normalizeOpenPoints(graph);
  if (tidiedPoints !== graph.openPoints) {
    graph = { ...graph, openPoints: tidiedPoints };
  }

  let changed = false;
  const nodes = graph.nodes.map((node) => {
    if (!node || node.type !== "control") return node;

    const control = node.control;
    // Older maps stored either purpose or method in controlType. The exact
    // legacy placeholder pair was also used for missing control details.
    const legacy: string | undefined = control?.controlType;
    const controlType: ControlType = legacy === "preventive" || legacy === "detective" ? legacy : "unknown";
    const riskAddressed = typeof control?.riskAddressed === "string" && !missingDetail(control.riskAddressed)
      ? control.riskAddressed : "";
    const executionMethod = control && EXECUTION_METHODS.includes(control.executionMethod)
      ? control.executionMethod
      : legacy === "automated" || (legacy === "manual" && riskAddressed)
        ? legacy : "unknown";

    if (
      control &&
      control.controlType === controlType &&
      control.executionMethod === executionMethod &&
      control.riskAddressed === riskAddressed
    ) {
      return node;
    }

    changed = true;
    return {
      ...node,
      control: {
        ...control,
        controlType,
        executionMethod,
        riskAddressed,
      },
    };
  });

  return changed ? { ...graph, nodes } : graph;
}

/**
 * Drop malformed open points, default unknown kinds to "gap", give missing
 * ids, and null out references to steps that no longer exist (e.g. deleted on
 * the canvas). Returns the original array when nothing changes.
 */
function normalizeOpenPoints(graph: ProcessGraph): OpenPoint[] | undefined {
  const points = graph.openPoints as unknown;
  if (points === undefined) return undefined;
  if (!Array.isArray(points)) return [];
  const nodeIds = new Set(graph.nodes.map((n) => n?.id));
  const usedIds = new Set<string>();
  let changed = false;
  const out: OpenPoint[] = [];
  for (const [index, raw] of points.entries()) {
    const p = raw as Partial<OpenPoint> | null;
    const issue = typeof p?.issue === "string" ? p.issue.trim() : "";
    const question = typeof p?.question === "string" ? p.question.trim() : "";
    if (!issue && !question) {
      changed = true;
      continue;
    }
    let id = typeof p?.id === "string" && p.id.trim() ? p.id : `op_${index + 1}`;
    while (usedIds.has(id)) id = `${id}_`;
    usedIds.add(id);
    const kind = OPEN_POINT_KINDS.includes(p?.kind as OpenPointKind) ? (p!.kind as OpenPointKind) : "gap";
    const nodeId = typeof p?.nodeId === "string" && nodeIds.has(p.nodeId) ? p.nodeId : null;
    const next: OpenPoint = { id, kind, issue: issue || question, question: question || issue, nodeId };
    if (p?.resolution !== undefined) next.resolution = p.resolution;
    if (
      !p ||
      next.id !== p.id ||
      next.kind !== p.kind ||
      next.issue !== p.issue ||
      next.question !== p.question ||
      next.nodeId !== p.nodeId
    ) {
      changed = true;
    }
    out.push(changed ? next : (p as OpenPoint));
  }
  return changed ? out : (points as OpenPoint[]);
}

// ---------------------------------------------------------------------------
// JSON Schema for Claude structured outputs (output_config.format).
// Kept aligned with the types above. Per structured-output limits we use only
// supported constructs: type, enum, nested objects, additionalProperties:false,
// required. We intentionally omit `position` — it is computed client-side, not
// produced by extraction.
// ---------------------------------------------------------------------------
/** Control-details sub-schema, shared by PROCESS_GRAPH_SCHEMA and LIVE_OPS_SCHEMA. */
export const CONTROL_INFO_SCHEMA = {
  type: "object",
  properties: {
    controlType: {
      type: "string",
      enum: CONTROL_PURPOSES,
    },
    executionMethod: {
      type: "string",
      enum: EXECUTION_METHODS,
    },
    riskAddressed: {
      type: "string",
      description: "The risk this control mitigates.",
    },
    frequency: { type: "string" },
  },
  required: ["controlType", "executionMethod", "riskAddressed"],
  additionalProperties: false,
} as const;

export const PROCESS_GRAPH_SCHEMA = {
  type: "object",
  properties: {
    title: { type: "string", description: "Concise name of the process." },
    summary: {
      type: "string",
      description: "One- or two-sentence overview of the process.",
    },
    actors: {
      type: "array",
      description:
        "Distinct roles, teams, or systems that perform steps. Each becomes a swimlane.",
      items: {
        type: "object",
        properties: {
          id: { type: "string", description: "Stable slug, e.g. 'requester'." },
          name: { type: "string" },
          description: { type: "string" },
        },
        required: ["id", "name"],
        additionalProperties: false,
      },
    },
    nodes: {
      type: "array",
      items: {
        type: "object",
        properties: {
          id: { type: "string", description: "Stable unique id." },
          type: {
            type: "string",
            enum: NODE_TYPES,
            description:
              "start/end markers, process step, decision (branch), control (audit control point), or system (automated action).",
          },
          label: { type: "string", description: "Short step label." },
          actorId: {
            type: ["string", "null"],
            description:
              "id of the owning actor; null only for start/end markers.",
          },
          description: { type: "string" },
          control: {
            ...CONTROL_INFO_SCHEMA,
            description: "Only for type 'control'.",
          },
          source: {
            type: "string",
            description:
              "Short verbatim quote (max ~25 words) from the material that supports this step. Copy exactly; omit if the material has no text for it.",
          },
        },
        required: ["id", "type", "label", "actorId"],
        additionalProperties: false,
      },
    },
    edges: {
      type: "array",
      items: {
        type: "object",
        properties: {
          id: { type: "string" },
          source: { type: "string", description: "Source node id." },
          target: { type: "string", description: "Target node id." },
          label: {
            type: "string",
            description: "Branch/condition label, e.g. 'if rejected'.",
          },
        },
        required: ["id", "source", "target"],
        additionalProperties: false,
      },
    },
    openPoints: {
      type: "array",
      description:
        "Open points for the auditor to confirm with the process owner: gaps, ambiguities, and assumptions you made. Empty if there are none.",
      items: {
        type: "object",
        properties: {
          id: { type: "string", description: "Stable slug, e.g. 'op_payment_approval'." },
          kind: { type: "string", enum: OPEN_POINT_KINDS },
          issue: { type: "string", description: "What is missing, unclear, or assumed (one sentence)." },
          question: {
            type: "string",
            description: "A specific follow-up question to ask the process owner.",
          },
          nodeId: {
            type: ["string", "null"],
            description: "id of the step this concerns, or null for the process as a whole.",
          },
        },
        required: ["id", "kind", "issue", "question", "nodeId"],
        additionalProperties: false,
      },
    },
  },
  required: ["title", "actors", "nodes", "edges", "openPoints"],
  additionalProperties: false,
} as const;

/** Lightweight runtime validation of an extracted/loaded graph. */
export function validateProcessGraph(value: unknown): {
  ok: boolean;
  errors: string[];
} {
  const errors: string[] = [];
  const g = value as Partial<ProcessGraph> | null;

  if (!g || typeof g !== "object") {
    return { ok: false, errors: ["graph is not an object"] };
  }
  if (typeof g.title !== "string" || g.title.length === 0) {
    errors.push("missing title");
  }
  if (g.summary !== undefined && typeof g.summary !== "string") errors.push("invalid summary");
  const actors = Array.isArray(g.actors) ? g.actors : [];
  const nodes = Array.isArray(g.nodes) ? g.nodes : [];
  const edges = Array.isArray(g.edges) ? g.edges : [];
  if (!Array.isArray(g.actors)) errors.push("actors is not an array");
  if (!Array.isArray(g.nodes)) errors.push("nodes is not an array");
  if (!Array.isArray(g.edges)) errors.push("edges is not an array");

  const actorIds = new Set<string>();
  for (const [index, actor] of actors.entries()) {
    if (!actor || typeof actor !== "object") {
      errors.push(`actor ${index} is not an object`);
      continue;
    }
    if (typeof actor.id !== "string" || !actor.id) {
      errors.push(`actor ${index} has no id`);
    } else if (actorIds.has(actor.id)) {
      errors.push(`duplicate actor id ${actor.id}`);
    } else {
      actorIds.add(actor.id);
    }
    if (typeof actor.name !== "string" || !actor.name.trim()) {
      errors.push(`actor ${actor.id ?? index} has no name`);
    }
  }

  const controlIds = new Set<string>();
  const nodeIds = new Set<string>();
  for (const [index, node] of nodes.entries()) {
    if (!node || typeof node !== "object") {
      errors.push(`node ${index} is not an object`);
      continue;
    }
    const nodeName = typeof node.id === "string" && node.id ? node.id : String(index);
    if (typeof node.id !== "string" || !node.id) {
      errors.push(`node ${index} has no id`);
    } else if (nodeIds.has(node.id)) {
      errors.push(`duplicate node id ${node.id}`);
    } else {
      nodeIds.add(node.id);
    }
    if (typeof node.label !== "string" || !node.label.trim()) {
      errors.push(`node ${nodeName} has no label`);
    }
    for (const key of ["description", "source", "sourceMatch"] as const) {
      if (node[key] !== undefined && typeof node[key] !== "string") errors.push(`Invalid ${key} on ${nodeName}`);
    }
    if (node.sourceChanged !== undefined && typeof node.sourceChanged !== "boolean") {
      errors.push(`Invalid source status on ${nodeName}`);
    }
    if (!NODE_TYPES.includes(node.type)) {
      errors.push(`node ${nodeName} has invalid type ${String(node.type)}`);
      continue;
    }
    if (node.type === "start" || node.type === "end") {
      if (node.actorId !== null) {
        errors.push(`node ${nodeName} must not reference an actor`);
      }
    } else if (typeof node.actorId !== "string" || !actorIds.has(node.actorId)) {
      errors.push(`node ${nodeName} references unknown actor ${String(node.actorId)}`);
    }
    if (node.type === "control") {
      if (!node.control || typeof node.control !== "object") {
        errors.push(`control node ${nodeName} has no control details`);
      } else {
        const c = node.control;
        if (!CONTROL_PURPOSES.includes(c.controlType)) errors.push(`control node ${nodeName} has an invalid control type`);
        if (!EXECUTION_METHODS.includes(c.executionMethod)) errors.push(`control node ${nodeName} has an invalid execution method`);
        if (typeof c.riskAddressed !== "string" || (c.riskAddressed && !c.riskAddressed.trim())) {
          errors.push(`control node ${nodeName} has no risk addressed`);
        }
        if (c.frequency !== undefined && typeof c.frequency !== "string") errors.push(`Invalid frequency on ${nodeName}`);
        if (c.controlId !== undefined) {
          if (typeof c.controlId !== "string" || !c.controlId.trim()) errors.push(`Invalid control ID on ${nodeName}`);
          else {
            const id = c.controlId.trim().toUpperCase();
            if (controlIds.has(id)) errors.push(`Duplicate control ID ${id}`);
            controlIds.add(id);
          }
        }
      }
    }
  }

  const edgeIds = new Set<string>();
  for (const [index, edge] of edges.entries()) {
    if (!edge || typeof edge !== "object") {
      errors.push(`edge ${index} is not an object`);
      continue;
    }
    const edgeName = typeof edge.id === "string" && edge.id ? edge.id : String(index);
    if (typeof edge.id !== "string" || !edge.id) {
      errors.push(`edge ${index} has no id`);
    } else if (edgeIds.has(edge.id)) {
      errors.push(`duplicate edge id ${edge.id}`);
    } else {
      edgeIds.add(edge.id);
    }
    if (edge.label !== undefined && typeof edge.label !== "string") errors.push(`Invalid label on ${edgeName}`);
    if (!nodeIds.has(edge.source)) {
      errors.push(`edge ${edgeName} has unknown source ${String(edge.source)}`);
    }
    if (!nodeIds.has(edge.target)) {
      errors.push(`edge ${edgeName} has unknown target ${String(edge.target)}`);
    }
  }

  if (Array.isArray(g.openPoints)) {
    for (const point of g.openPoints) {
      const r = point?.resolution;
      if (r !== undefined && (!r || typeof r.response !== "string" || !r.response.trim() ||
          typeof r.date !== "string" || !Number.isFinite(Date.parse(r.date)))) {
        errors.push("A resolved question needs a response and a valid date.");
      }
    }
  }
  return { ok: errors.length === 0, errors };
}

/** A matching quotation still needs reassessment after substantive edits. */
export function flagChangedSources(previous: ProcessGraph, next: ProcessGraph): ProcessGraph {
  const prior = new Map(previous.nodes.map((n) => [n.id, n]));
  const roles = new Map(previous.actors.map((a) => [a.id, a.name]));
  const names = new Map(next.actors.map((a) => [a.id, a.name]));
  const nodes = next.nodes.map((node) => {
    const old = prior.get(node.id);
    if (!node.source || node.sourceChanged || !old || old.source !== node.source) return node;
    const changed = old.label !== node.label || old.type !== node.type ||
      old.description !== node.description || old.actorId !== node.actorId ||
      (node.actorId && roles.get(node.actorId) !== names.get(node.actorId)) ||
      old.control?.controlType !== node.control?.controlType ||
      old.control?.executionMethod !== node.control?.executionMethod ||
      old.control?.riskAddressed !== node.control?.riskAddressed ||
      old.control?.frequency !== node.control?.frequency;
    return changed ? { ...node, sourceChanged: true } : node;
  });
  return { ...next, nodes };
}

export function sourceLabel(node: ProcessNode): string {
  if (node.sourceChanged) return "Step changed · check quotation";
  return node.sourceMatch ? `Text matched in ${node.sourceMatch}` : "Unverified quotation";
}

/** A walkthrough should form one component, including branches that merge. */
export function isConnected(graph: ProcessGraph): boolean {
  if (!graph.nodes.length) return false;
  const neighbors = new Map(graph.nodes.map(({ id }) => [id, new Set<string>()]));
  for (const { source, target } of graph.edges) {
    if (!neighbors.has(source) || !neighbors.has(target)) return false;
    neighbors.get(source)!.add(target);
    neighbors.get(target)!.add(source);
  }
  const visited = new Set([graph.nodes[0].id]);
  for (const id of visited) {
    for (const next of neighbors.get(id)!) visited.add(next);
  }
  return visited.size === graph.nodes.length;
}
