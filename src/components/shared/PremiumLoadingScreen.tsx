export function PremiumLoadingScreen({ label = "Loading Campus Duty" }: { label?: string }) {
  return (
    <main className="cd-loading" role="status" aria-label={label}>
      <div className="cd-loading__center">
        <img src="/logo.svg" width={88} height={88} alt="" className="cd-loading__logo" />
        <p className="cd-loading__name">Campus Duty</p>
        <p className="cd-loading__sub">Student planner</p>
        <div className="cd-loading__track" aria-hidden="true"><span /></div>
      </div>
    </main>
  );
}
