import { useEffect, useState } from "react";
import type { ProcessGraph, ProcessNode, NodeType, ControlType, ExecutionMethod } from "../types";
import { NODE_TYPES, CONTROL_PURPOSES, EXECUTION_METHODS, sourceLabel } from "../types";

const TYPE_LABEL: Record<NodeType, string> = {
  start: "Start",
  end: "End",
  process: "Step",
  decision: "Decision",
  control: "Control",
  system: "Automated step",
};

interface NodeInspectorProps {
  graph: ProcessGraph;
  node: ProcessNode;
  onPatch: (patch: Partial<ProcessNode>) => void;
  onPatchControl: (patch: Partial<NonNullable<ProcessNode["control"]>>) => void;
  onDelete: () => void;
}

export default function NodeInspector({
  graph,
  node,
  onPatch,
  onPatchControl,
  onDelete: _onDelete,
}: NodeInspectorProps) {
  const nodePoints = (graph.openPoints ?? []).filter((p) => !p.resolution && p.nodeId === node.id);
  return (
    <div className="pf-inspector">
      <label>Name</label>
      <input
        value={node.label}
        onChange={(e) => onPatch({ label: e.target.value })}
      />

      <label>Type</label>
      <select
        value={node.type}
        onChange={(e) => onPatch({ type: e.target.value as NodeType })}
      >
        {NODE_TYPES.map((t) => (
          <option key={t} value={t}>
            {TYPE_LABEL[t]}
          </option>
        ))}
      </select>

      <label>Lane</label>
      <select
        disabled={node.type === "start" || node.type === "end"}
        value={node.actorId ?? ""}
        onChange={(e) => onPatch({ actorId: e.target.value || null })}
      >
        <option value="" disabled>{node.type === "start" || node.type === "end" ? "No owner needed" : "Choose a lane"}</option>
        {graph.actors.map((a) => (
          <option key={a.id} value={a.id}>
            {a.name}
          </option>
        ))}
      </select>

      {node.source && (
        <div className="pf-source-quote">
          <span>{sourceLabel(node)}</span>
          <blockquote>“{node.source}”</blockquote>
        </div>
      )}

      {nodePoints.length > 0 && (
        <div className="pf-inspector-points">
          <span>Open {nodePoints.length === 1 ? "point" : "points"} on this step</span>
          <ul>
            {nodePoints.map((p) => (
              <li key={p.id}>{p.question}</li>
            ))}
          </ul>
        </div>
      )}

      <label>Description</label>
      <textarea
        rows={3}
        value={node.description ?? ""}
        onChange={(e) => onPatch({ description: e.target.value })}
      />

      {node.type === "control" && (
        <div className="pf-control-edit">
          <h4>Control details</h4>
          <label>Control ID</label>
          <ControlIdInput
            key={node.id}
            value={node.control?.controlId ?? ""}
            inUse={(id) => graph.nodes.some((n) => n.id !== node.id &&
              n.control?.controlId?.trim().toUpperCase() === id.toUpperCase())}
            onCommit={(controlId) => onPatchControl({ controlId })}
          />
          <label htmlFor="control-purpose">Control purpose</label>
          <select
            id="control-purpose"
            value={node.control?.controlType ?? "unknown"}
            onChange={(e) =>
              onPatchControl({ controlType: e.target.value as ControlType })
            }
          >
            {CONTROL_PURPOSES.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>

          <label htmlFor="control-method">Execution method</label>
          <select
            id="control-method"
            value={node.control?.executionMethod ?? "unknown"}
            onChange={(e) => onPatchControl({ executionMethod: e.target.value as ExecutionMethod })}
          >
            {EXECUTION_METHODS.map((method) => <option key={method}>{method}</option>)}
          </select>

          <label>Risk addressed</label>
          <textarea
            rows={2}
            value={node.control?.riskAddressed ?? ""}
            onChange={(e) => onPatchControl({ riskAddressed: e.target.value })}
          />

          <label>Frequency</label>
          <input
            value={node.control?.frequency ?? ""}
            placeholder="e.g. per transaction, monthly"
            onChange={(e) => onPatchControl({ frequency: e.target.value })}
          />
        </div>
      )}
    </div>
  );
}

/**
 * Edited as a draft and committed on blur/Enter: committing every keystroke
 * would let auto-numbering refill the field the moment it's cleared.
 */
function ControlIdInput({ value, inUse, onCommit }: { value: string; inUse: (id: string) => boolean; onCommit: (v: string) => void }) {
  const [duplicate, setDuplicate] = useState(false);
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const commit = () => {
    const next = draft.trim();
    if (next && inUse(next)) {
      setDuplicate(true);
      setDraft(value);
      return;
    }
    if (next && next !== value) onCommit(next);
    else setDraft(value);
  };
  return (
    <>
      <input
        aria-label="Control ID"
        value={draft}
        placeholder="e.g. C-01"
        title="Reference used in the Risk & Control Matrix. Leave as-is to keep auto-numbering."
        onChange={(e) => { setDraft(e.target.value); setDuplicate(false); }}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") (e.target as HTMLInputElement).blur();
          if (e.key === "Escape") setDraft(value);
        }}
      />
      {duplicate && <p className="pf-warn" role="alert">That ID is already in use. The original ID was kept.</p>}
    </>
  );
}
