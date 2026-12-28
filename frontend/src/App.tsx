import { useEffect, useRef, useState } from "react";
import { Link, NavLink, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useQuery } from "@tanstack/react-query";
import {
  Activity,
  BarChart3,
  Box,
  CalendarClock,
  FileText,
  HardDrive,
  Languages,
  LayoutDashboard,
  LayoutGrid,
  LineChart,
  LogOut,
  Menu,
  Monitor,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  PlusCircle,
  Server,
  ShieldCheck,
  Sun,
  TrendingUp,
  Users as UsersIcon,
  X,
} from "lucide-react";

import { api, clearToken, getToken, setToken } from "@/api";
import { useTheme } from "@/lib/theme";
import { AnvilLogo, StatusDot } from "@/components/ui";
import Dashboard from "@/pages/Dashboard";
import Devices from "@/pages/Devices";
import DeviceDetail from "@/pages/DeviceDetail";
import Runs from "@/pages/Runs";
import NewRun from "@/pages/NewRun";
import RunDetail from "@/pages/RunDetail";
import Models from "@/pages/Models";
import ModelDetail from "@/pages/ModelDetail";
import Compare from "@/pages/Compare";
import System from "@/pages/System";
import Users from "@/pages/Users";
import Sso from "@/pages/Sso";
import AuditLog from "@/pages/AuditLog";
import Schedules from "@/pages/Schedules";
import Runners from "@/pages/Runners";
import Inventory from "@/pages/Inventory";
import ProfileCompare from "@/pages/ProfileCompare";

const SIDEBAR_KEY = "anvil-sidebar-collapsed";

function ThemeButton({ compact = false }: { compact?: boolean }) {
  const { t } = useTranslation();
  const { preference, resolved, cycle } = useTheme();
  const Icon = preference === "auto" ? Monitor : resolved === "dark" ? Moon : Sun;
  const label = t(`theme.${preference}`);
  const title = `${t("theme.label")}: ${label}`;
  if (compact) {
    return (
      <button type="button" className="icon-btn" onClick={cycle} title={title} aria-label={title}>
        <Icon size={14} strokeWidth={1.85} />
      </button>
    );
  }
  return (
    <button type="button" className="btn-sm" onClick={cycle} title={title} aria-label={title}>
      <Icon size={13} strokeWidth={1.85} />
      <span>{label}</span>
    </button>
  );
}

function LanguageSwitcher({ compact = false }: { compact?: boolean }) {
  const { i18n } = useTranslation();
  const isZh = i18n.language?.startsWith("zh");
  const next = isZh ? "en" : "zh";
  const label = isZh ? "EN" : "中";
  const full = isZh ? "English" : "中文";
  if (compact) {
    return (
      <button
        type="button"
        className="icon-btn"
        onClick={() => void i18n.changeLanguage(next)}
        title={full}
        aria-label={full}
      >
        <span className="mono" style={{ fontSize: 10, fontWeight: 700 }}>{label}</span>
      </button>
    );
  }
  return (
    <button
      type="button"
      className="btn-sm"
      onClick={() => void i18n.changeLanguage(next)}
      title={full}
    >
      <Languages size={13} strokeWidth={1.85} />
      <span>{full}</span>
    </button>
  );
}

