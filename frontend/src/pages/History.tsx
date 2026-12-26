import { useEffect, useState } from "react";
import { api, money } from "../api";
import type { Status } from "../api";
import { useApp } from "../components/Layout";
import { DepositRow } from "../components/DepositRow";
import {
  AlertIcon,
  ChevronRightIcon,
  DownloadIcon,
  FileTextIcon,
  RefreshIcon,
  SearchIcon,
  SheetIcon,
  XIcon,
} from "../icons";
import { Button, EmptyState, Segmented, Skeleton, useAsync, useDebounced } from "../ui";

type Period = "daily" | "weekly" | "monthly" | "yearly";
type StatusFilter = "all" | Status;

const STATUS_OPTIONS: { value: StatusFilter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "pending", label: "Pending" },
  { value: "confirmed", label: "Confirmed" },
  { value: "disputed", label: "Disputed" },
];

const PERIOD_OPTIONS: { value: Period; label: string }[] = [
  { value: "daily", label: "Day" },
  { value: "weekly", label: "Week" },
  { value: "monthly", label: "Month" },
  { value: "yearly", label: "Year" },
];

const PAGE_SIZE = 10;

export function HistoryPage() {
  const { openDeposit, dataVersion } = useApp();
  const [q, setQ] = useState("");
  const [status, setStatus] = useState<StatusFilter>("all");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [period, setPeriod] = useState<Period>("monthly");
  const [page, setPage] = useState(1);
  const debouncedQ = useDebounced(q, 400);

  useEffect(() => {
    setPage(1);
  }, [debouncedQ, status, from, to]);

  const filters = {
    q: debouncedQ,
    status: status === "all" ? undefined : status,
    date_from: from || undefined,
    date_to: to || undefined,
  };
  const hasFilters = Boolean(debouncedQ || from || to || status !== "all");

  const deposits = useAsync(
    () => api.deposits({ ...filters, page, page_size: PAGE_SIZE, ordering: "-date" }),
    [debouncedQ, status, from, to, page, dataVersion],
  );
  const summary = useAsync(() => api.summary({ ...filters, period }), [
    debouncedQ,
    status,
    from,
    to,
    period,
    dataVersion,
  ]);

  const totalCount = deposits.data?.count ?? 0;
  const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE));

  function clearFilters() {
    setQ("");
    setStatus("all");
    setFrom("");
    setTo("");
  }

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <p className="eyebrow">Records</p>
          <h1>History & reports</h1>
          <p className="page-sub">Every deposit, searchable and ready to export.</p>
        </div>
        <div className="export-actions">
          <a className="btn btn-secondary btn-md" href={api.exportUrl("pdf", filters)}>
            <FileTextIcon size={17} />
            PDF
          </a>
          <a className="btn btn-secondary btn-md" href={api.exportUrl("excel", filters)}>
            <SheetIcon size={17} />
            Excel
          </a>
        </div>
      </header>

      <article className="card toolbar">
        <div className="search-box">
          <SearchIcon size={17} />
          <input
            className="input"
            type="search"
            placeholder="Search notes…"
            value={q}
            onChange={(event) => setQ(event.target.value)}
            aria-label="Search deposits"
          />
        </div>
        <div className="chip-row" role="group" aria-label="Filter by status">
          {STATUS_OPTIONS.map((option) => (
            <button
              key={option.value}
              type="button"
              className={`chip ${status === option.value ? "is-active" : ""}`}
              onClick={() => setStatus(option.value)}
            >
              {option.label}
            </button>
          ))}
        </div>
        <div className="date-row">
          <label className="date-field">
            <span>From</span>
            <input
              className="input"
              type="date"
              value={from}
              max={to || undefined}
              onChange={(event) => setFrom(event.target.value)}
            />
          </label>
          <label className="date-field">
            <span>To</span>
            <input
              className="input"
              type="date"
              value={to}
              min={from || undefined}
              onChange={(event) => setTo(event.target.value)}
            />
          </label>
          {hasFilters ? (
            <Button variant="ghost" size="sm" onClick={clearFilters} icon={<XIcon size={14} />}>
              Clear
            </Button>
          ) : null}
        </div>
      </article>

      <article className="card">
        <div className="card-head card-head-wrap">
          <div>
            <h2>Summary</h2>
            <p className="card-sub">Grouped totals for the selected period</p>
          </div>
          <Segmented
            options={PERIOD_OPTIONS}
            value={period}
            onChange={setPeriod}
            ariaLabel="Summary period"
          />
        </div>

        {summary.error ? (
          <div className="banner banner-error">
            <AlertIcon size={18} />
            <span>{summary.error}</span>
            <Button variant="ghost" size="sm" onClick={summary.reload} icon={<RefreshIcon size={15} />}>
              Retry
            </Button>
          </div>
        ) : summary.loading && !summary.data ? (
          <div className="summary-skeleton">
            <Skeleton className="skeleton-line" />
            <Skeleton className="skeleton-line" />
            <Skeleton className="skeleton-line" />
          </div>
        ) : summary.data && summary.data.rows.length > 0 ? (
          <>
            <div className="summary-cards">
              {summary.data.rows.map((row) => (
                <div key={row.period_start} className="summary-card">
                  <div className="summary-card-top">
                    <strong className="summary-card-title">{row.label}</strong>
                    <span className="summary-card-count">{row.count} entries</span>
                  </div>
                  <div className="summary-card-nums">
                    <div className="summary-num">
                      <span>Deposited</span>
                      <strong>{money(row.deposited)}</strong>
                    </div>
                    <div className="summary-num summary-num-confirmed">
                      <span>Confirmed</span>
                      <strong>{money(row.confirmed)}</strong>
                    </div>
                  </div>
                </div>
              ))}
              <div className="summary-card summary-card-total">
                <div className="summary-card-top">
                  <strong className="summary-card-title">Total</strong>
                  <span className="summary-card-count">{summary.data.totals.count} entries</span>
                </div>
                <div className="summary-card-nums">
                  <div className="summary-num">
                    <span>Deposited</span>
                    <strong>{money(summary.data.totals.deposited)}</strong>
                  </div>
                  <div className="summary-num summary-num-confirmed">
                    <span>Confirmed</span>
                    <strong>{money(summary.data.totals.confirmed)}</strong>
                  </div>
                </div>
              </div>
            </div>
            <div className="table-wrap summary-table-wrap">
              <table className="summary-table">
                <thead>
                  <tr>
                    <th>Period</th>
                    <th className="num">Entries</th>
                    <th className="num">Deposited</th>
                    <th className="num">Confirmed</th>
                  </tr>
                </thead>
                <tbody>
                  {summary.data.rows.map((row) => (
                    <tr key={row.period_start}>
                      <td>{row.label}</td>
                      <td className="num">{row.count}</td>
                      <td className="num">{money(row.deposited)}</td>
                      <td className="num">{money(row.confirmed)}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr>
                    <td>Total</td>
                    <td className="num">{summary.data.totals.count}</td>
                    <td className="num">{money(summary.data.totals.deposited)}</td>
                    <td className="num">{money(summary.data.totals.confirmed)}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </>
        ) : (
          <EmptyState
            icon={<DownloadIcon size={22} />}
            title="Nothing in this period"
            text="Try another period or clear the filters."
          />
        )}
      </article>

      <article className="card">
        <div className="card-head">
          <h2>Transactions</h2>
          <span className="count-pill">{totalCount}</span>
        </div>

        {deposits.error ? (
          <div className="banner banner-error">
            <AlertIcon size={18} />
            <span>{deposits.error}</span>
            <Button variant="ghost" size="sm" onClick={deposits.reload} icon={<RefreshIcon size={15} />}>
              Retry
            </Button>
          </div>
        ) : deposits.loading && !deposits.data ? (
          <div className="tx-list">
            {[0, 1, 2, 3, 4].map((key) => (
              <Skeleton key={key} className="skeleton-row" />
            ))}
          </div>
        ) : deposits.data && deposits.data.results.length > 0 ? (
          <>
            <div className="tx-list">
              {deposits.data.results.map((deposit) => (
                <DepositRow key={deposit.id} deposit={deposit} onClick={() => openDeposit(deposit)} />
              ))}
            </div>
            <div className="pagination">
              <Button
                variant="ghost"
                size="sm"
                disabled={page <= 1}
                onClick={() => setPage((value) => value - 1)}
              >
                <ChevronRightIcon size={15} className="flip-x" />
                Previous
              </Button>
              <span className="pagination-info">
                Page {page} of {totalPages} · {(page - 1) * PAGE_SIZE + 1}–
                {Math.min(page * PAGE_SIZE, totalCount)} of {totalCount}
              </span>
              <Button
                variant="ghost"
                size="sm"
                disabled={page >= totalPages}
                onClick={() => setPage((value) => value + 1)}
              >
                Next
                <ChevronRightIcon size={15} />
              </Button>
            </div>
          </>
        ) : (
          <EmptyState
            icon={<SearchIcon size={22} />}
            title="No transactions found"
            text={hasFilters ? "Try different filters or clear the search." : "Deposits will show up here."}
            action={
              hasFilters ? (
                <Button size="sm" variant="secondary" onClick={clearFilters}>
                  Clear filters
                </Button>
              ) : undefined
            }
          />
        )}
      </article>
    </div>
  );
}
