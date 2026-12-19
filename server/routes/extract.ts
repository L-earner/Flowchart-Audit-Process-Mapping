import { mappingStore } from "../db.ts";
import type { MappingResult } from "../lib/mappingStore.ts";
import { Router } from "express";
import multer from "multer";
import { extractGraph, refineGraph } from "../lib/llm.ts";
import type { ExtractInput } from "../lib/inputs.ts";
import { fileToInput } from "../lib/documents.ts";
import {
  normalizeProcessGraph,
  validateProcessGraph,
  type ProcessGraph,
} from "@shared/processGraph.ts";
import { demoModeGuard } from "../lib/demoMode.ts";

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 25 * 1024 * 1024 }, // 25 MB per file
});

export const extractRouter = Router();

// A browser can recover an interrupted submission without repeating the AI call.
// The random capability stays in request bodies, never URLs or access logs.
extractRouter.post("/result", demoModeGuard, async (req, res) => {
  res.set("Cache-Control", "no-store");
  const ticket = req.body?.ticket;
  let result;
  try {
    result = typeof ticket === "string" ? await mappingStore.read(ticket) : undefined;
  } catch {
    return res.status(503).json({ error: "Mapping results are temporarily unavailable." });
  }
  if (!result) return res.status(410).json({ error: "The mapping result is unavailable. Please submit again." });
  if (result === "pending") return res.status(202).json({ pending: true });
  return res.status("error" in result ? 500 : 200).json(result);
});

/**
 * POST /api/extract
 * multipart/form-data: optional `text` field + any number of `files`.
 * Returns the extracted ProcessGraph.
 */
extractRouter.post("/", demoModeGuard, upload.array("files"), async (req, res) => {
  try {
    const inputs: ExtractInput[] = [];

    const text = typeof req.body?.text === "string" ? req.body.text.trim() : "";
    if (text) inputs.push({ kind: "text", text });

    const files = (req.files as Express.Multer.File[] | undefined) ?? [];
    for (const f of files) {
      try {
        inputs.push(await fileToInput(f));
      } catch (err) {
        // An unreadable or unsupported upload is the caller's problem, not a server fault.
        return res.status(400).json({ error: (err as Error).message });
      }
    }

    if (inputs.length === 0) {
      return res
        .status(400)
        .json({ error: "Provide some text or at least one file to extract from." });
    }

    const model = typeof req.body?.model === "string" ? req.body.model : undefined;
    const ticket = req.body?.ticket;
    if (!ticket) return res.json({ graph: await extractGraph(inputs, model) });
    if (typeof ticket !== "string" || !/^[a-f0-9-]{36}$/.test(ticket)) {
      return res.status(400).json({ error: "Invalid mapping request." });
    }
    res.set("Cache-Control", "no-store");
    let owner;
    try {
      owner = await mappingStore.reserve(ticket);
    } catch {
      return res.status(503).json({ error: "Mapping storage is temporarily unavailable." });
    }
    if (owner === "duplicate") return res.status(202).json({ pending: true });
    if (owner === "busy") return res.status(503).json({ error: "Mapping is busy. Please try again shortly." });

    let result: MappingResult;
    // Only switch to polling on the single-server Replit development preview.
    // Autoscale requests may land on another instance.
    const poll = setTimeout(() => {
      if (process.env.REPLIT_DEV_DOMAIN && !process.env.REPLIT_DEPLOYMENT && !res.destroyed) {
        res.status(202).json({ pending: true });
      }
    }, 10_000).unref();
    try {
      result = { graph: await extractGraph(inputs, model) };
    } catch (err) {
      result = { error: (err as Error).message };
    } finally {
      clearTimeout(poll);
    }
    try {
      await mappingStore.finish(ticket, owner, result);
    } catch {
      // A storage failure should not prevent direct delivery of the map.
      console.error("Could not cache mapping result");
    }
    if (!res.writableEnded && !res.destroyed) {
      res.status("error" in result ? 500 : 200).json(result);
    }
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

/**
 * POST /api/extract/refine
 * JSON: { graph: ProcessGraph, transcriptChunk: string }
 * Returns the updated ProcessGraph for live transcript or explicit instructions.
 */
extractRouter.post("/refine", demoModeGuard, async (req, res) => {
  try {
    const { graph, transcriptChunk, model } = req.body as {
      graph?: ProcessGraph;
      transcriptChunk?: string;
      model?: string;
    };
    if (!transcriptChunk || !transcriptChunk.trim()) {
      return res.status(400).json({ error: "transcriptChunk is required." });
    }
    const normalizedGraph = graph ? normalizeProcessGraph(graph) : undefined;
    if (normalizedGraph) {
      const { ok, errors } = validateProcessGraph(normalizedGraph);
      if (!ok) {
        return res
          .status(400)
          .json({ error: `Invalid current graph: ${errors.join("; ")}` });
      }
    }

    const base: ProcessGraph = normalizedGraph ?? {
      title: "Untitled process",
      actors: [],
      nodes: [],
      edges: [],
    };
    const updated = await refineGraph(base, transcriptChunk, model);
    res.json({ graph: updated });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});