function TokenGate({ onAuth }: { onAuth: () => void }) {
  const { t } = useTranslation();
  const [mode, setMode] = useState<"sso" | "login" | "token">("login");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [tokenValue, setTokenValue] = useState("");
  const [error, setError] = useState<string | null>(null);

  const ssoQ = useQuery({
    queryKey: ["sso-status"],
    queryFn: api.ssoStatus,
    staleTime: 60000,
  });
  const ssoEnabled = ssoQ.data?.enabled === true;

  useEffect(() => {
    if (ssoEnabled && mode === "login" && !username && !password) {
      setMode("sso");
    }
  }, [ssoEnabled, mode, username, password]);

  function handleSsoLogin() {
    window.location.href =
      "/api/auth/sso/login?return_to=" + encodeURIComponent(window.location.pathname || "/");
  }

  async function submitLogin(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      const res = await api.login(username, password);
      setToken(res.token);
      onAuth();
    } catch (err) {
      clearToken();
      setError((err as Error).message);
    }
  }

  async function submitToken(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!tokenValue) return;
    setToken(tokenValue);
    try {
      await api.status();
      onAuth();
    } catch (err) {
      clearToken();
      setError((err as Error).message);
    }
  }

  return (
    <div className="auth-page">
      <div className="auth-shell">
        <div className="auth-brand">
          <div className="auth-brand-top">
            <AnvilLogo size={38} />
            <div>
              <div className="auth-brand-title">{t("app.name")}</div>
              <div className="auth-brand-sub">{t("app.tagline")}</div>
            </div>
          </div>
          <div>
            <h1 className="auth-pitch-title">{t("auth.pitchTitle")}</h1>
            <p className="auth-pitch-desc">{t("auth.pitchDesc")}</p>
            <div className="auth-caps">
              <span className="badge">SNIA PTS</span>
              <span className="badge">512n / 512e / 4Kn</span>
              <span className="badge">Multi-Runner</span>
              <span className="badge accent">v{__ANVIL_WEB_VERSION__}</span>
            </div>
          </div>
        </div>

        <div className="auth-form-panel">
          <div className="auth-form-head">
            <h2>{t("auth.title")}</h2>
            {ssoEnabled && <span className="badge badge-accent">SSO</span>}
          </div>

          {ssoEnabled && mode === "sso" && (
            <div className="col" style={{ gap: 12 }}>
              <button
                type="button"
                className="btn-primary"
                onClick={handleSsoLogin}
                style={{ width: "100%", padding: "10px 18px", fontSize: 13.5 }}
              >
                {t("auth.ssoSignIn")}
              </button>
              <button
                type="button"
                className="btn-ghost btn-sm"
                onClick={() => setMode("login")}
                style={{ alignSelf: "center" }}
              >
                {t("auth.localAccount")}
              </button>
            </div>
          )}

          {(!ssoEnabled || mode !== "sso") && (
            <>
              <div className="auth-mode-tabs" role="tablist">
                <button
                  type="button"
                  className={mode === "login" ? "is-active" : ""}
                  onClick={() => setMode("login")}
                >
                  {t("auth.modeLogin")}
                </button>
                <button
                  type="button"
                  className={mode === "token" ? "is-active" : ""}
                  onClick={() => setMode("token")}
                >
                  {t("auth.modeToken")}
                </button>
                {ssoEnabled && (
                  <button type="button" onClick={() => setMode("sso")}>
                    SSO
                  </button>
                )}
              </div>

              {mode === "login" ? (
                <form onSubmit={submitLogin} className="col" style={{ gap: 10 }}>
                  <p className="dim" style={{ fontSize: 12, margin: 0 }}>{t("auth.loginHelp")}</p>
                  <input
                    type="text"
                    autoComplete="username"
                    value={username}
                    placeholder={t("auth.usernamePlaceholder")}
                    onChange={(e) => setUsername(e.target.value)}
                    autoFocus
                  />
                  <input
                    type="password"
                    autoComplete="current-password"
                    value={password}
                    placeholder={t("auth.passwordPlaceholder")}
                    onChange={(e) => setPassword(e.target.value)}
                  />
                  <button type="submit" className="btn-primary" style={{ padding: "8px 14px" }}>
                    {t("auth.submitLogin")}
                  </button>
                  {error && <div className="badge badge-err" style={{ whiteSpace: "normal", borderRadius: "var(--r-sm)", padding: "6px 8px" }}>{error}</div>}
                </form>
              ) : (
                <form onSubmit={submitToken} className="col" style={{ gap: 10 }}>
                  <p className="dim" style={{ fontSize: 12, margin: 0 }}>{t("auth.description")}</p>
                  <input
                    type="password"
                    value={tokenValue}
                    placeholder={t("auth.tokenPlaceholder")}
                    onChange={(e) => setTokenValue(e.target.value)}
                    autoFocus
                  />
                  <button type="submit" className="btn-primary" style={{ padding: "8px 14px" }}>
                    {t("auth.submit")}
                  </button>
                  {error && <div className="badge badge-err" style={{ whiteSpace: "normal", borderRadius: "var(--r-sm)", padding: "6px 8px" }}>{error}</div>}
                </form>
              )}
            </>
          )}

          <div className="auth-footer-controls">
            <LanguageSwitcher />
            <ThemeButton />
          </div>
        </div>
      </div>
    </div>
  );
}

