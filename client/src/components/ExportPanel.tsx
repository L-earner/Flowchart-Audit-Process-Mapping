import { reviewSummary } from "../lib/graphQuality";
import { useState } from "react";
import type { ProcessGraph } from "../types";
import { exportRcmCsv, exportRcmXlsx } from "../lib/rcm";
import { exportNarrativeDocx } from "../lib/narrative";
import Icon from "./Icon";

interface ExportPanelProps {
  graph: ProcessGraph;
  onError: (message: string) => void;
  onExportPng: () => Promise<void>;
  onExportJson: () => void;
}

/** Download working papers for the current map. */
export default function ExportPanel({
  graph,
  onError,
  onExportPng,
  onExportJson,
}: ExportPanelProps) {
  const [working, setWorking] = useState<string | null>(null);
  const controls = graph.nodes.filter((n) => n.type === "control").length;
  const { status, outstanding: points } = reviewSummary(graph);

  async function run(label: string, fn: () => Promise<void> | void) {
    setWorking(label);
    try {
      await fn();
    } catch (e) {
      onError(`Couldn't create the ${label}: ${(e as Error).message}`);
    } finally {
      setWorking(null);
    }
  }

  const items: Array<{ label: string; file: string; detail: string; action: () => Promise<void> | void }> = [
    {
      label: "Risk & Control Matrix",
      file: "Excel",
      detail: `${controls} control${controls === 1 ? "" : "s"}, numbered steps and review notes${graph.openPoints?.length ? ` with ${points} open and ${graph.openPoints.length - points} resolved` : ""}.`,
      action: () => exportRcmXlsx(graph),
    },
    {
      label: "Process narrative",
      file: "Word",
      detail: "Numbered steps in order, decisions with each branch, controls, questions and recorded responses.",
      action: () => exportNarrativeDocx(graph),
    },
    { label: "Diagram", file: "PNG", detail: "The entire map in the current view.", action: onExportPng },
    { label: "Risk & Control Matrix", file: "CSV", detail: "Plain table for importing into other tools.", action: () => exportRcmCsv(graph) },
    { label: "Map backup", file: "JSON", detail: "Re-open it later with Maps, then Import.", action: onExportJson },
  ];

  const downloads = (group: typeof items) => (
    <ul className="pf-export-list">
      {group.map((item) => (
        <li key={item.label + item.file}>
          <button type="button" onClick={() => void run(`${item.label} (${item.file})`, item.action)} disabled={working !== null}>
            <span className="pf-export-file">{item.file}</span>
            <span className="pf-export-text">
              <strong>{item.label}</strong>
              <span>{item.detail}</span>
            </span>
            <span className="pf-export-go">
              {working === `${item.label} (${item.file})` ? "Creating…" : <Icon name="download" size={16} />}
            </span>
          </button>
        </li>
      ))}
    </ul>
  );

  return (
    <>
      <p className="pf-hint">{status}</p>
      <section className="pf-section">
        <h3>Download</h3>
        {downloads(items.slice(0, 3))}
        <details className="pf-disclosure">
          <summary>CSV and map backup</summary>
          {downloads(items.slice(3))}
        </details>
      </section>
    </>
  );
}
