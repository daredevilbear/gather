import GatherIcon from "components/gather/icon";
import IconImage from "components/icon-image";

import styles from "./editor.module.css";
import { DragHandle } from "./ordering";
import { iconURL } from "./pickers";

export default function ContentRow({ name, subtitle, icon, kind = "grid", badge, children, open = false, drag, drop }) {
  return (
    <details className={styles.contentRow} open={open || undefined} {...drop}>
      <summary aria-label={`Edit ${name}`}>
        {drag && <DragHandle {...drag} />}
        <span className={styles.contentIcon}>
          {icon ? (
            <IconImage as="img" src={iconURL(icon)} alt="" loading="lazy" width="24" height="24" />
          ) : (
            <GatherIcon name={kind} />
          )}
        </span>
        <span className={styles.contentIdentity}>
          <strong>{name}</strong>
          <small>{subtitle}</small>
        </span>
        {badge && <span className={styles.contentBadge}>{badge}</span>}
        <span className={styles.editAffordance} title="Edit">
          <GatherIcon name="edit" />
        </span>
      </summary>
      <div className={styles.contentFields}>{children}</div>
    </details>
  );
}
