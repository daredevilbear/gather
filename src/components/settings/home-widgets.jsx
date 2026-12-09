import { useState } from "react";

import ContentRow from "./content-row";
import styles from "./editor.module.css";
import { Move, moveTo, reorder, useOrdering } from "./ordering";
import { Catalog, GuidedFields, IconPicker } from "./pickers";
import TokenList from "./token-list";
import widgetCatalogPolicy from "./widget-catalog-policy.json";

export const HOME_WIDGETS = [
  {
    id: "greeting",
    name: "Greeting",
    description: "A personal welcome on Home",
    defaults: { text: "Welcome home.", personalize: true },
    fields: [
      { key: "text", title: "Greeting" },
      { key: "personalize", kind: "boolean", title: "Include your first name" },
    ],
  },
  {
    id: "search",
    name: "Search",
    description: "Search the web from your dashboard",
    defaults: { provider: "google", target: "_blank" },
    fields: [
      { key: "provider", options: ["google", "duckduckgo", "bing", "baidu", "brave", "custom"] },
      { key: "target", options: ["_blank", "_self"] },
      { key: "showSearchSuggestions", kind: "boolean" },
    ],
  },
  {
    id: "datetime",
    name: "Date & time",
    description: "Your local date and clock",
    defaults: { text_size: "xl", format: { dateStyle: "long", timeStyle: "short" } },
    fields: [
      { key: "text_size", options: ["xs", "sm", "md", "xl", "2xl", "3xl", "4xl"] },
      { key: "format.dateStyle", title: "Date format", options: ["short", "medium", "long", "full"] },
      { key: "format.timeStyle", title: "Time format", options: ["short", "medium", "long", "full"] },
    ],
  },
  {
    id: "openmeteo",
    name: "Weather",
    description: "Local forecast · no API key needed",
    defaults: { label: "Weather", units: "metric" },
    fields: [
      { key: "label", title: "Location name" },
      { key: "latitude", kind: "number", min: -90, max: 90 },
      { key: "longitude", kind: "number", min: -180, max: 180 },
      { key: "units", options: ["metric", "imperial"] },
    ],
  },
  {
    id: "weatherapi",
    name: "WeatherAPI",
    description: "Current weather with your WeatherAPI key",
    defaults: { units: "metric", provider: "weatherapi" },
    fields: [
      { key: "label", title: "Location name" },
      { key: "latitude", kind: "number", min: -90, max: 90 },
      { key: "longitude", kind: "number", min: -180, max: 180 },
      { key: "units", options: ["metric", "imperial"] },
      {
        key: "provider",
        title: "Shared key provider",
        options: ["weatherapi"],
        help: "Select WeatherAPI to use the operator’s shared provider key when the widget key is blank.",
      },
      {
        key: "apiKey",
        kind: "password",
        title: "WeatherAPI key",
        help: "API key or an unresolved variable reference. Blank uses the shared key when the WeatherAPI provider is selected.",
      },
      { key: "cache", kind: "number", min: 1, step: 1, title: "Cache duration (minutes)", help: "Default: 5 minutes." },
      {
        key: "format.maximumFractionDigits",
        kind: "number",
        min: 0,
        max: 20,
        step: 1,
        title: "Temperature decimal places",
      },
    ],
  },
  {
    id: "resources",
    name: "Resources",
    description: "CPU, memory and uptime",
    defaults: { cpu: true, memory: true },
    fields: [
      { key: "cpu", kind: "boolean", title: "CPU usage" },
      { key: "memory", kind: "boolean" },
      { key: "uptime", kind: "boolean" },
      { key: "cputemp", kind: "boolean" },
      { key: "units", options: ["metric", "imperial"] },
    ],
  },
  { id: "logo", name: "Logo", description: "Your own mark on Home", defaults: {}, fields: [] },
  {
    id: "glances",
    name: "Glances",
    description: "Monitor a remote host",
    defaults: { cpu: true, mem: true },
    fields: [
      { key: "url", kind: "url" },
      { key: "username" },
      { key: "password", kind: "password" },
      { key: "version", options: ["3", "4"] },
      { key: "cpu", kind: "boolean" },
      { key: "mem", kind: "boolean", title: "Memory" },
      { key: "uptime", kind: "boolean" },
    ],
  },
  {
    id: "unifi_console",
    name: "UniFi Controller",
    description: "Network connectivity at a glance",
    defaults: {},
    fields: [
      { key: "url", kind: "url" },
      { key: "site" },
      { key: "username" },
      { key: "password", kind: "password" },
      { key: "key", kind: "password", help: "Use an API key or a local username and password." },
    ],
  },
  {
    id: "openweathermap",
    name: "OpenWeatherMap",
    description: "Weather with your OpenWeatherMap key",
    defaults: { units: "metric", provider: "openweathermap" },
    fields: [
      { key: "label", title: "Location name" },
      { key: "latitude", kind: "number", min: -90, max: 90 },
      { key: "longitude", kind: "number", min: -180, max: 180 },
      { key: "units", options: ["metric", "imperial"] },
      { key: "apiKey", kind: "password" },
    ],
  },
  {
    id: "kubernetes",
    name: "Kubernetes",
    description: "Cluster and node resource usage",
    defaults: { cluster: { show: true, cpu: true, memory: true }, nodes: { show: false } },
    fields: [
      { key: "cluster.show", kind: "boolean", title: "Show cluster" },
      { key: "cluster.cpu", kind: "boolean", title: "Cluster CPU" },
      { key: "cluster.memory", kind: "boolean", title: "Cluster memory" },
      { key: "nodes.show", kind: "boolean", title: "Show nodes" },
    ],
  },
  {
    id: "longhorn",
    name: "Longhorn",
    description: "Storage usage · provider configured in Source",
    defaults: { total: true, nodes: true, labels: true },
    fields: [
      { key: "total", kind: "boolean", title: "Total storage" },
      { key: "nodes", kind: "boolean", title: "Show nodes" },
      { key: "labels", kind: "boolean", title: "Show labels" },
      { key: "expanded", kind: "boolean" },
    ],
  },
  {
    id: "stocks",
    name: "Stocks",
    description: "Watchlist · Finnhub key configured in Source",
    defaults: { provider: "finnhub", color: true, watchlist: [] },
    fields: [{ key: "color", kind: "boolean", title: "Color price changes" }],
  },
];

