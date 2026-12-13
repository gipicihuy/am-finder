export function CandSkeleton() {
  return (
    <div className="cand-tile cand-skeleton" aria-hidden="true">
      <span className="cand-thumb is-grid cand-skeleton-thumb" />
      <span className="cand-body">
        <span className="cand-name">
          <span className="cand-avatar cand-skeleton-avatar" />
          <span className="cand-skeleton-line cand-skeleton-handle" />
        </span>
        <span className="cand-skeleton-line cand-skeleton-desc" />
        <span className="cand-skeleton-line cand-skeleton-desc is-short" />
        <span className="cand-skeleton-chip" />
      </span>
    </div>
  );
}
