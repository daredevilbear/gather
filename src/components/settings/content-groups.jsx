import GatherIcon from "components/gather/icon";
import * as yaml from "js-yaml";
import { useContext, useEffect, useState } from "react";
import useSWR from "swr";

import ContentRow from "./content-row";
import { object, PersonalEditorContext } from "./editor-context";
import styles from "./editor.module.css";
import { DragHandle, Move, moveTo, reorder, useOrdering } from "./ordering";
import { IconPicker, IntegrationPicker } from "./pickers";

import { dashboardTabs } from "utils/gather/tabs";

export function Groups({ value, onChange, bookmarks = false, layout = {}, tabs = [], onEditLayout }) {
  const [collapsed, setCollapsed] = useState({});
  const [renaming, setRenaming] = useState(null);
  const [newEntry, setNewEntry] = useState(null);
  const ordering = useOrdering((scope, from, to) => {
    if (scope.startsWith("group:")) {
      // Move within the displayed tab while preserving interleaved groups on other tabs.
      const indices = value
        .map((group, index) => ({ group, index }))
        .filter(({ group }) => `group:${layout[Object.keys(group)[0]]?.tab || ""}` === scope)
        .map(({ index }) => index);
      const reordered = moveTo(
        indices.map((index) => value[index]),
        from,
        to,
      );
      const next = [...value];
      indices.forEach((index, position) => {
        next[index] = reordered[position];
      });
      onChange(next);
      setCollapsed({});
      setRenaming(null);
    } else {
      const groupIndex = Number(scope.slice(6));
      const [name, entries] = Object.entries(value[groupIndex])[0];
      onChange(value.map((group, index) => (index === groupIndex ? { [name]: moveTo(entries, from, to) } : group)));
    }
    setNewEntry(null);
  });
  if (!Array.isArray(value)) return <p>Use the source view to repair this configuration.</p>;
  const total = value.reduce(
    (count, group) => count + (Array.isArray(Object.values(group)[0]) ? Object.values(group)[0].length : 0),
    0,
  );
  return (
    <div className={styles.contentList}>
      <span className={styles.orderAnnouncement} role="status">
        {ordering.announcement}
      </span>
      <p className={styles.orderHint}>
        Drag the handles to reorder within a group or tab. Use Alt + ↑ / ↓ on a handle with the keyboard.
      </p>
      <div className={styles.contentToolbar}>
        <p>
          {total} {bookmarks ? "bookmark" : "service"}
          {total === 1 ? "" : "s"} across {value.length} {value.length === 1 ? "group" : "groups"}
        </p>
        <button
          type="button"
          onClick={() => {
            onChange([...value, { [`New group ${value.length + 1}`]: [] }]);
            setRenaming(value.length);
          }}
        >
          + Add group
        </button>
      </div>
      {value
        .map((group, i) => ({ group, i }))
        .sort((a, b) => {
          const rank = (group) => tabs.indexOf(layout[Object.keys(group)[0]]?.tab);
          return rank(a.group) - rank(b.group);
        })
        .map(({ group, i }, displayIndex, ordered) => {
          const [name, entries] = Object.entries(group)[0] || ["", []];
          if (!Array.isArray(entries)) return <p key={i}>Group {name} requires a list. Use the source view.</p>;
          const displayName = layout[name]?.displayName || name;
          const groupScope = `group:${layout[name]?.tab || ""}`;
          const peers = ordered.filter(
            ({ group: peer }) => (layout[Object.keys(peer)[0]]?.tab || "") === (layout[name]?.tab || ""),
          );
          const groupPosition = peers.findIndex(({ i: index }) => index === i);
          const update = (list) => onChange(value.map((g, n) => (n === i ? { [name]: list } : g)));
          const add = () => {
            update([
              ...entries,
              {
                [bookmarks ? "New bookmark" : "New service"]: bookmarks
                  ? [{ href: "https://", icon: "", abbr: "" }]
                  : { href: "https://", description: "", icon: "" },
              },
            ]);
            setNewEntry(`${i}:${entries.length}`);
            setCollapsed({ ...collapsed, [i]: false });
          };
          return (
            <div key={i}>
              {(displayIndex === 0 ||
                layout[Object.keys(ordered[displayIndex - 1].group)[0]]?.tab !== layout[name]?.tab) && (
                <h2 className={styles.tabHeading}>{layout[name]?.tab || "Every tab"}</h2>
              )}
              <section
                className={styles.contentGroup}
                aria-label={name || "Unnamed group"}
                {...ordering.target(groupScope, groupPosition)}
              >
                <div className={styles.groupBar}>
                  <DragHandle {...ordering.handle(groupScope, groupPosition, `group ${name}`, peers.length)} />
                  <button
                    className={styles.groupToggle}
                    type="button"
                    aria-label={`${collapsed[i] ? "Expand" : "Collapse"} group ${name}`}
                    aria-expanded={!collapsed[i]}
                    onClick={() => setCollapsed({ ...collapsed, [i]: !collapsed[i] })}
                  >
                    <span className={collapsed[i] ? styles.closedChevron : undefined}>
                      <GatherIcon name="chevron" />
                    </span>
                    <strong>{displayName || "Unnamed group"}</strong>
                    <span className={styles.contentBadge}>{entries.length}</span>
                  </button>
                  <button
                    type="button"
                    onClick={add}
                    aria-label={`Add ${bookmarks ? "bookmark" : "service"} to ${name}`}
                  >
                    + Add
                  </button>
                  <button
                    type="button"
                    aria-label={`Edit group ${name}`}
                    title="Edit group"
                    onClick={() => setRenaming(renaming === i ? null : i)}
                  >
                    <GatherIcon name="edit" />
                  </button>
                </div>
                {renaming === i && (
                  <div className={styles.contentFields}>
                    <h3>{displayName}</h3>
                    <p>Rename this group in Layout. Its services and connection references stay together.</p>
                    <div className={styles.groupEditActions}>
                      {onEditLayout && (
                        <button type="button" onClick={onEditLayout}>
                          Edit name & layout
                        </button>
                      )}
                      <Move
                        label={name || "group"}
                        index={i}
                        length={value.length}
                        move={(d) => {
                          onChange(reorder(value, i, d));
                          setRenaming(i + d);
                        }}
                        remove={() => {
                          onChange(value.filter((_, n) => n !== i));
                          setRenaming(null);
                        }}
                      />
                    </div>
                    <div className={styles.groupEditFooter}>
                      <button type="button" onClick={() => setRenaming(null)}>
                        Done
                      </button>
                    </div>
                  </div>
                )}
                {!collapsed[i] && (
                  <div className={styles.groupEntries}>
                    {!entries.length && (
                      <p className={styles.emptyGroup}>
                        No {bookmarks ? "bookmarks" : "services"} yet. Add your first one above.
                      </p>
                    )}
                    {entries.map((entry, j) => {
                      const [entryName, config] = Object.entries(entry)[0] || ["", {}];
                      const details = Array.isArray(config) ? config[0] : config;
                      return (
                        <ContentRow
                          key={j}
                          name={entryName || "Unnamed entry"}
                          subtitle={details?.href || details?.description || "No destination set"}
                          icon={details?.icon}
                          kind={bookmarks ? "bookmark" : "grid"}
                          badge={details?.widget ? "widget" : null}
                          open={newEntry === `${i}:${j}`}
                          drag={ordering.handle(`entry:${i}`, j, entryName, entries.length)}
                          drop={ordering.target(`entry:${i}`, j)}
                        >
                          <label>
                            {bookmarks ? "Bookmark name" : "Service name"}
                            <input
                              value={entryName}
                              onChange={(e) =>
                                update(entries.map((x, n) => (n === j ? { [e.target.value]: config } : x)))
                              }
                            />
                          </label>
                          <EntryDetails
                            value={config}
                            bookmarks={bookmarks}
                            onChange={(next) => update(entries.map((x, n) => (n === j ? { [entryName]: next } : x)))}
                          />
                          <Move
                            label={entryName || "entry"}
                            index={j}
                            length={entries.length}
                            move={(d) => {
                              update(reorder(entries, j, d));
                              setNewEntry(null);
                            }}
                            remove={() => {
                              update(entries.filter((_, n) => n !== j));
                              setNewEntry(null);
                            }}
                          />
                        </ContentRow>
                      );
                    })}
                  </div>
                )}
              </section>
            </div>
          );
        })}
    </div>
  );
}
export default function OrganizedGroups({ request, ...props }) {
  const [settings, setSettings] = useState({});
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    request(null, "settings.yaml")
      .then((doc) => {
        const next = yaml.load(doc.text, { schema: yaml.JSON_SCHEMA });
        if (active) setSettings(next || {});
      })
      .catch(() => {
        if (active) setError("Tab grouping could not be loaded. Groups are shown in configuration order.");
      });
    return () => {
      active = false;
    };
  }, [request]);
  return (
    <>
      {error && <p role="status">{error}</p>}
      <Groups {...props} layout={settings.layout || {}} tabs={dashboardTabs(settings)} />
    </>
  );
}
function PersonalIntegration({ value, onChange, request }) {
  const { data } = useSWR(["personal-integration-catalog", request], () => request(null, "shared-services"));
  const services = data?.services || [];
  return (
    <label>
      Shared integration
      <select
        value={value.gatherSharedService ? JSON.stringify(value.gatherSharedService) : ""}
        onChange={(event) => {
          const next = { ...value };
          if (event.target.value) next.gatherSharedService = JSON.parse(event.target.value);
          else delete next.gatherSharedService;
          onChange(next);
        }}
      >
        <option value="">No integration</option>
        {services.map((service) => (
          <option key={JSON.stringify(service)} value={JSON.stringify(service)}>
            {service.group} / {service.name}
          </option>
        ))}
      </select>
      <small>Use data from a shared service. Credentials remain in server settings.</small>
    </label>
  );
}
function EntryDetails({ value, onChange, bookmarks }) {
  const personal = useContext(PersonalEditorContext);
  const fields = bookmarks
    ? [
        ["href", "Link URL"],
        ["abbr", "Short label"],
        ["icon", "Icon"],
      ]
    : [
        ["href", "Service URL"],
        ["description", "Description"],
        ["icon", "Icon"],
      ];
  const links = bookmarks && Array.isArray(value) ? value : [value];
  return (
    <>
      {links.map((link, index) => {
        if (!object(link)) return <p key={index}>This custom entry can be edited in Source.</p>;
        const update = (next) =>
          onChange(bookmarks && Array.isArray(value) ? value.map((item, n) => (n === index ? next : item)) : next);
        let favicon = "";
        try {
          const destination = new URL(link.href);
          if (["https:", "http:"].includes(destination.protocol) && !destination.username && !destination.password)
            favicon = new URL("/favicon.ico", destination.origin).href;
        } catch {}
        return (
          <div key={index}>
            <div className={styles.grid}>
              {fields.map(([key, label]) =>
                key === "icon" ? (
                  <IconPicker key={key} value={link.icon} onChange={(icon) => update({ ...link, icon })} />
                ) : (
                  <label key={key}>
                    {label}
                    <input
                      type={key === "href" && !link.href?.startsWith("/") ? "url" : "text"}
                      value={link[key] || ""}
                      onChange={(e) => update({ ...link, [key]: e.target.value })}
                    />
                  </label>
                ),
              )}
            </div>
            {bookmarks && (
              <div className={styles.faviconChoice}>
                <button type="button" disabled={!favicon} onClick={() => update({ ...link, icon: favicon })}>
                  Use website favicon
                </button>
                <p>
                  Loads the icon from this site’s /favicon.ico address. If the site uses a different path, choose an
                  icon or upload one.
                </p>
              </div>
            )}
            {!bookmarks && link.vcenterServer && (
              <section className={styles.notice}>
                <p>
                  vCenter: {link.vcenterServer} ·{" "}
                  {link.vcenterHost
                    ? "Linked ESXi host with health and resource metrics"
                    : link.vcenterVM
                      ? "Linked VM with power status, live utilization and allocated resources"
                      : "Inventory summary"}
                </p>
                <button
                  type="button"
                  onClick={() => {
                    const next = { ...link };
                    delete next.vcenterServer;
                    delete next.vcenterVM;
                    delete next.vcenterHost;
                    delete next.vcenterSummary;
                    update(next);
                  }}
                >
                  Remove vCenter link
                </button>
                <p>The service card and its URL are kept.</p>
              </section>
            )}
            {!bookmarks && personal && (
              <PersonalIntegration value={link} onChange={update} request={personal.request} />
            )}
            {!bookmarks && !personal && (
              <IntegrationPicker
                value={link.widget}
                onChange={(widget) => {
                  const next = { ...link };
                  if (widget) next.widget = widget;
                  else delete next.widget;
                  update(next);
                }}
              />
            )}
          </div>
        );
      })}
      <p className={styles.sourceHint}>Custom options are preserved. Use Source to edit them.</p>
    </>
  );
}
