import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { Navigate, Route, Routes } from "react-router-dom";
import { useAuth } from "./auth";
import { Layout } from "./components/Layout";
import { DashboardPage } from "./pages/Dashboard";
import { HistoryPage } from "./pages/History";
import { LoginPage } from "./pages/Login";
import { SettingsPage } from "./pages/Settings";
import { Button, PageLoader } from "./ui";
import { APP_VERSION, checkForUpdate, runUpdate } from "./update";
import type { UpdateManifest } from "./update";

function RequireAuth({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();
  if (loading) return <PageLoader />;
  if (!user) return <Navigate to="/login" replace />;
  return <>{children}</>;
}

export default function App() {
  const [update, setUpdate] = useState<UpdateManifest | null>(null);
  const [updating, setUpdating] = useState(false);
  const [updateError, setUpdateError] = useState("");

  useEffect(() => {
    let alive = true;
    checkForUpdate().then((manifest) => {
      if (alive && manifest) setUpdate(manifest);
    });
    return () => {
      alive = false;
    };
  }, []);

  async function doUpdate() {
    setUpdateError("");
    setUpdating(true);
    try {
      await runUpdate();
    } catch (err) {
      setUpdateError(err instanceof Error ? err.message : "Update failed. Please download the APK from GitHub instead.");
    } finally {
      setUpdating(false);
    }
  }

  return (
    <>
      {update && (
        <div className="update-banner" role="status">
          <span>
            <strong>Version {update.version} is available.</strong>
            {update.notes ? ` ${update.notes}` : ""} You have {APP_VERSION}.
          </span>
          <div className="update-banner-actions">
            <Button size="sm" variant="primary" loading={updating} onClick={doUpdate}>
              {updating ? "Downloading…" : "Update now"}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setUpdate(null)}>
              Later
            </Button>
          </div>
          {updateError ? <p className="update-banner-error">{updateError}</p> : null}
        </div>
      )}
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route
          element={
            <RequireAuth>
              <Layout />
            </RequireAuth>
          }
        >
          <Route index element={<DashboardPage />} />
          <Route path="history" element={<HistoryPage />} />
          <Route path="settings" element={<SettingsPage />} />
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </>
  );
}
