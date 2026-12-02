import { useCallback, useEffect, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { toast } from "sonner";
import { AdminShell } from "@/components/admin/admin-shell";
import { apiErrorDetail, apiFetch, downloadAuthed } from "@/lib/api";
import { useMe } from "@/hooks/use-me";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/admin/database")({
  head: () => ({
    meta: [{ title: "Database | Blueworld CMS" }, { name: "robots", content: "noindex" }],
  }),
  component: DatabasePage,
});

interface TableRow {
  name: string;
  rows: number;
  approx: boolean;
  sizeBytes: number;
  inBackup: boolean;
}
interface BackupSettings {
  enabled: boolean;
  intervalDays: number;
  recipients: string[];
  lastAttemptAt: string | null;
  lastSuccessAt: string | null;
  lastStatus: string | null;
  lastError: string | null;
  nextDueAt: string | null;
}
interface BackupRecord {
  id: string;
  createdAt: string;
  trigger: "scheduled" | "manual";
  createdBy: string | null;
  filename: string;
  sizeBytes: number;
  tableCount: number;
  rowCount: number;
  assetCount: number;
  encrypted: boolean;
  emailed: boolean;
  emailError: string | null;
  stored: boolean;
}
interface Overview {
  dbSizeBytes: number;
  revision: string | null;
  tables: TableRow[];
  settings: BackupSettings;
  latestBackups: BackupRecord[];
  problems: string[];
  encryption: boolean;
  maxEmailMb: number;
  keepFiles: number;
}
interface AssetGroup {
  table: string;
  linkCount: number;
  resumeCount: number;
  sample: string[];
}

