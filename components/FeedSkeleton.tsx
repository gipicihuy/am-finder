import { BackIcon } from "@/components/PresetFeed";

export function FeedSkeleton({
  label,
  backLabel,
  onBack,
}: {
  label: string;
  backLabel: string;
  onBack: () => void;
}) {
  return (
    <div className="feed-root feed-skeleton" data-theme="dark" role="status" aria-label={label}>
      <section className="feed-page">
        <div className="feed-media" aria-hidden="true">
          <span className="feed-skeleton-sweep" />
        </div>
        <div className="feed-scrim" aria-hidden="true" />
        <div className="feed-bottom" aria-hidden="true">
          <div className="feed-meta">
            <span className="feed-skeleton-block feed-skeleton-avatar" />
            <span className="feed-skeleton-block feed-skeleton-handle" />
            <span className="feed-skeleton-block feed-skeleton-chip" />
          </div>
          <div className="feed-skeleton-caption">
            <span className="feed-skeleton-block feed-skeleton-line" />
            <span className="feed-skeleton-block feed-skeleton-line is-short" />
          </div>
          <span className="feed-skeleton-block feed-skeleton-cta" />
        </div>
      </section>
      <button type="button" className="feed-back" aria-label={backLabel} onClick={onBack}>
        <BackIcon />
      </button>
    </div>
  );
}
