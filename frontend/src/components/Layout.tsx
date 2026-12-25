import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { NavLink, Outlet, useNavigate, useOutletContext } from "react-router-dom";
import type { Deposit, User } from "../api";
import { useAuth } from "../auth";
import { ClockIcon, HomeIcon, LogOutIcon, PlusIcon, SlidersIcon } from "../icons";
import { DepositDetailModal, DepositFormModal } from "./DepositModals";
import type { FormState } from "./DepositModals";
import { initials } from "./DepositRow";

export interface AppContext {
  openAdd: () => void;
  openDeposit: (deposit: Deposit) => void;
  dataVersion: number;
  refresh: () => void;
}

export function useApp(): AppContext {
  return useOutletContext<AppContext>();
}

function BrandMark({ size = 34 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
      <rect width="64" height="64" rx="16" fill="#0b1b33" />
      <path d="M18 22c0-2.2 1.8-4 4-4h22a4 4 0 0 1 4 4v6H22a4 4 0 0 0-4 4V22z" fill="#2f6fed" />
      <path d="M18 32a4 4 0 0 1 4-4h26v16a4 4 0 0 1-4 4H22a4 4 0 0 1-4-4V32z" fill="#ffffff" />
      <circle cx="42" cy="38" r="3" fill="#2f6fed" />
    </svg>
  );
}

function Brand() {
  return (
    <div className="brand">
      <BrandMark />
      <div>
        <span className="brand-name">Family Ledger</span>
        <span className="brand-sub">Daily deposit record</span>
      </div>
    </div>
  );
}

function UserMenu({ user, compact = false }: { user: User; compact?: boolean }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();
  const { logout } = useAuth();

  useEffect(() => {
    if (!open) return;
    const onClick = (event: MouseEvent) => {
      if (ref.current && !ref.current.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("mousedown", onClick);
  }, [open]);

  async function signOut() {
    setOpen(false);
    await logout();
    navigate("/login");
  }

  return (
    <div className="user-menu" ref={ref}>
      <button
        type="button"
        className={`user-trigger ${compact ? "user-trigger-compact" : ""}`}
        onClick={() => setOpen((value) => !value)}
        aria-haspopup="menu"
        aria-expanded={open}
      >
        <span className={`avatar avatar-${user.role}`}>{initials(user.name)}</span>
        {!compact ? (
          <span className="user-trigger-text">
            <strong>{user.name}</strong>
            <small>{user.role === "father" ? "Deposit manager" : "Deposit receiver"}</small>
          </span>
        ) : null}
      </button>
      {open ? (
        <div className="menu-pop" role="menu">
          <div className="menu-head">
            <strong>{user.name}</strong>
            <small>@{user.username}</small>
          </div>
          <button
            type="button"
            className="menu-item"
            role="menuitem"
            onClick={() => {
              setOpen(false);
              navigate("/settings");
            }}
          >
            <SlidersIcon size={16} />
            Settings & password
          </button>
          <button type="button" className="menu-item menu-item-danger" role="menuitem" onClick={() => void signOut()}>
            <LogOutIcon size={16} />
            Sign out
          </button>
        </div>
      ) : null}
    </div>
  );
}

export function Layout() {
  const { user } = useAuth();
  const [form, setForm] = useState<FormState>({ open: false });
  const [detail, setDetail] = useState<Deposit | null>(null);
  const [dataVersion, setDataVersion] = useState(0);

  const refresh = useCallback(() => setDataVersion((value) => value + 1), []);
  const openAdd = useCallback(() => setForm({ open: true }), []);
  const openDeposit = useCallback((deposit: Deposit) => setDetail(deposit), []);

  const context = useMemo<AppContext>(
    () => ({ openAdd, openDeposit, dataVersion, refresh }),
    [openAdd, openDeposit, dataVersion, refresh],
  );

  if (!user) return null;

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <Brand />
        <nav className="side-nav" aria-label="Main">
          <NavLink to="/" end className={({ isActive }) => `side-link ${isActive ? "is-active" : ""}`}>
            <HomeIcon size={19} />
            Dashboard
          </NavLink>
          <NavLink to="/history" className={({ isActive }) => `side-link ${isActive ? "is-active" : ""}`}>
            <ClockIcon size={19} />
            History & reports
          </NavLink>
          <NavLink to="/settings" className={({ isActive }) => `side-link ${isActive ? "is-active" : ""}`}>
            <SlidersIcon size={19} />
            Settings
          </NavLink>
        </nav>
        <button type="button" className="btn btn-primary side-add" onClick={openAdd}>
          <PlusIcon size={18} />
          Add deposit
        </button>
        <div className="sidebar-footer">
          <div className="family-chip">
            <span className="family-dot" />
            {user.family?.name ?? "Family"}
          </div>
          <UserMenu user={user} />
        </div>
      </aside>

      <div className="app-main">
        <header className="mobile-header">
          <Brand />
          <UserMenu user={user} compact />
        </header>

        <main className="app-content">
          <Outlet context={context} />
        </main>

        <nav className="bottom-nav" aria-label="Main">
          <NavLink to="/" end className={({ isActive }) => `bottom-link ${isActive ? "is-active" : ""}`}>
            <HomeIcon size={21} />
            <span>Home</span>
          </NavLink>
          <button type="button" className="bottom-add" onClick={openAdd} aria-label="Add deposit">
            <PlusIcon size={24} />
          </button>
          <NavLink to="/history" className={({ isActive }) => `bottom-link ${isActive ? "is-active" : ""}`}>
            <ClockIcon size={21} />
            <span>History</span>
          </NavLink>
        </nav>
      </div>

      <DepositFormModal state={form} onClose={() => setForm({ open: false })} onSaved={refresh} />
      <DepositDetailModal
        deposit={detail}
        onClose={() => setDetail(null)}
        onChanged={refresh}
        onEdit={(deposit) => {
          setDetail(null);
          setForm({ open: true, edit: deposit });
        }}
      />
    </div>
  );
}
