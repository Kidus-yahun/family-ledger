import { useState } from "react";
import { Link } from "react-router-dom";
import { api, describeError, money } from "../api";
import { useAuth } from "../auth";
import { BarChart } from "../charts";
import { useApp } from "../components/Layout";
import { DepositRow } from "../components/DepositRow";
import {
  AlertIcon,
  CheckIcon,
  ClockIcon,
  CoinsIcon,
  PlusIcon,
  RefreshIcon,
  WalletIcon,
} from "../icons";
import { Button, EmptyState, Skeleton, StatusBadge, useAsync, useToast } from "../ui";

function greeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}

export function DashboardPage() {
  const { user } = useAuth();
  const { openAdd, openDeposit, dataVersion, refresh } = useApp();
  const toast = useToast();
  const { data, loading, error, reload } = useAsync(() => api.dashboard(), [dataVersion]);
  const [busyId, setBusyId] = useState<string | null>(null);

  if (!user) return null;
  const isMother = user.role === "mother";
  const firstName = user.name.split(" ")[0];

  async function quickConfirm(id: string) {
    setBusyId(id);
    try {
      await api.confirmDeposit(id);
      toast("Deposit confirmed.");
      refresh();
    } catch (err) {
      toast(describeError(err), "error");
    } finally {
      setBusyId(null);
    }
  }

  const todayLabel = new Date().toLocaleDateString("en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
  });

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <p className="eyebrow">{todayLabel}</p>
          <h1>
            {greeting()}, {firstName}
          </h1>
          <p className="page-sub">
            {isMother
              ? "Confirm what you receive and keep the family record accurate."
              : "Record the daily deposit and see what has been confirmed."}
          </p>
        </div>
        <Button onClick={openAdd} icon={<PlusIcon size={18} />} className="page-head-action">
          Add deposit
        </Button>
      </header>

      {error ? (
        <div className="banner banner-error">
          <AlertIcon size={18} />
          <span>{error}</span>
          <Button variant="ghost" size="sm" onClick={reload} icon={<RefreshIcon size={15} />}>
            Retry
          </Button>
        </div>
      ) : null}

      {!data ? (
        <>
          <div className="stat-grid">
            {[0, 1, 2, 3].map((key) => (
              <Skeleton key={key} className="skeleton-card" />
            ))}
          </div>
          <Skeleton className="skeleton-chart" />
        </>
      ) : (
        <>
          <div className="stat-grid">
            <article className="stat-card stat-card-dark">
              <div className="stat-icon">
                <WalletIcon size={20} />
              </div>
              <p className="stat-label">{isMother ? "Received this month" : "Deposited this month"}</p>
              <p className="stat-value">{money(data.totals.month_deposited)}</p>
              <p className="stat-foot">
                {new Date(`${data.month}-01T12:00:00`).toLocaleDateString("en-GB", { month: "long" })} ·{" "}
                {data.totals.month_count} deposits
              </p>
            </article>

            <article className="stat-card">
              <div className="stat-icon stat-icon-green">
                <CheckIcon size={20} />
              </div>
              <p className="stat-label">Total confirmed</p>
              <p className="stat-value">{money(data.totals.total_confirmed)}</p>
              <p className="stat-foot">{data.totals.count_confirmed} confirmed deposits</p>
            </article>

            <article className="stat-card">
              <div className="stat-icon stat-icon-amber">
                <ClockIcon size={20} />
              </div>
              <p className="stat-label">Waiting for confirmation</p>
              <p className="stat-value">{money(data.totals.total_pending)}</p>
              <p className="stat-foot">{data.totals.count_pending} pending entries</p>
            </article>

            <article className="stat-card">
              <div className="stat-icon stat-icon-blue">
                <CoinsIcon size={20} />
              </div>
              <p className="stat-label">All deposits</p>
              <p className="stat-value">{data.totals.count}</p>
              <p className="stat-foot">{money(data.totals.total_recorded)} recorded in total</p>
            </article>
          </div>

          <article className="card chart-card">
            <div className="card-head">
              <div>
                <h2>Monthly deposits</h2>
                <p className="card-sub">The last 12 months, in Ethiopian Birr</p>
              </div>
              <div className="legend">
                <span className="legend-item">
                  <i className="legend-swatch" />
                  Deposited
                </span>
                <span className="legend-item">
                  <i className="legend-swatch legend-swatch-confirmed" />
                  Confirmed
                </span>
              </div>
            </div>
            <BarChart
              data={data.monthly_chart.map((point) => ({
                label: point.label,
                deposited: Number.parseFloat(point.deposited),
                confirmed: Number.parseFloat(point.confirmed),
              }))}
            />
          </article>

          <div className="dash-columns">
            <article className="card">
              <div className="card-head">
                <h2>Recent transactions</h2>
                <Link to="/history" className="link-btn">
                  View all
                </Link>
              </div>
              {data.recent.length === 0 ? (
                <EmptyState
                  icon={<WalletIcon size={22} />}
                  title="No deposits yet"
                  text="The first deposit will appear here."
                  action={
                    <Button size="sm" onClick={openAdd} icon={<PlusIcon size={15} />}>
                      Add deposit
                    </Button>
                  }
                />
              ) : (
                <div className="tx-list">
                  {data.recent.map((deposit) => (
                    <DepositRow key={deposit.id} deposit={deposit} onClick={() => openDeposit(deposit)} />
                  ))}
                </div>
              )}
            </article>

            <article className="card">
              <div className="card-head">
                <h2>{isMother ? "Confirm what you received" : "Waiting for confirmation"}</h2>
                <span className="count-pill">{data.totals.count_pending}</span>
              </div>
              {data.pending_queue.length === 0 ? (
                <EmptyState
                  icon={<CheckIcon size={22} />}
                  title="All caught up"
                  text="No deposit is waiting for confirmation."
                />
              ) : (
                <div className="pending-list">
                  {data.pending_queue.map((deposit) => (
                    <div key={deposit.id} className="pending-item">
                      <div className="pending-main">
                        <span className="tx-amount">{money(deposit.amount)}</span>
                        <span className="tx-sub">
                          {new Date(`${deposit.date}T12:00:00`).toLocaleDateString("en-GB", {
                            day: "numeric",
                            month: "short",
                          })}{" "}
                          · from {deposit.recorded_by.name}
                        </span>
                        {deposit.description ? <span className="pending-note">{deposit.description}</span> : null}
                      </div>
                      <div className="pending-actions">
                        {deposit.can_confirm ? (
                          <Button
                            size="sm"
                            variant="success"
                            loading={busyId === deposit.id}
                            onClick={() => void quickConfirm(deposit.id)}
                            icon={<CheckIcon size={14} />}
                          >
                            Confirm
                          </Button>
                        ) : (
                          <StatusBadge status={deposit.status} />
                        )}
                        <Button size="sm" variant="ghost" onClick={() => openDeposit(deposit)}>
                          Review
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </article>
          </div>
        </>
      )}
      {loading && data ? <div className="loading-line" aria-hidden="true" /> : null}
    </div>
  );
}
