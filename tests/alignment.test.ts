import assert from "node:assert/strict";
import { test } from "node:test";
import { snapPosition } from "../client/src/lib/alignment.ts";
import { layout, previewDragEdges } from "../client/src/lib/layout.ts";
import { tinyGraph } from "./helpers.ts";

test("different-sized cards align at their handles on both axes", () => {
  const centers = new Map([
    ["s", { x: 170, y: 24 }],
    ["p", { x: 175, y: 215 }],
    ["e", { x: 500, y: 208 }],
  ]);
  assert.deepEqual(
    snapPosition("p", { x: 80, y: 175 }, tinyGraph().edges, (id) => centers.get(id), 1),
    { x: 75, y: 168 },
  );
});

test("snap tolerance is ten screen pixels regardless of zoom", () => {
  for (const zoom of [0.25, 1, 2]) {
    const position = { x: 10 / zoom, y: 11 / zoom };
    const next = snapPosition("s", position, tinyGraph().edges,
      (id) => id === "s" ? position : { x: 0, y: 0 }, zoom);
    assert.deepEqual(next, { x: 0, y: position.y });
  }
});

test("choose the closest connected neighbor and ignore self-loops and missing handles", () => {
  const graph = tinyGraph();
  graph.edges.push({ id: "loop", source: "p", target: "p" });
  const x = new Map([["p", 10], ["s", 2], ["e", 13], ["unrelated", 11]]);
  const center = (id: string) => x.has(id) ? { x: x.get(id)!, y: 0 } : undefined;
  const snap = () => snapPosition("p", { x: 10, y: 0 }, graph.edges, center, 1);
  assert.equal(snap().x, 13);
  x.delete("e");
  assert.equal(snap().x, 2);
  x.delete("p");
  assert.equal(snap().x, 10);
});

test("dragging across the start card previews a horizontal connector before release", () => {
  const { nodes, edges } = layout(tinyGraph(), "flowchart");
  const start = nodes.find((n) => n.id === "s")!;
  const step = nodes.find((n) => n.id === "p")!;
  step.dragging = true;
  step.position = { x: start.position.x + 300, y: start.position.y - 16 };
  const [preview] = previewDragEdges(nodes, edges, "flowchart");
  assert.equal(preview.sourceHandle, "r");
  assert.equal(preview.targetHandle, "l");
  assert.equal(edges[0].sourceHandle, "b");
  step.dragging = false;
  assert.equal(previewDragEdges(nodes, edges, "flowchart"), edges);
});

test("swimlane drop preserves alignment of a 48px terminal and an 80px step", () => {
  const graph = tinyGraph();
  const start = layout(graph, "swimlane").nodes.find((n) => n.id === "s")!;
  const y = start.position.y + 24 - 40;
  graph.nodes[1].position = { x: 420, y };
  const dropped = layout(graph, "swimlane").nodes.find((n) => n.id === "p")!;
  assert.equal(dropped.position.y, y);
});
