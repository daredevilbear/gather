import * as yaml from "js-yaml";
import { useEffect, useState } from "react";

import { object } from "./editor-context";
import styles from "./editor.module.css";
import { GuidedFields } from "./pickers";

export default function Layout({ value, onChange, request, tabs }) {
  const [name, setName] = useState("");
  const [groups, setGroups] = useState([]);
  useEffect(() => {
    let active = true;
    Promise.all(
      ["services.yaml", "bookmarks.yaml"].map((file) =>
        request(null, file).then((doc) => yaml.load(doc.text, { schema: yaml.JSON_SCHEMA })),
      ),
    )
      .then((files) => {
        if (active)
          setGroups([
            ...new Set(
              files.flatMap((file) => (Array.isArray(file) ? file.flatMap((group) => Object.keys(group)) : [])),
            ),
          ]);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [request]);
  if (!object(value)) return <p>This layout uses a custom structure. Edit it in Source.</p>;
  const update = (group, patch) => onChange({ ...value, [group]: { ...value[group], ...patch } });
  return (
    <>
      {Object.entries(value).map(([group, options]) => (
        <section className={styles.card} key={group}>
          <div className={styles.heading}>
            <h2>{options?.displayName || group}</h2>
            <button
              type="button"
              aria-label={`Remove layout for ${group}`}
              onClick={() => {
                const next = { ...value };
                delete next[group];
                onChange(next);
              }}
            >
              Remove layout
            </button>
          </div>
          <p>
            Choose where this group appears and how its services are arranged. Removing this layout keeps its services
            and restores their default placement.
          </p>
          <label>
            Group name
            <input
              aria-label={`Group name for ${group}`}
              maxLength={120}
              required
              value={options?.displayName ?? group}
              onChange={(e) => update(group, { displayName: e.target.value })}
            />
          </label>
          <div className={styles.grid}>
            <label>
              Tab
              <select value={options?.tab || ""} onChange={(e) => update(group, { tab: e.target.value })}>
                <option value="">Every tab</option>
                {tabs.map((tab) => (
                  <option key={tab}>{tab}</option>
                ))}
              </select>
            </label>
            <label>
              Arrangement
              <select value={options?.style || "column"} onChange={(e) => update(group, { style: e.target.value })}>
                <option value="column">Vertical list</option>
                <option value="row">Card grid</option>
              </select>
            </label>
            <label>
              Columns
              <select
                value={options?.columns || ""}
                onChange={(e) => {
                  const next = { ...options };
                  if (e.target.value) next.columns = Number(e.target.value);
                  else delete next.columns;
                  onChange({ ...value, [group]: next });
                }}
              >
                <option value="">Automatic</option>
                {Array.from({ length: 12 }, (_, i) => (
                  <option key={i + 1} value={i + 1}>
                    {i + 1}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <GuidedFields
            fields={[
              { key: "header", kind: "boolean", title: "Show group heading" },
              { key: "initiallyCollapsed", kind: "boolean", title: "Start collapsed" },
            ]}
            value={{ header: true, ...options }}
            onChange={(next) => onChange({ ...value, [group]: next })}
          />
        </section>
      ))}
      <section className={styles.card}>
        <h2>Add a group layout</h2>
        <p>Use the same group name as in Services or Bookmarks.</p>
        <div className={styles.add}>
          <select aria-label="Group to arrange" value={name} onChange={(e) => setName(e.target.value)}>
            <option value="">Choose an existing group</option>
            {groups
              .filter((group) => !Object.hasOwn(value, group))
              .map((group) => (
                <option key={group}>{group}</option>
              ))}
          </select>
          <button
            type="button"
            disabled={
              !name.trim() ||
              Object.hasOwn(value, name.trim()) ||
              ["__proto__", "constructor", "prototype"].includes(name.trim())
            }
            onClick={() => {
              onChange({ ...value, [name.trim()]: { tab: tabs[0] || "", style: "row", columns: 3 } });
              setName("");
            }}
          >
            Add layout
          </button>
        </div>
      </section>
    </>
  );
}
