/**
 * Reload / auth-check screen. Brand mark plus a content skeleton
 * shaped like the lists underneath, so a reload never shows a
 * blank splash and the layout does not jump when data lands.
 * The skeleton is decorative: the status label carries meaning.
 */
export function PremiumLoadingScreen({ label = "Loading Campus Duty" }: { label?: string }) {
  return (
    <main className="cd-loading" role="status" aria-label={label} data-testid="loading-skeleton">
      <div className="cd-loading__center">
        <img src="/logo.svg" width={88} height={88} alt="" className="cd-loading__logo" />
        <p className="cd-loading__name">Campus Duty</p>
        <p className="cd-loading__sub">Student planner</p>
        <div className="cd-loading__track" aria-hidden="true"><span /></div>
        <div className="cd-loading__skeleton" aria-hidden="true">
          {[0, 1, 2].map((row) => (
            <div key={row} className="cd-loading__row">
              <span className="cd-loading__avatar" />
              <span className="cd-loading__lines">
                <span className="cd-loading__line cd-loading__line--short" />
                <span className="cd-loading__line" />
                <span className="cd-loading__line cd-loading__line--mid" />
              </span>
            </div>
          ))}
        </div>
      </div>
    </main>
  );
}
