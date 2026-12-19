import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  flagChangedSources,
  normalizeProcessGraph,
  sourceLabel,
  validateProcessGraph,
  type ControlInfo,
} from "@shared/processGraph.ts";
import { reviewEvidence } from "../server/lib/llm.ts";
import { assessGraph, reviewSummary } from "../client/src/lib/graphQuality.ts";
import { buildRcm, buildStepList, rcmToCsv } from "../client/src/lib/rcm.ts";
import { buildNarrative } from "../client/src/lib/narrative.ts";
import { assignControlIds } from "../client/src/lib/controlIds.ts";
import { parseImportedDiagram } from "../client/src/lib/importJson.ts";
import { resolveOpenPoint, updateNode, applyPositions } from "../client/src/lib/graphEdit.ts";
import { sampleGraph, tinyGraph } from "./helpers.ts";

test("legacy classifications retain only the dimension recorded and never infer a missing method", () => {
  for (const [old, risk, purpose, method] of [
    ["manual", "Not specified.", "unknown", "unknown"],
    ["manual", "Fraud", "unknown", "manual"],
    ["automated", "Errors", "unknown", "automated"],
    ["preventive", "Errors", "preventive", "unknown"],
    ["detective", "Errors", "detective", "unknown"],
  ]) {
    const graph = tinyGraph();
    const legacy = { controlType: old, riskAddressed: risk } as ControlInfo;
    graph.nodes[1] = { ...graph.nodes[1], type: "control", control: legacy };
    const migrated = normalizeProcessGraph(graph);
    const control = migrated.nodes[1].control!;
    assert.equal(control.controlType, purpose);
    assert.equal(control.executionMethod, method);
    assert.equal(normalizeProcessGraph(migrated), migrated);
    assert.equal(validateProcessGraph(migrated).ok, true);
    assert.match(reviewSummary(migrated).status, /Draft/);
  }
});

test("unknown controls remain editable drafts and appear consistently in the working papers", () => {
  const graph = tinyGraph();
  graph.nodes[1].type = "control";
  const draft = normalizeProcessGraph(graph);
  assert.match(assessGraph(draft).warnings[0].message, /purpose, method, risk, frequency/);
  assert.equal(buildRcm(draft)[0].risk, "Not recorded");
  assert.doesNotMatch(buildNarrative(draft).steps[1].text, /manual/);
  const sample = sampleGraph();
  const po = buildRcm(sample).find((r) => r.controlId === "C-02")!;
  assert.equal(po.executionMethod, "automated");
  assert.equal(po.controlType, "preventive");
  assert.match(buildNarrative(sample).steps[Number(po.step) - 1].text, /C-02 .*preventive, automated/);
});

test("duplicate control references cannot be imported or accepted as ready", () => {
  const graph = assignControlIds(sampleGraph());
  graph.nodes.find((n) => n.id === "po_check")!.control!.controlId = " c-01 ";
  assert.throws(() => parseImportedDiagram(JSON.stringify(graph)), /Duplicate control ID/);
  assert.match(reviewSummary(graph).warnings.join(), /duplicate control ID/);
});

test("detects disconnected islands, trapped cycles, dead ends and duplicate branch labels", () => {
  const graph = tinyGraph();
  graph.nodes.push(...["a", "b"].map((id) => ({ ...graph.nodes[1], id, label: id })));
  graph.edges.push({ id: "ab", source: "a", target: "b" });
  const warnings = () => reviewSummary(graph).warnings.join();
  assert.match(warnings(), /a — unreachable/);
  graph.nodes[1].type = "decision";
  graph.edges[1].label = "Yes";
  graph.edges.push({ id: "pa", source: "p", target: "a", label: " yes " });
  assert.match(warnings(), /b — no route/);
  assert.match(warnings(), /distinct, labelled/);
  graph.edges[3].label = "No";
  graph.edges.push({ id: "ba", source: "b", target: "a" });
  assert.match(warnings(), /a — no route/);
  graph.edges[4].target = "p";
  assert.equal(warnings(), "");
});

test("only source text establishes a quotation match, and material changes invalidate support", () => {
  const graph = sampleGraph();
  const text = readFileSync(new URL("../scripts/fixtures/p2p-walkthrough.txt", import.meta.url), "utf8");
  const matched = reviewEvidence(graph, [{ kind: "text", text, filename: "meeting.txt" }]);
  assert.equal(matched.nodes.find((n) => n.id === "approve_req")!.sourceMatch, "meeting.txt");
  const backup = parseImportedDiagram(JSON.stringify({ graph: matched, viewMode: "swimlane" }));
  assert.equal(backup.graph.nodes[2].sourceMatch, undefined);
  const moved = flagChangedSources(matched, applyPositions(matched, { approve_req: { x: 1, y: 2 } }));
  const edited = flagChangedSources(moved, updateNode(moved, "approve_req", { label: "Changed" }));
  assert.match(buildStepList(moved)[2].support, /Text matched in meeting.txt/);
  assert.match(buildStepList(edited)[2].support, /Step changed/);
  const unverified = reviewEvidence(matched, [{ kind: "pdf", data: "example" }]);
  assert.equal(sourceLabel(unverified.nodes[2]), "Unverified quotation");
});

test("refinement preserves responses even after step removal and cannot close other questions", () => {
  const graph = sampleGraph();
  const id = "op_approval_limits";
  assert.equal(resolveOpenPoint(graph, id, "  "), graph);
  const resolved = resolveOpenPoint(graph, id, "Confirmed on file");
  const revision = tinyGraph();
  revision.openPoints = [{ ...resolved.openPoints!.find((p) => p.id === id)!, id: "new", question: "New?", nodeId: "p" }];
  const updated = reviewEvidence(revision, [], resolved);
  const point = updated.openPoints!.find((p) => p.id === id)!;
  assert.equal(point.nodeId, null);
  assert.equal(point.resolution?.response, "Confirmed on file");
  assert.equal(updated.openPoints!.find((p) => p.id === "new")?.resolution, undefined);
  assert.equal(reviewSummary(updated).outstanding, 5);
  assert.ok(buildNarrative(updated).openPoints.some((p) => p.response.includes("Confirmed on file")));
});

test("CSV treats formula-like text as literal content", () => {
  const graph = updateNode(sampleGraph(), "po_check", { label: "=1+1" });
  assert.match(rcmToCsv(buildRcm(graph)), /'=1\+1/);
});
