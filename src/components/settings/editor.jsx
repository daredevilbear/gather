import GatherIcon from "components/gather/icon";
import GatherMark from "components/gather/mark";
import * as yaml from "js-yaml";
import Head from "next/head";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";

import OrganizedGroups from "./content-groups";
import Dashboard from "./dashboard-design";
import { PersonalEditorContext } from "./editor-context";
import styles from "./editor.module.css";
import HomeWidgets from "./home-widgets";
import Migration from "./migration";
import Notifications from "./notifications";
import { EditorPreviewContext } from "./pickers";
import SystemSettings from "./system";
import Users from "./users";
import Variables from "./variables";
import Vcenter from "./vcenter";

import { CONNECTION_FILES } from "utils/gather/config-files";

export { Groups } from "./content-groups";
const PERSONAL_SECTIONS = ["appearance", "tabs", "layout", "services", "bookmarks", "widgets", "backups"];
const SECTIONS = [
  {
    id: "appearance",
    file: "settings.yaml",
    label: "Appearance",
    description: "A space that feels like yours. Choose your dashboard’s look and identity.",
    icon: "palette",
    group: "YOUR WORKSPACE",
  },
  {
    id: "tabs",
    file: "settings.yaml",
    label: "Tabs",
    description: "Add, rename and order your dashboard tabs.",
    icon: "tabs",
    group: "YOUR WORKSPACE",
  },
  {
    id: "layout",
    file: "settings.yaml",
    label: "Layout",
    description: "Assign groups to tabs and choose how their services are displayed.",
    icon: "layout",
    group: "YOUR WORKSPACE",
  },
  {
    id: "account",
    file: "settings.yaml",
    label: "Account & inbox",
    description: "Keep account controls and notifications close at hand.",
    icon: "person",
    group: "YOUR WORKSPACE",
  },
  {
    id: "services",
    file: "services.yaml",
    label: "Services",
    description: "Your apps, organized. Add services, arrange groups, and connect integrations.",
    icon: "grid",
    group: "CONTENT",
  },
  {
    id: "bookmarks",
    file: "bookmarks.yaml",
    label: "Bookmarks",
    description: "A home for the links you reach for every day.",
    icon: "bookmark",
    group: "CONTENT",
  },
  {
    id: "widgets",
    file: "widgets.yaml",
    label: "Home widgets",
    description: "A useful welcome. Personalize the greeting, weather, and information on Home.",
    icon: "home",
    group: "CONTENT",
  },
  {
    id: "notifications",
    file: "gather-notifications.json",
    label: "Notifications",
    description: "Choose your topics and personalize push notifications.",
    icon: "bell",
    group: "PREFERENCES",
  },
  {
    id: "css",
    file: "custom.css",
    label: "Custom CSS",
    description: "Fine-tune the details with your own styles.",
    icon: "code",
    group: "ADVANCED",
  },
  {
    id: "js",
    file: "custom.js",
    label: "Custom JavaScript",
    description: "Extend dashboard behavior with your own scripts.",
    icon: "code",
    group: "ADVANCED",
  },
  ...CONNECTION_FILES.map((file) => ({
    id: file.split(".")[0],
    file,
    label: {
      "docker.yaml": "Docker",
      "kubernetes.yaml": "Kubernetes",
      "proxmox.yaml": "Proxmox",
      "vcenter.yaml": "vCenter",
    }[file],
    description:
      file === "vcenter.yaml"
        ? "Connect vCenter and add VM or ESXi host cards, or an inventory summary, to your dashboard."
        : "Manage the existing Gather connection configuration. Referenced credentials and mounted files must be available on the server. Source changes are versioned and backed up.",
    icon: file.split(".")[0],
    group: "CONNECTIONS",
    protected: true,
  })),
  {
    id: "users",
    file: null,
    label: "Users & access",
    description: "Manage people, roles and activity.",
    icon: "person",
    group: "ADMINISTRATION",
  },
  {
    id: "migration",
    file: null,
    label: "Import configuration",
    description: "Import dashboard configuration files into Gather.",
    icon: "import",
    group: "ADMINISTRATION",
  },
  {
    id: "variables",
    file: null,
    label: "Secrets & variables",
    description: "Manage reusable connection values.",
    icon: "lock",
    group: "ADMINISTRATION",
  },
  {
    id: "backups",
    file: null,
    label: "Backup & restore",
    description: "Restore saved configuration versions in one place.",
    icon: "history",
    group: "ADMINISTRATION",
  },
  {
    id: "system",
    file: null,
    label: "System settings",
    description: "Manage sign-in, connections and administrator access.",
    icon: "settings",
    group: "ADMINISTRATION",
  },
];
async function api(body, file) {
  const response = await fetch(`/api/gather/settings${file ? `?file=${encodeURIComponent(file)}` : ""}`, {
    credentials: "same-origin",
    cache: "no-store",
    ...(body
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json", "X-Gather-Editor": "1" },
          body: JSON.stringify(body),
        }
      : {}),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || "Could not load settings. Sign in again and retry.");
  return result;
}
export default function SettingsEditor({ request = api, preview = false, personal = false }) {
  const sections = personal ? SECTIONS.filter((item) => PERSONAL_SECTIONS.includes(item.id)) : SECTIONS;
  const [section, setSection] = useState("appearance");
  const [canManageSystem, setCanManageSystem] = useState(preview);
  const [systemDirty, setSystemDirty] = useState(false);
  const formRef = useRef(null);
  const sectionTitle = useRef(null);
  const previousSection = useRef(section);
  useEffect(() => {
    if (previousSection.current !== section) {
      sectionTitle.current?.focus({ preventScroll: true });
      sectionTitle.current?.scrollIntoView?.({ block: "start" });
      previousSection.current = section;
    }
  }, [section]);
  const [file, setFile] = useState("settings.yaml");
  const [doc, setDoc] = useState(null);
  const [text, setText] = useState("");
  const [mode, setMode] = useState("visual");
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [pending, setPending] = useState(null);
  const [backup, setBackup] = useState("");
  const [confirmRestore, setConfirmRestore] = useState(false);
  const dirty = !!doc && text !== doc.text;
  const rawOnly = file.endsWith(".css") || file.endsWith(".js") || CONNECTION_FILES.includes(file);
  let value, parseError;
  try {
    value = rawOnly
      ? text
      : file.endsWith(".json")
        ? JSON.parse(text || "{}")
        : yaml.load(text, { schema: yaml.JSON_SCHEMA });
  } catch {
    parseError = true;
  }
  const change = (next) =>
    setText(
      file.endsWith(".json") ? `${JSON.stringify(next, null, 2)}\n` : yaml.dump(next, { noRefs: true, lineWidth: 120 }),
    );
  function resetChanges() {
    setText(doc.text);
    setError("");
    setPending(null);
    setBackup("");
    setConfirmRestore(false);
    setStatus(`Unsaved changes in ${file} reset to the last saved version.`);
  }
  const load = async (id, backupFile = file) => {
    if (["system", "variables", "migration", "users"].includes(id)) {
      setSection(id);
      setText(doc?.text || "");
      setStatus("");
      setError("");
      return;
    }
    const next = id === "backups" ? backupFile : SECTIONS.find((item) => item.id === id).file;
    setBusy(true);
    setError("");
    setStatus("");
    setDoc(null);
    setBackup("");
    setConfirmRestore(false);
    try {
      const result = await request(null, next);
      setSection(id);
      setSystemDirty(false);
      setFile(next);
      setDoc(result);
      setText(result.text);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => {
    let active = true;
    request(null, "settings.yaml")
      .then((result) => {
        if (active) {
          setDoc(result);
          setText(result.text);
          setCanManageSystem(preview || result.capabilities?.system === true);
          if (
            (preview || result.capabilities?.system === true) &&
            new URLSearchParams(window.location.search).get("section") === "system"
          )
            setSection("system");
        }
      })
      .catch((e) => {
        if (active) setError(e.message);
      })
      .finally(() => {
        if (active) setBusy(false);
      });
    return () => {
      active = false;
    };
  }, [request, preview]);
  useEffect(() => {
    if (!dirty) return undefined;
    const warn = (event) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  async function save(action = "save") {
    if (action !== "restore" && mode === "visual" && !rawOnly) {
      const invalid = formRef.current?.querySelector(":invalid");
      if (invalid) {
        const details = invalid.closest("details");
        if (details) details.open = true;
        invalid.reportValidity();
        invalid.focus();
        return;
      }
    }
    setBusy(true);
    setError("");
    setStatus("");
    try {
      const result = await request({ action, file, text, revision: doc.revision, backup });
      if (action === "validate") setStatus("Validation passed. No changes saved.");
      else {
        setDoc(result);
        setText(result.text);
        setBackup("");
        setConfirmRestore(false);
        setStatus(
          result.applied
            ? personal
              ? "Saved to your dashboard."
              : "Saved and applied. The previous version is available in Backup & restore."
            : "Saved. Dashboard refresh failed; use Reload dashboard or ask the operator to restart the app.",
        );
      }
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  async function checks() {
    if (preview) {
      setStatus("Local preview is ready. Live connections are tested on your deployed dashboard.");
      return;
    }
    setBusy(true);
    setError("");
    setStatus("");
    try {
      const [app, notifications] = await Promise.all([
        fetch("/api/healthcheck", { cache: "no-store" }),
        fetch("/gather-notifications/health", { cache: "no-store" }),
      ]);
      const n = await notifications.json();
      setStatus(
        `Dashboard: ${app.ok ? "healthy" : "unavailable"}. Notification companion: ${notifications.ok && n.ready ? "connected to ntfy" : "not ready; check topics, credentials and deployment"}. Integration widgets can be checked on the dashboard after applying changes.`,
      );
    } catch {
      setError("Connection check failed. Check the companion deployment and reload.");
    } finally {
      setBusy(false);
    }
  }
  const current = SECTIONS.find((item) => item.id === section);
  function selectSection(item) {
    if (item.id === section) return;
    if (!["system", "variables", "migration", "users"].includes(section) && item.file === file) {
      setSection(item.id);
      return;
    }
    if (dirty || systemDirty) setPending(item.id);
    else load(item.id);
  }
  return (
    <PersonalEditorContext.Provider value={personal ? { request } : null}>
      <EditorPreviewContext.Provider value={preview}>
        <main className={styles.editor}>
          <Head>
            <title>Gather settings</title>
          </Head>
          <header className={styles.top}>
            <div className={styles.brand}>
              {/* Full navigation keeps the unsaved-edit warning. */}
              {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
              <a href="/" aria-label="Gather home" className={styles.brand}>
                <GatherMark className={styles.mark} />
                <strong>Gather</strong>
              </a>
              <span>/</span>
              <span>Settings</span>
            </div>
            {/* Full navigation preserves the unsaved-edit beforeunload warning. */}
            <a href={personal ? "/?dashboard=mine" : "/"} className={styles.back}>
              <GatherIcon name="arrowLeft" /> Back to dashboard
            </a>
          </header>
          <div className={styles.shell}>
            <aside className={styles.sidebar}>
              <div className={styles.sidebarTitle}>
                <h1>{personal ? "My dashboard settings" : "Dashboard settings"}</h1>
                <p>A little more you.</p>
              </div>
              <nav aria-label="Settings sections">
                {[
                  ...new Set(
                    sections
                      .filter((item) => (!item.protected && item.id !== "system") || canManageSystem)
                      .map((item) => item.group),
                  ),
                ].map((group) => (
                  <div key={group} className={styles.navGroup}>
                    <span className={styles.eyebrow}>{group}</span>
                    {sections
                      .filter(
                        (item) =>
                          item.group === group && ((!item.protected && item.id !== "system") || canManageSystem),
                      )
                      .map((item) => (
                        <button
                          key={item.id}
                          aria-current={section === item.id ? "page" : undefined}
                          disabled={busy}
                          onClick={() => selectSection(item)}
                        >
                          <GatherIcon name={item.icon} />
                          <span>{item.label}</span>
                          {item.file === file && dirty && <i aria-hidden="true" title="Unsaved changes" />}
                        </button>
                      ))}
                  </div>
                ))}
              </nav>
              {!personal && (
                <div className={styles.sidebarTools}>
                  <button disabled={busy} onClick={checks}>
                    <GatherIcon name="check" /> Check connections
                  </button>
                </div>
              )}
            </aside>
            <div className={styles.content}>
              {pending && (
                <section className={styles.notice} role="alert">
                  <p>You have unsaved changes. Discard them and open another section?</p>
                  <button
                    onClick={() => {
                      const next = pending;
                      setPending(null);
                      load(next);
                    }}
                  >
                    Discard changes
                  </button>
                  <button onClick={() => setPending(null)}>Keep editing</button>
                </section>
              )}
              {error && (
                <p className={styles.error} role="alert">
                  {error}
                </p>
              )}
              {status && (
                <p className={styles.notice} role="status">
                  {status}
                </p>
              )}
              {!doc && !busy && (
                <p>
                  Ask the server operator to enable GATHER_EDITOR_ENABLED and authorize your account’s stable identity
                  in GATHER_ADMIN_IDS.
                </p>
              )}
              {!doc && busy && <p role="status">Loading settings…</p>}
              {section === "backups" && canManageSystem && (
                <p>
                  <Link href="/backups">
                    Complete encrypted backup & restore, including accounts and notification keys
                  </Link>
                </p>
              )}
              {section === "system" && canManageSystem && (
                <SystemSettings embedded preview={preview} onDirtyChange={setSystemDirty} titleRef={sectionTitle} />
              )}
              {doc && section === "users" && (
                <Users preview={preview} titleRef={sectionTitle} onDirtyChange={setSystemDirty} />
              )}
              {doc && section === "variables" && (
                <Variables preview={preview} titleRef={sectionTitle} onDirtyChange={setSystemDirty} />
              )}
              {doc && section === "migration" && (
                <Migration
                  canManageConnections={canManageSystem}
                  request={request}
                  titleRef={sectionTitle}
                  onDirtyChange={setSystemDirty}
                />
              )}
              {doc && !["system", "users", "variables", "migration"].includes(section) && (
                <>
                  <div className={styles.heading}>
                    <div>
                      <h2 ref={sectionTitle} tabIndex={-1} className={styles.sectionTitle}>
                        {current.label}
                      </h2>
                      <p>{current.description}</p>
                    </div>
                    {section !== "backups" && !rawOnly && (
                      <div className={styles.moves}>
                        <button aria-pressed={mode === "visual"} onClick={() => setMode("visual")}>
                          Visual
                        </button>
                        <button aria-pressed={mode === "source"} onClick={() => setMode("source")}>
                          Source
                        </button>
                      </div>
                    )}
                  </div>
                  {section !== "backups" && (
                    <>
                      <fieldset ref={formRef} disabled={busy} className={styles.form}>
                        {rawOnly || mode === "source" ? (
                          <>
                            <p>
                              {CONNECTION_FILES.includes(file)
                                ? "Connection settings stay on the server. Use secrets or environment placeholders for credentials; save to update the configured connection."
                                : rawOnly
                                  ? "Custom code changes dashboard behavior for visitors. JavaScript runs with their signed-in access; only save code you trust."
                                  : "Environment placeholders are preserved. Resolved environment secrets are never loaded into this editor."}
                            </p>
                            {file === "vcenter.yaml" && (
                              <Vcenter preview={preview} request={request} connectionsDirty={dirty} />
                            )}
                            <label>
                              {file}
                              <textarea
                                className={styles.source}
                                spellCheck={false}
                                value={text}
                                onChange={(e) => setText(e.target.value)}
                              />
                            </label>
                          </>
                        ) : parseError ? (
                          <p role="alert">Invalid syntax. Switch to Source to repair the file.</p>
                        ) : (
                          <>
                            {file === "settings.yaml" && (
                              <Dashboard value={value} onChange={change} view={section} request={request} />
                            )}
                            {["services.yaml", "bookmarks.yaml"].includes(file) && (
                              <OrganizedGroups
                                onEditLayout={() => selectSection(SECTIONS.find((item) => item.id === "layout"))}
                                request={request}
                                value={value}
                                onChange={change}
                                bookmarks={file === "bookmarks.yaml"}
                              />
                            )}
                            {file === "widgets.yaml" && (
                              <HomeWidgets value={value} onChange={change} personal={personal} />
                            )}
                            {file === "gather-notifications.json" && <Notifications value={value} onChange={change} />}
                          </>
                        )}
                      </fieldset>
                      <div className={styles.toolbar}>
                        <span className={styles.saveState}>
                          <GatherIcon name={dirty ? "edit" : "check"} />
                          {dirty ? "Unsaved changes" : "All changes saved"}
                          <small>
                            {preview
                              ? "This preview stays in your browser"
                              : personal
                                ? "Changes apply only to your dashboard"
                                : "A backup is created with every save"}
                          </small>
                        </span>
                        <button disabled={busy} onClick={() => save("validate")}>
                          Validate
                        </button>
                        <button disabled={busy || !dirty} className={styles.primary} onClick={() => save()}>
                          Save & apply
                        </button>
                        <button
                          disabled={busy || !dirty}
                          onClick={resetChanges}
                          title={`Reset unsaved changes in ${file}`}
                        >
                          Reset changes
                        </button>
                      </div>
                    </>
                  )}
                  {section === "backups" && (
                    <section className={styles.card}>
                      <label>
                        Configuration to restore
                        <select value={file} disabled={busy} onChange={(e) => load("backups", e.target.value)}>
                          {[
                            ...new Set(
                              sections
                                .filter((item) => !item.protected || canManageSystem)
                                .map((item) => item.file)
                                .filter(Boolean),
                            ),
                          ].map((name) => (
                            <option key={name} value={name}>
                              {name}
                            </option>
                          ))}
                        </select>
                      </label>
                      <h3>Saved versions</h3>
                      <p>
                        Restore a previous version of this section. Restoring also backs up the current version. The
                        most recent 50 backups are listed.
                      </p>
                      <select
                        aria-label="Backup to restore"
                        value={backup}
                        onChange={(e) => {
                          setBackup(e.target.value);
                          setConfirmRestore(false);
                        }}
                      >
                        <option value="">Choose a backup</option>
                        {doc.backups?.map((b) => (
                          <option key={b.id} value={b.id}>
                            {new Date(b.date).toLocaleString()} · {b.id.slice(-8)}
                          </option>
                        ))}
                      </select>
                      <button disabled={!backup || busy} onClick={() => setConfirmRestore(true)}>
                        Restore selected backup
                      </button>
                      {confirmRestore && (
                        <div role="alert">
                          <p>Replace this file with the selected backup? Unsaved edits will be discarded.</p>
                          <button disabled={busy} onClick={() => save("restore")}>
                            Confirm restore
                          </button>
                          <button onClick={() => setConfirmRestore(false)}>Cancel</button>
                        </div>
                      )}
                    </section>
                  )}
                  <p className={styles.hint}>
                    {personal
                      ? "Your dashboard is saved separately from the shared dashboard."
                      : "Visual edits preserve your configuration values and placeholders. YAML formatting and comments may be normalized; previous versions are available in Backup & restore."}
                  </p>
                </>
              )}
            </div>
          </div>
        </main>
      </EditorPreviewContext.Provider>
    </PersonalEditorContext.Provider>
  );
}
