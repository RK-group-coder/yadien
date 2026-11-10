import type { ReactNode } from "react";

/** Shared visual language only: each area retains its own routes and permissions. */
export default function PillNavContent({ label, icon, badge }: {
  label: string;
  icon?: ReactNode;
  badge?: number;
}) {
  return (
    <span className="ath-pill-content">
      {icon && <span className="ath-pill-icon" aria-hidden="true">{icon}</span>}
      <span className="ath-pill-label-stack">
        <span className="ath-pill-label">{label}</span>
        <span className="ath-pill-label-hover" aria-hidden="true">{label}</span>
      </span>
      {!!badge && <span className="ath-pill-badge">{badge}</span>}
    </span>
  );
}
