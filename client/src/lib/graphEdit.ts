import { DEFAULT_CONTROL } from "../types";
import type {
  ProcessGraph,
  ProcessEdge,
  ProcessNode,
  NodeType,
  ControlInfo,
  Actor,
} from "../types";

function uid(prefix: string): string {
  return prefix + "_" + Math.random().toString(36).slice(2, 8);
}

export function applyPositions(
  graph: ProcessGraph,
  positions: Record<string, { x: number; y: number }>,
): ProcessGraph {
  return {
    ...graph,
    nodes: graph.nodes.map((n) =>
      positions[n.id] ? { ...n, position: positions[n.id] } : n,
    ),
  };
}

/** Drop all stored positions so a view re-lays out from scratch. */
export function clearPositions(graph: ProcessGraph): ProcessGraph {
  return { ...graph, nodes: graph.nodes.map(({ position, ...n }) => n) };
}

export function addEdge(
  graph: ProcessGraph,
  source: string,
  target: string,
): ProcessGraph {
  if (graph.edges.some((e) => e.source === source && e.target === target)) {
    return graph;
  }
  return {
    ...graph,
    edges: [...graph.edges, { id: uid("e"), source, target }],
  };
}

export function addNode(
  graph: ProcessGraph,
  type: NodeType,
  actorId: string | null,
  position?: { x: number; y: number },
): { graph: ProcessGraph; nodeId: string } {
  const id = uid("n");
  const node: ProcessNode = {
    id,
    type,
    label: "New step",
    actorId: type === "start" || type === "end" ? null : actorId,
    ...(position ? { position } : {}),
    ...(type === "control"
      ? { control: { ...DEFAULT_CONTROL } }
      : {}),
  };
  return { graph: { ...graph, nodes: [...graph.nodes, node] }, nodeId: id };
}

export function updateNode(
  graph: ProcessGraph,
  nodeId: string,
  patch: Partial<ProcessNode>,
): ProcessGraph {
  return {
    ...graph,
    nodes: graph.nodes.map((n) => {
      if (n.id !== nodeId) return n;
      const next = { ...n, ...patch };
      if (patch.type === "start" || patch.type === "end") {
        next.actorId = null;
      }
      if (patch.type === "control" && !next.control) {
        next.control = { ...DEFAULT_CONTROL };
      }
      if (patch.type && patch.type !== "control") {
        delete next.control;
      }
      return next;
    }),
  };
}

export function updateControl(
  graph: ProcessGraph,
  nodeId: string,
  patch: Partial<ControlInfo>,
): ProcessGraph {
  return {
    ...graph,
    nodes: graph.nodes.map((n) =>
      n.id === nodeId
        ? {
            ...n,
            control: {
              ...DEFAULT_CONTROL,
              ...n.control,
              ...patch,
            },
          }
        : n,
    ),
  };
}

export function deleteNode(graph: ProcessGraph, nodeId: string): ProcessGraph {
  return {
    ...graph,
    nodes: graph.nodes.filter((n) => n.id !== nodeId),
    edges: graph.edges.filter((e) => e.source !== nodeId && e.target !== nodeId),
    // Open points about a deleted step become points about the whole process.
    ...(graph.openPoints
      ? {
          openPoints: graph.openPoints.map((p) =>
            p.nodeId === nodeId ? { ...p, nodeId: null } : p,
          ),
        }
      : {}),
  };
}

/** Keep the original question with its dated response. */
export function resolveOpenPoint(graph: ProcessGraph, pointId: string, response: string): ProcessGraph {
  if (!response.trim()) return graph;
  const resolution = { response: response.trim(), date: new Date().toISOString() };
  return {
    ...graph,
    openPoints: (graph.openPoints ?? []).map((point) =>
      point.id === pointId ? { ...point, resolution } : point,
    ),
  };
}

export function updateEdge(
  graph: ProcessGraph,
  edgeId: string,
  patch: Partial<ProcessEdge>,
): ProcessGraph {
  return {
    ...graph,
    edges: graph.edges.map((edge) =>
      edge.id === edgeId ? { ...edge, ...patch } : edge,
    ),
  };
}

export function deleteEdge(graph: ProcessGraph, edgeId: string): ProcessGraph {
  return {
    ...graph,
    edges: graph.edges.filter((edge) => edge.id !== edgeId),
  };
}

export function setTitle(graph: ProcessGraph, title: string): ProcessGraph {
  return { ...graph, title };
}

export function addActor(
  graph: ProcessGraph,
  name = "New actor",
): { graph: ProcessGraph; actorId: string } {
  const id = uid("a");
  return {
    graph: { ...graph, actors: [...graph.actors, { id, name }] },
    actorId: id,
  };
}

export function updateActor(
  graph: ProcessGraph,
  actorId: string,
  patch: Partial<Pick<Actor, "name" | "description">>,
): ProcessGraph {
  return {
    ...graph,
    actors: graph.actors.map((a) =>
      a.id === actorId ? { ...a, ...patch } : a,
    ),
  };
}

/** Move an actor (and therefore its swimlane) up (-1) or down (+1) in order. */
export function moveActor(
  graph: ProcessGraph,
  actorId: string,
  dir: -1 | 1,
): ProcessGraph {
  const index = graph.actors.findIndex((a) => a.id === actorId);
  if (index === -1) return graph;
  const target = index + dir;
  if (target < 0 || target >= graph.actors.length) return graph;
  const actors = [...graph.actors];
  [actors[index], actors[target]] = [actors[target], actors[index]];
  return { ...graph, actors };
}

/**
 * Delete an actor, reassigning its nodes to the first remaining actor so the
 * graph stays valid (process nodes require a real actorId). No-op if it is the
 * only actor and any non-terminal node would be orphaned.
 */
export function deleteActor(graph: ProcessGraph, actorId: string): ProcessGraph {
  const remaining = graph.actors.filter((a) => a.id !== actorId);
  const ownsNonTerminal = graph.nodes.some(
    (n) => n.actorId === actorId && n.type !== "start" && n.type !== "end",
  );
  if (ownsNonTerminal && remaining.length === 0) return graph;
  const fallback = remaining[0]?.id ?? null;
  return {
    ...graph,
    actors: remaining,
    nodes: graph.nodes.map((n) =>
      n.actorId === actorId ? { ...n, actorId: fallback } : n,
    ),
  };
}