const pretty = (s) => s.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/^./, (c) => c.toUpperCase());

export default function HomeWidgets({ value, onChange, personal }) {
  const [library, setLibrary] = useState(false);
  const ordering = useOrdering((scope, from, to) => onChange(moveTo(value, from, to)));
  if (!Array.isArray(value)) return <p>Use Source to repair this widget list.</p>;
  return (
    <section className={styles.contentGroup}>
      <div className={styles.widgetToolbar}>
        <div>
          <span className={styles.orderAnnouncement} role="status">
            {ordering.announcement}
          </span>
          <h2>
            Your Home widgets <span className={styles.contentBadge}>{value.length}</span>
          </h2>
          <p>Drag the handles to arrange your Home widgets.</p>
        </div>
        <button type="button" onClick={() => setLibrary(!library)}>
          {library ? "Close library" : "Add Home widget"}
        </button>
      </div>
      {library && (
        <Catalog
          title="Home widget library"
          items={
            personal
              ? HOME_WIDGETS.filter((item) => widgetCatalogPolicy.personalHomeAllowed.includes(item.id))
              : HOME_WIDGETS
          }
          onSelect={(item) => {
            onChange([...value, { [item.id]: structuredClone(item.defaults) }]);
            setLibrary(false);
          }}
        />
      )}
      {value.map((widget, index) => {
        const [type, config] = Object.entries(widget)[0] || [];
        const item = HOME_WIDGETS.find((entry) => entry.id === type);
        return (
          <ContentRow
            key={index}
            name={item?.name || pretty(type || "Widget")}
            subtitle={item?.description || `Position ${index + 1} on Home`}
            kind={
              type === "search" ? "search" : type === "datetime" ? "history" : type === "greeting" ? "person" : "home"
            }
            badge="widget"
            drag={ordering.handle("widgets", index, item?.name || type, value.length)}
            drop={ordering.target("widgets", index)}
          >
            {type === "logo" && (
              <IconPicker
                value={config.icon}
                onChange={(icon) =>
                  onChange(value.map((entry, i) => (i === index ? { [type]: { ...config, icon } } : entry)))
                }
              />
            )}
            {type === "stocks" && (
              <TokenList
                title="Watchlist"
                values={Array.isArray(config.watchlist) ? config.watchlist : []}
                pattern="^[A-Z0-9.^:-]+$"
                limit={8}
                placeholder="Ticker, e.g. AAPL"
                onChange={(watchlist) =>
                  onChange(value.map((entry, i) => (i === index ? { [type]: { ...config, watchlist } } : entry)))
                }
              />
            )}
            {item ? (
              <GuidedFields
                fields={[
                  ...item.fields
                    .filter((field) => !personal || !["apiKey", "key", "username", "password"].includes(field.key))
                    .map((field) =>
                      type === "weatherapi" && ["latitude", "longitude"].includes(field.key)
                        ? { ...field, required: config[field.key === "latitude" ? "longitude" : "latitude"] != null }
                        : field,
                    ),
                  ...(type === "search" && config.provider === "custom"
                    ? [{ key: "url", kind: "url", title: "Search URL" }]
                    : []),
                ]}
                value={config}
                onChange={(next) => onChange(value.map((entry, i) => (i === index ? { [type]: next } : entry)))}
              />
            ) : (
              <p>This widget uses custom settings. Edit them in Source.</p>
            )}
            {["openmeteo", "weatherapi"].includes(type) && (
              <p>Enter both coordinates, or leave both empty to use the browser’s location.</p>
            )}
            <Move
              label={item?.name || type || "widget"}
              index={index}
              length={value.length}
              move={(direction) => onChange(reorder(value, index, direction))}
              remove={() => onChange(value.filter((_, i) => i !== index))}
            />
          </ContentRow>
        );
      })}
      <p className={styles.sourceHint}>Additional widget options remain available in Source.</p>
    </section>
  );
}
