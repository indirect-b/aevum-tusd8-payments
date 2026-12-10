/** Fixed backdrop: one amber glow breathing with --breath over a dot grid. Decorative. */
export function Background() {
  return (
    <div className="page-bg" aria-hidden="true">
      <div className="breath-glow" />
      <div className="breath-glow breath-glow--low" />
    </div>
  );
}
