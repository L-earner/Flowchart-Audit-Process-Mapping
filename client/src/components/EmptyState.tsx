interface EmptyStateProps {
  demoMode: boolean;
  keyMissing: boolean;
  onOpenSample: () => void;
}

/** The canvas before there's a map: a sample to explore. */
export default function EmptyState({ demoMode, keyMissing, onOpenSample }: EmptyStateProps) {
  if (demoMode) {
    return (
      <div className="pf-empty">
        <h1>Explore an example process map</h1>
        <p>Open an example from Maps. You can move steps and try edits; nothing here is saved.</p>
      </div>
    );
  }
  return (
    <div className="pf-empty">
      <EmptyArt />
      <h1>Map your walkthrough</h1>
      <p>
        Turn walkthrough notes into an editable process map. Review controls and follow-up questions,
        then download an Excel risk and control matrix or a Word narrative.
      </p>
      <button type="button" className="pf-secondary pf-sample-link" onClick={onOpenSample}>
        Explore the purchase-to-pay example
      </button>
      {keyMissing && (
        <p className="pf-empty-note">
          The example works without an AI connection.
        </p>
      )}
    </div>
  );
}

/** A tiny process map: start, step, decision, control — in the map's own colours. */
function EmptyArt() {
  return (
    <svg className="pf-empty-art" width="236" height="64" viewBox="0 0 236 64" fill="none" aria-hidden="true">
      <rect x="1" y="21" width="40" height="22" rx="11" fill="#fff" stroke="#9CC5B0" strokeWidth="1.5" />
      <circle cx="14" cy="32" r="3" fill="#2F7D5B" />
      <path d="M41 32h18" stroke="#8E98A6" strokeWidth="1.5" />
      <rect x="60" y="17" width="54" height="30" rx="5" fill="#fff" stroke="#C9CFD8" strokeWidth="1.5" />
      <path d="M68 28h30M68 35h20" stroke="#C9CFD8" strokeWidth="2" strokeLinecap="round" />
      <path d="M114 32h16" stroke="#8E98A6" strokeWidth="1.5" />
      <rect x="138" y="20" width="17" height="17" rx="3" transform="rotate(45 146.5 28.5)" fill="#F4F0FA" stroke="#9B86C2" strokeWidth="1.5" />
      <path d="M159 32h16" stroke="#8E98A6" strokeWidth="1.5" />
      <rect x="176" y="13" width="58" height="38" rx="5" fill="#FBF3E6" stroke="#E2C48F" strokeWidth="1.5" />
      <path d="M185 22l3.5-1.4 3.5 1.4v3.4c0 2-1.4 3.4-3.5 4.4-2.1-1-3.5-2.4-3.5-4.4z" fill="#A8661B" />
      <path d="M197 25h28M185 37h34" stroke="#E2C48F" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}
