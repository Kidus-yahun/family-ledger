import { useState } from "react";
import type { FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { api, describeError } from "../api";
import { useAuth } from "../auth";
import { initials } from "../components/DepositRow";
import { AlertIcon, LogOutIcon, LockIcon, ShieldIcon, UserIcon } from "../icons";
import { Button, Field, useAsync, useToast } from "../ui";
import { APP_VERSION } from "../update";

export function SettingsPage() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const members = useAsync(() => api.members(), []);

  if (!user) return null;

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    if (next.length < 8) {
      setError("The new password needs at least 8 characters.");
      return;
    }
    if (next !== confirm) {
      setError("The new passwords do not match.");
      return;
    }
    setBusy(true);
    try {
      await api.changePassword(current, next);
      toast("Password updated.");
      setCurrent("");
      setNext("");
      setConfirm("");
    } catch (err) {
      setError(describeError(err));
    } finally {
      setBusy(false);
    }
  }

  async function signOut() {
    await logout();
    navigate("/login");
  }

  return (
    <div className="page page-narrow">
      <header className="page-head">
        <div>
          <p className="eyebrow">Account</p>
          <h1>Settings</h1>
          <p className="page-sub">Your profile, family and password.</p>
        </div>
      </header>

      <article className="card profile-card">
        <span className={`avatar avatar-xl avatar-${user.role}`}>{initials(user.name)}</span>
        <div className="profile-main">
          <h2>{user.name}</h2>
          <p>
            @{user.username} · {user.role_label}
          </p>
          <span className="family-chip">
            <span className="family-dot" />
            {user.family?.name ?? "Family"}
          </span>
        </div>
      </article>

      <article className="card">
        <div className="card-head">
          <div>
            <h2>Family members</h2>
            <p className="card-sub">Both accounts share the same records.</p>
          </div>
          <UserIcon size={20} className="muted-icon" />
        </div>
        {members.loading && !members.data ? (
          <p className="muted">Loading…</p>
        ) : (
          <ul className="member-list">
            {(members.data ?? []).map((member) => (
              <li key={member.id} className="member-item">
                <span className={`avatar avatar-${member.role}`}>{initials(member.name)}</span>
                <span className="member-text">
                  <strong>{member.name}</strong>
                  <small>
                    @{member.username} · {member.role === "father" ? "Deposit manager" : "Deposit receiver"}
                  </small>
                </span>
                {member.id === user.id ? <span className="you-pill">You</span> : null}
              </li>
            ))}
          </ul>
        )}
      </article>

      <article className="card">
        <div className="card-head">
          <div>
            <h2>Change password</h2>
            <p className="card-sub">Use something long that you will remember.</p>
          </div>
          <LockIcon size={20} className="muted-icon" />
        </div>
        <form className="form" onSubmit={submit}>
          <Field label="Current password" htmlFor="current-password">
            <input
              id="current-password"
              className="input"
              type="password"
              autoComplete="current-password"
              value={current}
              onChange={(event) => setCurrent(event.target.value)}
              required
            />
          </Field>
          <div className="form-grid">
            <Field label="New password" htmlFor="new-password">
              <input
                id="new-password"
                className="input"
                type="password"
                autoComplete="new-password"
                value={next}
                onChange={(event) => setNext(event.target.value)}
                required
              />
            </Field>
            <Field label="Repeat new password" htmlFor="confirm-password">
              <input
                id="confirm-password"
                className="input"
                type="password"
                autoComplete="new-password"
                value={confirm}
                onChange={(event) => setConfirm(event.target.value)}
                required
              />
            </Field>
          </div>
          {error ? (
            <div className="form-error" role="alert">
              <AlertIcon size={16} />
              <span>{error}</span>
            </div>
          ) : null}
          <div className="form-actions">
            <Button type="submit" loading={busy}>
              Update password
            </Button>
          </div>
        </form>
      </article>

      <article className="card about-card">
        <div className="about-icon">
          <ShieldIcon size={22} />
        </div>
        <div>
          <h2>Private by design</h2>
          <p>
            Family Ledger keeps your records inside your own family database. Every deposit is tracked with an
            audit history, and nothing can be deleted silently.
          </p>
        </div>
      </article>

      <div className="settings-footer">
        <Button variant="secondary" icon={<LogOutIcon size={17} />} onClick={() => void signOut()}>
          Sign out
        </Button>
        <p className="muted">Family Ledger · v{APP_VERSION}</p>
      </div>
    </div>
  );
}
