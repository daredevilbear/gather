import { useState } from "react";

import styles from "./editor.module.css";

export default function TokenList({
  title,
  values,
  onChange,
  pattern = "^.+$",
  placeholder = "Add an item",
  limit = 100,
}) {
  const [draft, setDraft] = useState("");
  const valid = new RegExp(pattern).test(draft.trim()) && !values.includes(draft.trim()) && values.length < limit;
  function add() {
    if (valid) {
      onChange([...values, draft.trim()]);
      setDraft("");
    }
  }
  return (
    <div className={styles.tokenList}>
      <strong>{title}</strong>
      <div className={styles.tokens}>
        {values.map((value) => (
          <span key={value}>
            {value}
            <button
              type="button"
              aria-label={`Remove ${value}`}
              onClick={() => onChange(values.filter((item) => item !== value))}
            >
              ×
            </button>
          </span>
        ))}
      </div>
      <div className={styles.add}>
        <input
          aria-label={title}
          placeholder={placeholder}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              add();
            }
          }}
        />
        <button type="button" disabled={!valid} onClick={add}>
          Add
        </button>
      </div>
      {draft && !valid && <small>Use a unique, valid name{values.length >= limit ? ` (maximum ${limit})` : ""}.</small>}
    </div>
  );
}
