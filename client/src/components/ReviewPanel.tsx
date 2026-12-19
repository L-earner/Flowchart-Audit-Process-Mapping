import type { ProcessGraph } from "../types";
import type { GraphQuality } from "../lib/graphQuality";
import OpenPointsPanel from "./OpenPointsPanel";
import Icon from "./Icon";

interface ReviewPanelProps {
  graph: ProcessGraph;
  quality: GraphQuality;
  selectedNodeId: string | null;
  onShowStep: (nodeId: string) => void;
  onResolve: (pointId: string, response: string) => void;
}

/** Map checks (structure) and the open points log (content) in one place. */
export default function ReviewPanel({ graph, quality, selectedNodeId, onShowStep, onResolve }: ReviewPanelProps) {
  return (
    <>
      <section className="pf-section">
        <h3>Map checks</h3>
        <dl className="pf-stats">
          {quality.checks.map((check) => (
            <div key={check.label} className={check.status}>
              <dt>{check.label}</dt>
              <dd>{check.value}</dd>
            </div>
          ))}
        </dl>
        {quality.warnings.length === 0 ? (
          <p className="pf-check-ok">
            <Icon name="check" size={14} /> No map issues detected by these checks.
          </p>
        ) : (
          <>
            <p className="pf-hint">
              Select a flagged step to review it.
            </p>
            <ul className="pf-check-list">
              {quality.warnings.map(({ message, nodeId }, i) => (
                <li key={i}>
                  <Icon name="alert" size={14} />
                  {nodeId ? (
                    <button type="button" className="pf-issue-link" onClick={() => onShowStep(nodeId)}>{message}</button>
                  ) : message}
                </li>
              ))}
            </ul>
          </>
        )}
      </section>
      <OpenPointsPanel graph={graph} selectedNodeId={selectedNodeId} onShowStep={onShowStep} onResolve={onResolve} />
    </>
  );
}
