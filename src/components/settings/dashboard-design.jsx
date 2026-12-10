import GatherMark from "components/gather/mark";
import IconImage from "components/icon-image";
import { useContext } from "react";

import { object, PersonalEditorContext } from "./editor-context";
import styles from "./editor.module.css";
import Layout from "./layout";
import { IconPicker, iconURL } from "./pickers";
import Tabs from "./tabs";

import { dashboardTabs } from "utils/gather/tabs";
import themes from "utils/styles/themes";

export default function Dashboard({ value, onChange, view, request }) {
  const personal = useContext(PersonalEditorContext);
  if (!object(value)) return <p>Settings must be an object. Use the source view to repair it.</p>;
  const set = (key, next) => onChange({ ...value, [key]: next });
  const gather = value.gather || {};
  return (
    <>
      {view === "appearance" && (
        <>
          <div
            role="region"
            aria-label="Appearance preview"
            className={styles.appearancePreview}
            data-theme={value.theme || "system"}
            style={{
              "--preview-light": themes[value.color]?.light || themes.slate.light,
              "--preview-dark": themes[value.color]?.dark || themes.slate.dark,
            }}
          >
            <div>
              {value.favicon ? (
                <IconImage as="img" className={styles.mark} src={iconURL(value.favicon)} alt="Dashboard icon" />
              ) : (
                <GatherMark className={styles.mark} />
              )}
              <strong>{value.title || "Gather"}</strong>
              <span>APPEARANCE PREVIEW</span>
            </div>
            <div className={styles.previewTabs}>
              {dashboardTabs(value).map((tab, index) =>
                index === 0 ? <b key={tab}>{tab}</b> : <span key={tab}>{tab}</span>,
              )}
            </div>
            <h3>Welcome home.</h3>
            <p>{value.description || "Your everyday, together."}</p>
            <div className={styles.previewCards}>
              {(Object.keys(value.layout || {}).length
                ? Object.keys(value.layout)
                : ["Your services", "Your favorites", "At a glance"]
              )
                .slice(0, 3)
                .map((group) => (
                  <span key={group}>{group}</span>
                ))}
            </div>
          </div>
          <p className={styles.sourceHint}>
            Title, icon, theme and color update as you edit. Service content is illustrative; save to apply changes to
            your dashboard.
          </p>
          <section className={styles.card}>
            <h2>Make it yours</h2>
            <p>The name and icon that represent your dashboard.</p>
            <div className={styles.grid}>
              {[
                ["title", "Dashboard title"],
                ["description", "Description"],
              ].map(([key, label]) => (
                <label key={key}>
                  {label}
                  <input value={value[key] || ""} onChange={(e) => set(key, e.target.value)} />
                </label>
              ))}
              <IconPicker title="App icon" localOnly value={value.favicon} onChange={(next) => set("favicon", next)} />
              <label>
                Theme
                <select value={value.theme || ""} onChange={(e) => set("theme", e.target.value)}>
                  <option value="">System</option>
                  <option value="dark">Dark</option>
                  <option value="light">Light</option>
                </select>
              </label>
              <label>
                Color
                <select value={value.color || "slate"} onChange={(e) => set("color", e.target.value)}>
                  {[
                    "slate",
                    "gray",
                    "zinc",
                    "neutral",
                    "stone",
                    "red",
                    "orange",
                    "amber",
                    "yellow",
                    "lime",
                    "green",
                    "emerald",
                    "teal",
                    "cyan",
                    "sky",
                    "blue",
                    "indigo",
                    "violet",
                    "purple",
                    "fuchsia",
                    "pink",
                    "rose",
                  ].map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
              </label>
            </div>
          </section>
          {!personal && (
            <section className={styles.card}>
              <h2>Widget refresh status</h2>
              <label className={styles.check}>
                <input
                  type="checkbox"
                  checked={gather.showWidgetRefreshStatus !== false}
                  onChange={(e) => set("gather", { ...gather, showWidgetRefreshStatus: e.target.checked })}
                />
                Show widget refresh status
              </label>
              <p>
                Show the last refresh time and stale, failed or offline status below service widgets on all dashboards.
              </p>
            </section>
          )}
          <p className={styles.sourceHint}>More appearance options are available in Source.</p>
        </>
      )}
      {view === "account" && (
        <section className={styles.card}>
          <h2>Account and inbox</h2>
          <p>These controls live in the Gather application bar.</p>
          <label className={styles.check}>
            <input
              type="checkbox"
              checked={gather.accountMenu !== false}
              onChange={(e) => set("gather", { ...gather, accountMenu: e.target.checked })}
            />
            Show account in the application bar
          </label>
          <label className={styles.check}>
            <input
              type="checkbox"
              checked={gather.notifications === true}
              onChange={(e) => set("gather", { ...gather, notifications: e.target.checked })}
            />
            Enable notifications in the application bar
          </label>
          <label>
            Account settings URL
            <input
              type="url"
              value={gather.accountSettingsUrl || ""}
              placeholder="https://accounts.example.com"
              onChange={(e) => set("gather", { ...gather, accountSettingsUrl: e.target.value })}
            />
          </label>
          <p>
            Sign-in providers and administrator access are managed by the server operator. Push permission is enabled
            separately on each device from the inbox.
          </p>
        </section>
      )}
      {view === "tabs" && <Tabs value={value} onChange={onChange} />}
      {view === "layout" && (
        <Layout
          request={request}
          tabs={dashboardTabs(value)}
          value={value.layout || {}}
          onChange={(next) => set("layout", next)}
        />
      )}
    </>
  );
}
