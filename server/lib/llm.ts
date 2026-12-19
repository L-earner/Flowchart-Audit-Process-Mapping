import { flagChangedSources, normalizeProcessGraph, type ProcessGraph } from "@shared/processGraph.ts";
import { DEFAULT_MODEL_ID, providerFor } from "@shared/models.ts";
import type { ExtractInput } from "./inputs.ts";
import { SYSTEM_PROMPT, REFINE_ADDENDUM } from "./prompts.ts";
import { generateGraphGemini } from "./providers/gemini.ts";
import { generateGraphOpenRouter } from "./providers/openrouter.ts";

function resolveModel(modelId?: string): string {
  return modelId && modelId.trim() ? modelId : (process.env.LLM_MODEL ?? DEFAULT_MODEL_ID);
}

async function generate(
  model: string,
  system: string,
  inputs: ExtractInput[],
): Promise<ProcessGraph> {
  return providerFor(model) === "openrouter"
    ? generateGraphOpenRouter(model, system, inputs)
    : generateGraphGemini(model, system, inputs);
}

/** Extract a fresh process graph from one or more inputs. */
export async function extractGraph(
  inputs: ExtractInput[],
  modelId?: string,
): Promise<ProcessGraph> {
  return reviewEvidence(await generate(resolveModel(modelId), SYSTEM_PROMPT, inputs), inputs);
}

/** Apply a transcript chunk or explicit editing instruction to an existing graph. */
export async function refineGraph(
  current: ProcessGraph,
  instruction: string,
  modelId?: string,
): Promise<ProcessGraph> {
  const inputs: ExtractInput[] = [
    {
      kind: "text",
      text:
        "Current graph JSON:\n" +
        JSON.stringify(current) +
        "\n\nRequested update or new walkthrough information:\n" +
        instruction +
        "\n\nApply the request to the current graph and return the full updated process graph as JSON.",
    },
  ];
  const updated = await generate(resolveModel(modelId), SYSTEM_PROMPT + REFINE_ADDENDUM, inputs);
  return reviewEvidence(updated, [{ kind: "text", text: instruction, filename: "Update notes" }], current);
}

/** Match only against actual text, never the graph JSON sent with a refinement. */
export function reviewEvidence(graph: ProcessGraph, inputs: ExtractInput[], previous?: ProcessGraph): ProcessGraph {
  const flat = (s: string) => s.replace(/\s+/g, " ").trim();
  const sources = inputs.filter((i) => i.kind === "text").map((i) => ({
    name: i.filename || "Walkthrough notes",
    text: flat(i.filename ? i.text.replace(`# ${i.filename}\n\n`, "") : i.text),
  }));
  const prior = new Map(previous?.nodes.map((n) => [n.id, n]));
  const nodes = graph.nodes.map(({ sourceMatch, sourceChanged, ...node }) => {
    const before = prior.get(node.id);
    const source = node.source?.trim() || before?.source;
    if (!source) return node;
    if (before?.source === source) {
      return { ...node, source, sourceMatch: before.sourceMatch, sourceChanged: before.sourceChanged };
    }
    return { ...node, source, sourceMatch: sources.find((s) => s.text.includes(flat(source)))?.name };
  });

  // Model outputs cannot close, rewrite or drop an auditor's questions.
  const log = previous?.openPoints ?? [];
  const additions = graph.openPoints?.filter((p) =>
    !log.some((old) => old.id === p.id || (old.question === p.question && old.nodeId === p.nodeId)),
  ).map(({ resolution, ...p }) => p);
  const result = normalizeProcessGraph({
    ...graph, nodes,
    ...(log.length || additions ? { openPoints: [...log, ...(additions ?? [])] } : {}),
  });
  return previous ? flagChangedSources(previous, result) : result;
}