export default function App() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();

  const [authenticated, setAuthenticated] = useState<boolean>(() => {
    const params = new URLSearchParams(window.location.search);
    const urlToken = params.get("token");
    if (urlToken) {
      setToken(urlToken);
      const cleanUrl = window.location.pathname;
      window.history.replaceState({}, "", cleanUrl);
      return true;
    }
    return !!getToken();
  });

  const [collapsed, setCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem(SIDEBAR_KEY) === "1";
    } catch {
      return false;
    }
  });
  const [mobileOpen, setMobileOpen] = useState(false);
  const [isMobile, setIsMobile] = useState<boolean>(() =>
    typeof window !== "undefined" ? window.innerWidth <= 900 : false,
  );
  const mainRef = useRef<HTMLElement | null>(null);
  const menuBtnRef = useRef<HTMLButtonElement | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const wasMobileOpenRef = useRef(false);

  useEffect(() => {
    try {
      localStorage.setItem(SIDEBAR_KEY, collapsed ? "1" : "0");
    } catch {
      // ignore
    }
  }, [collapsed]);

  useEffect(() => {
    if (!window.matchMedia) return;
    const mq = window.matchMedia("(max-width: 900px)");
    const sync = () => {
      setIsMobile(mq.matches);
      if (!mq.matches) setMobileOpen(false);
    };
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);

  useEffect(() => {
    setMobileOpen(false);
    if (mainRef.current) mainRef.current.scrollTop = 0;
  }, [location.pathname]);

  useEffect(() => {
    if (mobileOpen && isMobile) {
      wasMobileOpenRef.current = true;
      closeBtnRef.current?.focus();
      const onKey = (e: KeyboardEvent) => {
        if (e.key === "Escape") setMobileOpen(false);
      };
      window.addEventListener("keydown", onKey);
      return () => window.removeEventListener("keydown", onKey);
    } else if (wasMobileOpenRef.current) {
      wasMobileOpenRef.current = false;
      menuBtnRef.current?.focus();
    }
  }, [mobileOpen, isMobile]);

  useEffect(() => {
    const handler = () => setAuthenticated(false);
    window.addEventListener("anvil:auth-required", handler);
    return () => window.removeEventListener("anvil:auth-required", handler);
  }, []);

  const statusQuery = useQuery({
    queryKey: ["status"],
    queryFn: api.status,
    enabled: authenticated,
    refetchInterval: 5000,
  });

  const meQuery = useQuery({
    queryKey: ["whoami"],
    queryFn: api.whoami,
    enabled: authenticated,
  });
  const isAdmin = meQuery.data?.role === "admin" || meQuery.data?.is_token;

  if (!authenticated) {
    return <TokenGate onAuth={() => setAuthenticated(true)} />;
  }

  function signOut() {
    clearToken();
    setAuthenticated(false);
    navigate("/");
  }

  const runners = statusQuery.data?.runners ?? [];
  const onlineCount = runners.filter((r) => r.online).length;
  const runnerConnected = statusQuery.data?.runner_connected === true;
  const runnerTitle =
    runners
      .map((r) => `${r.name}: ${r.online ? t("runners.online") : t("runners.offline")}`)
      .join("\n") || undefined;

  const userInitials = (meQuery.data?.username ?? "AN").slice(0, 2).toUpperCase();

  return (
    <div
      className={`layout${collapsed ? " is-collapsed" : ""}${mobileOpen ? " is-mobile-open" : ""}`}
    >
      <div className="drawer-backdrop" onClick={() => setMobileOpen(false)} aria-hidden="true" />

      <aside
        id="app-sidebar"
        className="sidebar"
        {...(isMobile && !mobileOpen ? ({ inert: "" } as Record<string, string>) : {})}
      >
        <div className="sidebar-brand">
          <Link to="/" className="sidebar-brand-link" title={t("app.name")}>
            <AnvilLogo size={28} />
            <div className="sidebar-brand-text">
              <span className="sidebar-brand-name">{t("app.name")}</span>
              <span className="sidebar-brand-sub">{t("app.tagline")}</span>
            </div>
          </Link>
          <button
            type="button"
            className="icon-btn collapse-toggle-btn"
            onClick={() => setCollapsed((c) => !c)}
            title={collapsed ? t("nav.expandSidebar") : t("nav.collapseSidebar")}
            aria-label={collapsed ? t("nav.expandSidebar") : t("nav.collapseSidebar")}
          >
            {collapsed ? <PanelLeftOpen size={14} strokeWidth={1.75} /> : <PanelLeftClose size={14} strokeWidth={1.75} />}
          </button>
          <button
            ref={closeBtnRef}
            type="button"
            className="icon-btn mobile-close-btn"
            onClick={() => setMobileOpen(false)}
            aria-label={t("nav.closeMenu")}
          >
            <X size={14} strokeWidth={1.75} />
          </button>
        </div>

        <nav className="sidebar-nav" aria-label={t("nav.mainNavigation")}>
          <div className="nav-group">
            <div className="nav-group-label">{t("nav.groupMonitor")}</div>
            <NavLink to="/" end className="nav-link" title={t("nav.dashboard")}>
              <LayoutDashboard size={16} strokeWidth={1.75} />
              <span className="nav-link-text">{t("nav.dashboard")}</span>
            </NavLink>
            <NavLink to="/system" className="nav-link" title={t("nav.system")}>
              <Activity size={16} strokeWidth={1.75} />
              <span className="nav-link-text">{t("nav.system")}</span>
            </NavLink>
            <NavLink to="/runners" className="nav-link" title={t("nav.runners")}>
              <Server size={16} strokeWidth={1.75} />
              <span className="nav-link-text">{t("nav.runners")}</span>
              {runners.length > 0 && (
                <span className={`nav-count${onlineCount < runners.length ? " is-warn" : ""}`}>
                  {onlineCount}/{runners.length}
                </span>
              )}
            </NavLink>
            {isAdmin && (
              <NavLink to="/admin/audit-log" className="nav-link" title={t("nav.auditLog")}>
                <FileText size={16} strokeWidth={1.75} />
                <span className="nav-link-text">{t("nav.auditLog")}</span>
              </NavLink>
            )}
          </div>

          <div className="nav-group">
            <div className="nav-group-label">{t("nav.groupInventory")}</div>
            <NavLink to="/devices" className="nav-link" title={t("nav.devices")}>
              <HardDrive size={16} strokeWidth={1.75} />
              <span className="nav-link-text">{t("nav.devices")}</span>
              {(statusQuery.data?.device_count ?? 0) > 0 && (
                <span className="nav-count">{statusQuery.data?.device_count}</span>
              )}
            </NavLink>
            <NavLink to="/models" className="nav-link" title={t("nav.models")}>
              <Box size={16} strokeWidth={1.75} />
              <span className="nav-link-text">{t("nav.models")}</span>
            </NavLink>
            <NavLink to="/inventory" className="nav-link" title={t("nav.inventory")}>
              <LayoutGrid size={16} strokeWidth={1.75} />
              <span className="nav-link-text">{t("nav.inventory")}</span>
            </NavLink>
          </div>

          <div className="nav-group">
            <div className="nav-group-label">{t("nav.groupBenchmark")}</div>
            <NavLink to="/runs" end className="nav-link" title={t("nav.runs")}>
              <TrendingUp size={16} strokeWidth={1.75} />
              <span className="nav-link-text">{t("nav.runs")}</span>
              {(statusQuery.data?.running_count ?? 0) > 0 && (
                <span className="nav-count is-live">{statusQuery.data?.running_count}</span>
              )}
            </NavLink>
            <NavLink to="/runs/new" className="nav-link" title={t("nav.newRun")}>
              <PlusCircle size={16} strokeWidth={1.75} />
              <span className="nav-link-text">{t("nav.newRun")}</span>
            </NavLink>
            <NavLink to="/compare" className="nav-link" title={t("nav.compare")}>
              <BarChart3 size={16} strokeWidth={1.75} />
              <span className="nav-link-text">{t("nav.compare")}</span>
            </NavLink>
            <NavLink to="/profile-compare" className="nav-link" title={t("nav.profileCompare")}>
              <LineChart size={16} strokeWidth={1.75} />
              <span className="nav-link-text">{t("nav.profileCompare")}</span>
            </NavLink>
          </div>

          {isAdmin && (
            <div className="nav-group">
              <div className="nav-group-label">{t("nav.groupAccess")}</div>
              <NavLink to="/admin/users" className="nav-link" title={t("nav.users")}>
                <UsersIcon size={16} strokeWidth={1.75} />
                <span className="nav-link-text">{t("nav.users")}</span>
              </NavLink>
              <NavLink to="/admin/sso" className="nav-link" title={t("nav.sso")}>
                <ShieldCheck size={16} strokeWidth={1.75} />
                <span className="nav-link-text">{t("nav.sso")}</span>
              </NavLink>
              <NavLink to="/admin/schedules" className="nav-link" title={t("nav.schedules")}>
                <CalendarClock size={16} strokeWidth={1.75} />
                <span className="nav-link-text">{t("nav.schedules")}</span>
              </NavLink>
            </div>
          )}
        </nav>

        <div className="sidebar-footer">
          <div className="sidebar-footer-expanded col" style={{ gap: 8 }}>
            <Link to="/runners" className="runner-pill" title={runnerTitle}>
              <span className="runner-pill-left">
                <StatusDot tone={runnerConnected ? "ok" : "err"} pulse={runnerConnected} />
                <span>
                  {runnerConnected ? t("status.runnerConnected") : t("status.runnerDisconnected")}
                </span>
              </span>
              {runners.length > 0 && (
                <span className="runner-pill-meta">
                  {t("status.runnersOnline", { online: onlineCount, total: runners.length })}
                </span>
              )}
            </Link>

            {statusQuery.data?.simulation_mode && (
              <div className="badge badge-warn" style={{ justifyContent: "center" }}>
                {t("status.simulation")}
              </div>
            )}

            <div className="row" style={{ gap: 6, flexWrap: "nowrap" }}>
              <LanguageSwitcher />
              <ThemeButton />
            </div>

            {meQuery.data && (
              <div className="user-row">
                <div className="user-meta" title={`${meQuery.data.username} (${meQuery.data.role})`}>
                  <div className="user-avatar">{userInitials}</div>
                  <div style={{ minWidth: 0 }}>
                    <div className="user-name">{meQuery.data.username}</div>
                    <div className="user-role">{meQuery.data.role}</div>
                  </div>
                </div>
                <button
                  type="button"
                  className="icon-btn"
                  onClick={signOut}
                  title={t("common.signOut")}
                  aria-label={t("common.signOut")}
                >
                  <LogOut size={14} strokeWidth={1.85} />
                </button>
              </div>
            )}

            <div className="version-row">
              <span title={t("extra.apiVersionTitle")}>api {statusQuery.data?.version ?? "—"}</span>
              <span title={t("extra.webVersionTitle")}>web {__ANVIL_WEB_VERSION__}</span>
            </div>
          </div>

          <div className="sidebar-footer-compact">
            <Link to="/runners" title={runnerTitle} style={{ padding: 4 }}>
              <StatusDot tone={runnerConnected ? "ok" : "err"} pulse={runnerConnected} />
            </Link>
            <LanguageSwitcher compact />
            <ThemeButton compact />
            <button
              type="button"
              className="icon-btn"
              onClick={signOut}
              title={t("common.signOut")}
              aria-label={t("common.signOut")}
            >
              <LogOut size={14} strokeWidth={1.85} />
            </button>
          </div>
        </div>
      </aside>

      <div className="main-shell">
        <header className="mobile-header">
          <div className="row" style={{ alignItems: "center", gap: 10 }}>
            <button
              ref={menuBtnRef}
              type="button"
              className="icon-btn"
              onClick={() => setMobileOpen(true)}
              aria-label={t("nav.openMenu")}
              aria-expanded={mobileOpen}
              aria-controls="app-sidebar"
            >
              <Menu size={16} strokeWidth={1.75} />
            </button>
            <Link to="/" className="row" style={{ alignItems: "center", gap: 8, color: "var(--fg)", textDecoration: "none" }}>
              <AnvilLogo size={24} />
              <span style={{ fontWeight: 700, fontSize: 14 }}>{t("app.name")}</span>
            </Link>
          </div>
          <div className="row" style={{ alignItems: "center", gap: 6 }}>
            <StatusDot tone={runnerConnected ? "ok" : "err"} />
            <ThemeButton compact />
          </div>
        </header>

        <main className="main" ref={mainRef}>
          <Routes>
            <Route path="/" element={<Dashboard />} />
            <Route path="/devices" element={<Devices />} />
            <Route path="/devices/:id" element={<DeviceDetail />} />
            <Route path="/runs" element={<Runs />} />
            <Route path="/runs/new" element={<NewRun />} />
            <Route path="/runs/:id" element={<RunDetail />} />
            <Route path="/models" element={<Models />} />
            <Route path="/models/:slug" element={<ModelDetail />} />
            <Route path="/compare" element={<Compare />} />
            <Route path="/profile-compare" element={<ProfileCompare />} />
            <Route path="/system" element={<System />} />
            <Route path="/runners" element={<Runners />} />
            <Route path="/inventory" element={<Inventory />} />
            {isAdmin && <Route path="/admin/users" element={<Users />} />}
            {isAdmin && <Route path="/admin/sso" element={<Sso />} />}
            {isAdmin && <Route path="/admin/audit-log" element={<AuditLog />} />}
            {isAdmin && <Route path="/admin/schedules" element={<Schedules />} />}
            <Route
              path="*"
              element={
                <div className="card" style={{ maxWidth: 420, margin: "40px auto", textAlign: "center" }}>
                  <h2>404</h2>
                  <p className="dim">{t("common.pageNotFound")}</p>
                  <Link to="/" className="btn btn-primary">
                    {t("nav.dashboard")}
                  </Link>
                </div>
              }
            />
          </Routes>
        </main>
      </div>
    </div>
  );
}