const fmtBytes = (n: number) => {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)} MB`;
  return `${(n / 1024 / 1024 / 1024).toFixed(2)} GB`;
};
const fmtWhen = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString(undefined, { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "Never";

const card = "rounded-2xl border border-border bg-card p-6 shadow-card";
const label = "text-xs font-bold uppercase tracking-[0.14em] text-accent";
const btn =
  "rounded-full border px-5 py-2 text-sm font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50";
const btnPrimary = cn(btn, "border-primary-deep bg-primary-deep text-primary-foreground hover:opacity-90");
const btnGhost = cn(btn, "border-border hover:bg-primary-soft");

function DatabasePage() {
  const me = useMe();
  const allowed = !!me?.isSuperuser;
  const [data, setData] = useState<Overview | null>(null);
  const [error, setError] = useState(false);
  const [history, setHistory] = useState<BackupRecord[]>([]);
  const [busy, setBusy] = useState<"" | "download" | "email" | "save" | "test" | "assets">("");

  // settings form
  const [enabled, setEnabled] = useState(true);
  const [days, setDays] = useState(14);
  const [recipientsText, setRecipientsText] = useState("");

  const [assets, setAssets] = useState<{ total: number; groups: AssetGroup[] } | null>(null);

  const load = useCallback(async () => {
    try {
      const [o, h] = await Promise.all([
        apiFetch<Overview>("/admin/db/overview", {}, 30_000),
        apiFetch<BackupRecord[]>("/admin/db/backups?limit=50", {}, 30_000),
      ]);
      setData(o);
      setHistory(h);
      setEnabled(o.settings.enabled);
      setDays(o.settings.intervalDays);
      setRecipientsText(o.settings.recipients.join("\n"));
      setError(false);
    } catch {
      setError(true);
    }
  }, []);

  useEffect(() => {
    if (allowed) void load();
  }, [allowed, load]);

  if (me && !allowed) {
    return (
      <AdminShell title="Database" description="Superuser only.">
        <p className="rounded-2xl border border-border bg-card p-6 text-sm">Only the superuser can open this section.</p>
      </AdminShell>
    );
  }

  const parseRecipients = () =>
    recipientsText
      .split(/[\n,;]+/)
      .map((x) => x.trim())
      .filter(Boolean);

  const saveSettings = async () => {
    setBusy("save");
    try {
      await apiFetch("/admin/db/backup/settings", {
        method: "PUT",
        body: JSON.stringify({ enabled, intervalDays: days, recipients: parseRecipients() }),
      });
      toast.success("Backup settings saved");
      await load();
    } catch (e) {
      toast.error(apiErrorDetail(e, "Could not save the backup settings."));
    } finally {
      setBusy("");
    }
  };

  const sendTest = async () => {
    setBusy("test");
    try {
      await apiFetch("/admin/db/backup/test-email", { method: "POST" }, 60_000);
      toast.success("Test email sent. Check the inboxes.");
    } catch (e) {
      toast.error(apiErrorDetail(e, "The test email could not be sent. Save the recipients first."));
    } finally {
      setBusy("");
    }
  };

  const downloadNew = async () => {
    setBusy("download");
    try {
      const stamp = new Date().toISOString().slice(0, 19).replace(/[-:T]/g, "");
      await downloadAuthed("/admin/db/backup/download", `blueworld_backup_${stamp}.zip`);
      toast.success("Backup downloaded");
      await load();
    } catch {
      toast.error("The backup could not be created. Try again, or check the server logs.");
    } finally {
      setBusy("");
    }
  };

  const backupAndEmail = async () => {
    setBusy("email");
    try {
      const r = await apiFetch<{ filename: string; emailed: boolean; emailError: string | null }>(
        "/admin/db/backup/run",
        { method: "POST" },
        300_000,
      );
      if (r.emailed) toast.success(`Backup ${r.filename} created and emailed`);
      else toast.warning(`Backup created, but not emailed: ${r.emailError ?? "unknown reason"}`);
      await load();
    } catch (e) {
      toast.error(apiErrorDetail(e, "The backup failed."));
    } finally {
      setBusy("");
    }
  };

  const scanAssets = async () => {
    setBusy("assets");
    try {
      setAssets(await apiFetch<{ total: number; groups: AssetGroup[] }>("/admin/db/assets", {}, 120_000));
    } catch (e) {
      toast.error(apiErrorDetail(e, "Could not scan for Cloudinary files."));
    } finally {
      setBusy("");
    }
  };

  const s = data?.settings;

  return (
    <AdminShell
      title="Database"
      description="Everything stored in the database, and the backups that let you rebuild the site on a new database if the host goes down."
    >
      {error && (
        <p className="mb-5 rounded-2xl border border-destructive/40 bg-destructive/10 p-4 text-sm">
          Could not load the database overview. Check that the API is running, then refresh.
        </p>
      )}
      {!data && !error && <p className="text-sm text-muted-foreground">Loading…</p>}

      {data && s && (
        <div className="space-y-6">
          {data.problems.length > 0 && (
            <div className="rounded-2xl border border-amber-500/50 bg-amber-500/10 p-5 text-sm">
              <p className="font-bold">Backups will not reach your inbox until this is fixed:</p>
              <ul className="mt-2 list-disc space-y-1 pl-5">
                {data.problems.map((p) => (
                  <li key={p}>{p}</li>
                ))}
              </ul>
            </div>
          )}
          {s.recipients.length === 0 && (
            <div className="rounded-2xl border border-amber-500/50 bg-amber-500/10 p-5 text-sm">
              No backup recipients yet. Scheduled backups do nothing until you add at least one email address below.
            </div>
          )}

          {/* ---------- at a glance ---------- */}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {[
              ["Database size", fmtBytes(data.dbSizeBytes)],
              ["Tables", String(data.tables.length)],
              ["Last backup", s.lastSuccessAt ? fmtWhen(s.lastSuccessAt) : "Never"],
              ["Next scheduled", s.enabled ? fmtWhen(s.nextDueAt) : "Off"],
            ].map(([k, v]) => (
              <div key={k} className={card}>
                <p className={label}>{k}</p>
                <p className="mt-2 font-display text-xl font-bold text-primary-deep">{v}</p>
              </div>
            ))}
          </div>

          {/* ---------- backup actions + schedule ---------- */}
          <div className="grid gap-6 lg:grid-cols-[1fr_1fr] lg:items-start">
            <div className={card}>
              <p className={label}>Back up now</p>
              <p className="mt-2 text-sm text-muted-foreground">
                One zip with every table plus a list of every Cloudinary file the database points to. It restores into any empty Postgres
                with <code>python -m scripts.restore_backup</code> (instructions are inside the zip).
                {data.encryption ? " The zip is password-protected (AES-256)." : " The zip is NOT password-protected."}
              </p>
              <div className="mt-4 flex flex-wrap gap-3">
                <button type="button" className={btnPrimary} disabled={busy !== ""} onClick={() => void downloadNew()}>
                  {busy === "download" ? "Preparing…" : "Download new backup"}
                </button>
                <button type="button" className={btnGhost} disabled={busy !== ""} onClick={() => void backupAndEmail()}>
                  {busy === "email" ? "Backing up and emailing…" : "Back up and email now"}
                </button>
              </div>
              <p className="mt-3 text-xs text-muted-foreground">
                Emailed copies are attached up to {data.maxEmailMb} MB. The server keeps only the newest {data.keepFiles} files, so the
                emailed copy is the one that survives a crash.
              </p>
            </div>

            <div className={card}>
              <p className={label}>Scheduled backup</p>
              <label className="mt-3 flex items-center gap-2 text-sm">
                <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
                Email a backup automatically
              </label>
              <label className="mt-3 block text-sm">
                Every
                <input
                  type="number"
                  min={1}
                  max={90}
                  value={days}
                  onChange={(e) => setDays(Math.min(90, Math.max(1, Number(e.target.value) || 14)))}
                  className="mx-2 w-20 rounded-lg border border-border bg-background px-3 py-1.5"
                />
                days
              </label>
              <label className="mt-3 block text-sm">
                Send to (one email per line, up to 10)
                <textarea
                  value={recipientsText}
                  onChange={(e) => setRecipientsText(e.target.value)}
                  rows={3}
                  placeholder="it@yourcompany.com"
                  className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
                />
              </label>
              <div className="mt-4 flex flex-wrap gap-3">
                <button type="button" className={btnPrimary} disabled={busy !== ""} onClick={() => void saveSettings()}>
                  {busy === "save" ? "Saving…" : "Save"}
                </button>
                <button type="button" className={btnGhost} disabled={busy !== "" || s.recipients.length === 0} onClick={() => void sendTest()}>
                  {busy === "test" ? "Sending…" : "Send test email"}
                </button>
              </div>
              {s.lastStatus === "failed" && (
                <p className="mt-3 rounded-lg bg-destructive/10 p-3 text-xs">
                  Last attempt failed ({fmtWhen(s.lastAttemptAt)}): {s.lastError ?? "unknown error"}
                </p>
              )}
            </div>
          </div>

          {/* ---------- what is stored ---------- */}
          <div className={card}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className={label}>What is stored</p>
              <span className="text-xs text-muted-foreground">Migration {data.revision ?? "unknown"}</span>
            </div>
            <div className="mt-3 overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-border text-xs uppercase tracking-wider text-muted-foreground">
                    <th className="py-2 pr-4">Table</th>
                    <th className="py-2 pr-4 text-right">Rows</th>
                    <th className="py-2 pr-4 text-right">Size</th>
                    <th className="py-2">In backup</th>
                  </tr>
                </thead>
                <tbody>
                  {[...data.tables]
                    .sort((a, b) => b.sizeBytes - a.sizeBytes)
                    .map((t) => (
                      <tr key={t.name} className="border-b border-border/60">
                        <td className="py-2 pr-4 font-mono text-xs">{t.name}</td>
                        <td className="py-2 pr-4 text-right tabular-nums">
                          {t.approx ? "~" : ""}
                          {t.rows.toLocaleString()}
                        </td>
                        <td className="py-2 pr-4 text-right tabular-nums">{fmtBytes(t.sizeBytes)}</td>
                        <td className="py-2">{t.inBackup ? "Yes" : "No"}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* ---------- cloudinary ---------- */}
          <div className={card}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className={label}>Cloudinary files the database depends on</p>
                <p className="mt-1 text-sm text-muted-foreground">
                  Images, videos and resumes are not inside the database, only links to them. Every backup lists them in cloudinary_assets.csv.
                </p>
              </div>
              <button type="button" className={btnGhost} disabled={busy !== ""} onClick={() => void scanAssets()}>
                {busy === "assets" ? "Scanning…" : assets ? "Scan again" : "Scan now"}
              </button>
            </div>
            {assets && (
              <div className="mt-4">
                <p className="text-sm font-semibold">{assets.total.toLocaleString()} files referenced</p>
                <ul className="mt-2 divide-y divide-border/60 text-sm">
                  {assets.groups.map((g) => (
                    <li key={g.table} className="flex flex-wrap items-center justify-between gap-2 py-2">
                      <span className="font-mono text-xs">{g.table}</span>
                      <span className="tabular-nums">
                        {g.linkCount} link{g.linkCount === 1 ? "" : "s"}
                        {g.resumeCount > 0 ? ` · ${g.resumeCount} private resume${g.resumeCount === 1 ? "" : "s"}` : ""}
                      </span>
                    </li>
                  ))}
                  {assets.groups.length === 0 && <li className="py-2 text-muted-foreground">No Cloudinary links found.</li>}
                </ul>
              </div>
            )}
          </div>

          {/* ---------- history ---------- */}
          <div className={card}>
            <p className={label}>Backup history</p>
            {history.length === 0 ? (
              <p className="mt-3 text-sm text-muted-foreground">No backups yet.</p>
            ) : (
              <div className="mt-3 overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-border text-xs uppercase tracking-wider text-muted-foreground">
                      <th className="py-2 pr-4">When</th>
                      <th className="py-2 pr-4">Type</th>
                      <th className="py-2 pr-4 text-right">Size</th>
                      <th className="py-2 pr-4 text-right">Rows</th>
                      <th className="py-2 pr-4">Emailed</th>
                      <th className="py-2" />
                    </tr>
                  </thead>
                  <tbody>
                    {history.map((b) => (
                      <tr key={b.id} className="border-b border-border/60 align-top">
                        <td className="py-2 pr-4">{fmtWhen(b.createdAt)}</td>
                        <td className="py-2 pr-4 capitalize">
                          {b.trigger}
                          {b.createdBy ? <span className="block text-xs text-muted-foreground">{b.createdBy}</span> : null}
                        </td>
                        <td className="py-2 pr-4 text-right tabular-nums">{fmtBytes(b.sizeBytes)}</td>
                        <td className="py-2 pr-4 text-right tabular-nums">{b.rowCount.toLocaleString()}</td>
                        <td className="py-2 pr-4">
                          {b.emailed ? "Yes" : "No"}
                          {b.emailError ? <span className="block max-w-xs text-xs text-muted-foreground">{b.emailError}</span> : null}
                        </td>
                        <td className="py-2 text-right">
                          {b.stored ? (
                            <button
                              type="button"
                              className="text-sm font-semibold text-primary-deep underline"
                              onClick={() => void downloadAuthed(`/admin/db/backups/${b.id}/download`, b.filename).catch(() => toast.error("Download failed."))}
                            >
                              Download
                            </button>
                          ) : (
                            <span className="text-xs text-muted-foreground">File removed</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}
    </AdminShell>
  );
}
