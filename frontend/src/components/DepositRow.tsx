import type { Deposit } from "../api";
import { dayLabel, money, timeOnly } from "../api";
import { ChevronRightIcon } from "../icons";
import { StatusBadge } from "../ui";

export function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
}

export function DepositRow({ deposit, onClick }: { deposit: Deposit; onClick?: () => void }) {
  return (
    <button type="button" className="tx-row" onClick={onClick}>
      <span className={`tx-avatar tx-avatar-${deposit.recorded_by.role}`}>
        {initials(deposit.recorded_by.name)}
      </span>
      <span className="tx-main">
        <span className="tx-title">{deposit.description || "Daily deposit"}</span>
        <span className="tx-sub">
          {deposit.recorded_by.name} · {dayLabel(deposit.date)} · {timeOnly(deposit.created_at)}
        </span>
      </span>
      <span className="tx-right">
        <span className="tx-amount">{money(deposit.amount)}</span>
        <StatusBadge status={deposit.status} />
      </span>
      <ChevronRightIcon className="tx-chevron" size={16} />
    </button>
  );
}
