import { slugifyAndEncode } from "components/tab";
import { useState } from "react";

import styles from "./editor.module.css";
import { reorder } from "./ordering";

import { dashboardTabs, renameDashboardTab } from "utils/gather/tabs";

export default function Tabs({ value, onChange }) {
  const [name, setName] = useState("");
  const [editing, setEditing] = useState(null);
  const tabs = dashboardTabs(value);
  const clean = name.trim();
  const duplicate = tabs.some((tab) => tab !== editing && slugifyAndEncode(tab) === slugifyAndEncode(clean));
  const valid = clean && clean.length <= 80 && slugifyAndEncode(clean) && !duplicate;
  return (
    <section className={styles.card}>
      <h2>Dashboard tabs</h2>
      <p>Groups are assigned in Layout. Removing a tab keeps its groups and shows them on every tab.</p>
      {tabs.map((tab, index) => (
        <div className={styles.heading} key={tab}>
          <strong>{tab}</strong>
          <div className={styles.moves}>
            <button
              type="button"
              aria-label={`Rename ${tab}`}
              onClick={() => {
                setEditing(tab);
                setName(tab);
              }}
            >
              Rename
            </button>
            <button
              type="button"
              aria-label={`Move ${tab} up`}
              disabled={index === 0}
              onClick={() => onChange({ ...value, gather: { ...value.gather, tabs: reorder(tabs, index, -1) } })}
            >
              ↑
            </button>
            <button
              type="button"
              aria-label={`Move ${tab} down`}
              disabled={index === tabs.length - 1}
              onClick={() => onChange({ ...value, gather: { ...value.gather, tabs: reorder(tabs, index, 1) } })}
            >
              ↓
            </button>
            <button
              type="button"
              aria-label={`Remove tab ${tab}`}
              onClick={() => {
                onChange(renameDashboardTab(value, tab, ""));
                if (editing === tab) {
                  setEditing(null);
                  setName("");
                }
              }}
            >
              Remove
            </button>
          </div>
        </div>
      ))}
      <label>
        {editing ? "New tab name" : "Tab name"}
        <input value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />
      </label>
      {duplicate && <p role="alert">A tab with that name or URL already exists.</p>}
      <button
        type="button"
        disabled={!valid}
        onClick={() => {
          onChange(
            editing
              ? renameDashboardTab(value, editing, clean)
              : { ...value, gather: { ...value.gather, tabs: [...tabs, clean] } },
          );
          setName("");
          setEditing(null);
        }}
      >
        {editing ? "Save tab name" : "Add tab"}
      </button>
      {editing && (
        <button
          type="button"
          onClick={() => {
            setName("");
            setEditing(null);
          }}
        >
          Cancel rename
        </button>
      )}
    </section>
  );
}
