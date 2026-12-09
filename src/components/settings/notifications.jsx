import styles from "./editor.module.css";
import { IconPicker } from "./pickers";
import TokenList from "./token-list";

export default function Notifications({ value, onChange }) {
  return (
    <section className={styles.card}>
      <h2>Push & topics</h2>
      <p>
        Choose the topics you want to receive and how push notifications look. Leave a field empty to use the default.
        Connection credentials are managed by your server administrator.
      </p>
      <TokenList
        title="Subscribed topics"
        values={value.topics ? value.topics.split(",") : []}
        pattern="^[A-Za-z0-9_-]+$"
        placeholder="Topic name"
        onChange={(topics) => {
          const next = { ...value };
          if (topics.length) next.topics = topics.join(",");
          else delete next.topics;
          onChange(next);
        }}
      />
      <p className={styles.sourceHint}>
        Leave empty to use server defaults. The notification account needs access to these topics.
      </p>
      <label>
        Push app name
        <input
          value={value.appName || ""}
          placeholder="Gather"
          onChange={(e) => {
            const next = { ...value };
            if (e.target.value) next.appName = e.target.value;
            else delete next.appName;
            onChange(next);
          }}
        />
      </label>
      <IconPicker
        title="Push icon"
        localOnly
        value={value.icon}
        onChange={(icon) => {
          const next = { ...value };
          if (icon) next.icon = icon;
          else delete next.icon;
          onChange(next);
        }}
      />
    </section>
  );
}
