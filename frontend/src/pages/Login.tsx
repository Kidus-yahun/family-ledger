import { useState } from "react";
import type { FormEvent } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { defaultApiBase, describeError, getApiBase, setApiBase } from "../api";
import { useAuth } from "../auth";
import { EyeIcon, EyeOffIcon, LockIcon, ShieldIcon, UserIcon } from "../icons";
import { Button, Field } from "../ui";
import { APP_VERSION } from "../update";

export function LoginPage() {
  const { user, loading, login } = useAuth();
  const navigate = useNavigate();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [server, setServer] = useState(getApiBase());
  const [serverError, setServerError] = useState<string | null>(null);

  if (!loading && user) return <Navigate to="/" replace />;

  function saveServer() {
    const value = server.trim().replace(/\/+$/, "");
    if (!/^(https?:\/\/|\/)/i.test(value)) {
      setServerError("Enter an address like http://192.168.1.9:8000/api");
      return;
    }
    setApiBase(value);
    window.location.reload();
  }

  function resetServer() {
    setApiBase("");
    window.location.reload();
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await login(username.trim(), password);
      navigate("/", { replace: true });
    } catch (err) {
      setError(describeError(err));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="login-shell">
      <div className="login-glow login-glow-a" aria-hidden="true" />
      <div className="login-glow login-glow-b" aria-hidden="true" />

      <section className="login-hero">
        <div className="login-brand">
          <svg className="login-logo" width="44" height="44" viewBox="0 0 64 64" aria-hidden="true">
            <defs>
              <linearGradient id="fl-logo-gradient" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0" stopColor="#4b8bfa" />
                <stop offset="1" stopColor="#1e4fd0" />
              </linearGradient>
            </defs>
            <rect width="64" height="64" rx="18" fill="url(#fl-logo-gradient)" />
            <path d="M18 22c0-2.2 1.8-4 4-4h22a4 4 0 0 1 4 4v6H22a4 4 0 0 0-4 4V22z" fill="#bcd2ff" />
            <path d="M18 32a4 4 0 0 1 4-4h26v16a4 4 0 0 1-4 4H22a4 4 0 0 1-4-4V32z" fill="#ffffff" />
            <circle cx="42" cy="38" r="3" fill="#1e4fd0" />
          </svg>
          <span>Family Ledger</span>
        </div>
        <div className="login-hero-copy">
          <span className="login-eyebrow">Family deposit book</span>
          <h1>
            Every birr recorded.
            <br />
            <em>Every deposit confirmed.</em>
          </h1>
          <p>
            Your father records what he gives, your mother confirms what she receives — in one calm, clear
            place.
          </p>
          <ul className="login-points">
            <li>
              <ShieldIcon size={18} />
              Private to your family only
            </li>
            <li>
              <LockIcon size={18} />
              Secure accounts for each parent
            </li>
            <li>
              <UserIcon size={18} />
              Simple enough for everyone
            </li>
          </ul>
        </div>
        <div className="login-hero-card" aria-hidden="true">
          <div className="hero-card-top">
            <span>Today&apos;s deposit</span>
            <span className="hero-pill">Confirmed</span>
          </div>
          <strong>500.00 ETB</strong>
          <div className="hero-card-foot">
            <span>Recorded by Abebe</span>
            <span>09:12</span>
          </div>
        </div>
        <p className="login-hero-foot">A calm, clear record of the money that keeps the family going.</p>
      </section>

      <section className="login-panel">
        <form className="login-card" onSubmit={submit}>
          <div className="login-card-head">
            <span className="login-card-badge">
              <ShieldIcon size={13} />
              Secure sign in
            </span>
            <h2>Welcome back</h2>
            <p className="login-sub">Sign in with the account your family set up for you.</p>
          </div>

          <Field label="Username" htmlFor="login-username">
            <div className="input-with-icon">
              <UserIcon size={17} />
              <input
                id="login-username"
                className="input"
                autoComplete="username"
                autoCapitalize="none"
                value={username}
                onChange={(event) => setUsername(event.target.value)}
                placeholder="father or mother"
                required
              />
            </div>
          </Field>

          <Field label="Password" htmlFor="login-password">
            <div className="input-with-icon input-with-action">
              <LockIcon size={17} />
              <input
                id="login-password"
                className="input"
                type={showPassword ? "text" : "password"}
                autoComplete="current-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                placeholder="Your password"
                required
              />
              <button
                type="button"
                className="icon-btn"
                onClick={() => setShowPassword((value) => !value)}
                aria-label={showPassword ? "Hide password" : "Show password"}
              >
                {showPassword ? <EyeOffIcon size={17} /> : <EyeIcon size={17} />}
              </button>
            </div>
          </Field>

          {error ? (
            <div className="form-error" role="alert">
              <span>{error}</span>
            </div>
          ) : null}

          <Button type="submit" size="lg" loading={submitting} className="login-submit">
            Sign in
          </Button>

          <p className="login-help">
            Forgotten your password? Ask the family member who manages the accounts to reset it from the admin
            page.
          </p>

          <details className="login-server">
            <summary>Server connection</summary>
            <p className="login-server-hint">
              The app connects to your family&apos;s server. Change this only if it cannot reach your records.
            </p>
            <div className="login-server-row">
              <input
                className="input"
                value={server}
                onChange={(event) => {
                  setServer(event.target.value);
                  setServerError(null);
                }}
                placeholder="http://192.168.1.9:8000/api"
                aria-label="Server address"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
              />
              <Button type="button" variant="secondary" size="sm" onClick={saveServer}>
                Save
              </Button>
            </div>
            {serverError ? (
              <div className="form-error" role="alert">
                <span>{serverError}</span>
              </div>
            ) : null}
            <button type="button" className="link-btn login-server-reset" onClick={resetServer}>
              Use default ({defaultApiBase()})
            </button>
          </details>
        </form>
        <p className="login-version">Family Ledger · v{APP_VERSION}</p>
      </section>
    </div>
  );
}
