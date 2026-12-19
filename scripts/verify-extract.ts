// End-to-end check of the extraction pipeline against a fixture transcript.
// Run with: npm run verify   (requires the selected provider's API key)
import "dotenv/config";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { extractGraph } from "../server/lib/llm.ts";
import { isConnected, validateProcessGraph } from "../shared/processGraph.ts";
import { DEFAULT_MODEL_ID, providerFor } from "../shared/models.ts";
import { geminiApiKey } from "../server/lib/providers/gemini.ts";

const __dirname = dirname(fileURLToPath(import.meta.url));

async function main() {
  // Model can be overridden: `LLM_MODEL=deepseek/deepseek-chat npm run verify`.
  const model = process.env.LLM_MODEL ?? DEFAULT_MODEL_ID;
  const provider = providerFor(model);
  const needKey = provider === "openrouter" ? "OPENROUTER_API_KEY" : "GEMINI_API_KEY";
  const hasKey = provider === "openrouter" ? Boolean(process.env.OPENROUTER_API_KEY) : Boolean(geminiApiKey());
  if (!hasKey) {
    console.error(`✗ ${needKey} is not set (needed for model "${model}"). Set it and re-run.`);
    process.exit(2);
  }

  const transcript = readFileSync(
    join(__dirname, "fixtures", "p2p-walkthrough.txt"),
    "utf-8",
  );

  console.log(`→ Extracting with ${provider} model "${model}"…`);
  const graph = await extractGraph([{ kind: "text", text: transcript }], model);

  const { ok, errors } = validateProcessGraph(graph);
  const flatTranscript = transcript.replace(/\s+/g, " ");
  const checks: Array<[string, boolean]> = [
    ["graph validates structurally", ok],
    ["all steps belong to one connected flow", isConnected(graph)],
    ["has a title", Boolean(graph.title)],
    ["has >= 2 actors", graph.actors.length >= 2],
    ["has >= 4 nodes", graph.nodes.length >= 4],
    ["has edges", graph.edges.length >= 3],
    [
      "has at least one decision node",
      graph.nodes.some((n) => n.type === "decision"),
    ],
    ["returns an openPoints list", Array.isArray(graph.openPoints)],
    [
      "source quotes are verbatim (where given)",
      graph.nodes.every((n) => !n.source || flatTranscript.includes(n.source.replace(/\s+/g, " ").trim())),
    ],
    [
      "most steps carry a source quote",
      graph.nodes.filter((n) => n.source).length >= Math.ceil(graph.nodes.length / 2),
    ],
  ];

  console.log(`\nTitle: ${graph.title}`);
  console.log(
    `Actors: ${graph.actors.map((a) => a.name).join(", ")}\n` +
      `Nodes: ${graph.nodes.length}  Edges: ${graph.edges.length}  ` +
      `Controls: ${graph.nodes.filter((n) => n.type === "control").length}  ` +
      `Quoted steps: ${graph.nodes.filter((n) => n.source).length}  ` +
      `Open points: ${graph.openPoints?.length ?? 0}\n`,
  );
  for (const p of graph.openPoints ?? []) {
    console.log(`  [${p.kind}] ${p.issue}\n      Ask: ${p.question}`);
  }

  let failed = false;
  for (const [name, pass] of checks) {
    console.log(`${pass ? "✓" : "✗"} ${name}`);
    if (!pass) failed = true;
  }
  if (!ok) console.error("Validation errors:", errors);

  if (failed) {
    console.error("\n✗ Verification FAILED");
    process.exit(1);
  }
  console.log("\n✓ Verification PASSED");
}

main().catch((e) => {
  console.error("✗ Error:", (e as Error).message);
  process.exit(1);
});
