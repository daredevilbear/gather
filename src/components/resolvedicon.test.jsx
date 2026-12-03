// @vitest-environment jsdom

import { fireEvent, render, screen } from "@testing-library/react";
import { createElement } from "react";
import { describe, expect, it, vi } from "vitest";

import { SettingsContext } from "utils/contexts/settings";
import { ThemeContext } from "utils/contexts/theme";

vi.mock("next/image", () => ({
  default: ({ src, alt, onError }) =>
    createElement("img", { src, alt, "data-testid": "next-image", "data-src": src, "data-alt": alt, onError }),
}));

import ResolvedIcon from "./resolvedicon";

function renderWithContexts(ui, { settings = {}, theme = "dark" } = {}) {
  function Contexts({ children }) {
    return (
      <SettingsContext.Provider value={{ settings, setSettings: () => {} }}>
        <ThemeContext.Provider value={{ theme, setTheme: vi.fn() }}>{children}</ThemeContext.Provider>
      </SettingsContext.Provider>
    );
  }
  return render(ui, { wrapper: Contexts });
}

describe("components/resolvedicon", () => {
  it("renders direct URL icons via next/image", () => {
    renderWithContexts(<ResolvedIcon icon="http://example.com/x.png" alt="x" />);
    expect(screen.getByTestId("next-image").getAttribute("data-src")).toBe("http://example.com/x.png");
  });

  it("renders relative URL icons via next/image", () => {
    renderWithContexts(<ResolvedIcon icon="/icons/x.png" alt="x" />);
    expect(screen.getByTestId("next-image").getAttribute("data-src")).toBe("/icons/x.png");
  });

  it("renders selfh.st icons for sh- prefix with extension", () => {
    renderWithContexts(<ResolvedIcon icon="sh-test.webp" alt="x" />);
    expect(screen.getByTestId("next-image").getAttribute("data-src")).toContain("/webp/test.webp");
  });

  it("renders selfh.st icons as svg or png based on file extension", () => {
    renderWithContexts(<ResolvedIcon icon="sh-test.svg" alt="x" />);
    expect(screen.getByTestId("next-image").getAttribute("data-src")).toContain("/svg/test.svg");

    renderWithContexts(<ResolvedIcon icon="sh-test.png" alt="x" />);
    expect(screen.getAllByTestId("next-image")[1].getAttribute("data-src")).toContain("/png/test.png");
  });

  it("renders mdi icons as a masked div and supports custom hex colors", () => {
    const { container } = renderWithContexts(<ResolvedIcon icon="mdi-home-#ff00ff" />, {
      settings: { iconStyle: "theme" },
      theme: "dark",
    });

    const div = container.querySelector("div");
    // Browser normalizes hex colors to rgb() strings on assignment.
    expect(div.style.background).toMatch(/(#ff00ff|rgb\(255, 0, 255\))/);
    expect(div.getAttribute("style")).toContain("home.svg");
  });

  it("renders si icons with a masked div using the configured icon style", () => {
    const { container } = renderWithContexts(<ResolvedIcon icon="si-github" />, {
      settings: { iconStyle: "gradient" },
      theme: "light",
    });

    const div = container.querySelector("div");
    expect(div.getAttribute("style")).toContain("github.svg");
    expect(div.style.background).toContain("linear-gradient");
  });

  it.each([
    ["home-assistant", "png", "home-assistant"],
    ["plex.png", "png", "plex"],
    ["tautulli.webp", "webp", "tautulli"],
    ["plex.svg", "svg", "plex"],
  ])("tries selfh.st for %s after Dashboard Icons fails", (icon, extension, name) => {
    renderWithContexts(<ResolvedIcon icon={icon} alt="Service logo" />);
    const image = () => screen.getByTestId("next-image");
    const path = `${extension}/${name}.${extension}`;
    expect(image()).toHaveAttribute("data-src", `https://cdn.jsdelivr.net/gh/homarr-labs/dashboard-icons/${path}`);

    fireEvent.error(image());
    expect(image()).toHaveAttribute("data-src", `https://cdn.jsdelivr.net/gh/selfhst/icons@main/${path}`);
    expect(image()).toHaveAttribute("data-alt", "Service logo");

    if (extension !== "png") fireEvent.error(image());
    const lastAttempt = image();
    expect(lastAttempt).toHaveAttribute("data-src", `https://cdn.jsdelivr.net/gh/selfhst/icons@main/png/${name}.png`);
    fireEvent.error(lastAttempt);
    expect(image()).toBe(lastAttempt);
  });

  it.each([
    "https://cdn.jsdelivr.net/gh/homarr-labs/dashboard-icons@main/png/plex.png",
    "https://raw.githubusercontent.com/homarr-labs/dashboard-icons/main/png/plex.png",
  ])("also retries direct Dashboard Icons URLs matching the current catalog", (icon) => {
    renderWithContexts(<ResolvedIcon icon={icon} />);
    expect(screen.getByTestId("next-image")).toHaveAttribute("data-src", icon);
    fireEvent.error(screen.getByTestId("next-image"));
    expect(screen.getByTestId("next-image")).toHaveAttribute(
      "data-src",
      "https://cdn.jsdelivr.net/gh/selfhst/icons@main/png/plex.png",
    );
  });

  it.each([
    "https://example.com/png/plex.png",
    "/api/gather/icons/plex.png",
    "https://cdn.jsdelivr.net/gh/homarr-labs/dashboard-icons@v1.0.0/png/plex.png",
  ])("keeps the supplied source on failure for %s", (icon) => {
    renderWithContexts(<ResolvedIcon icon={icon} />);
    fireEvent.error(screen.getByTestId("next-image"));
    expect(screen.getByTestId("next-image")).toHaveAttribute("data-src", icon);
  });

  it("starts with Dashboard Icons again when a service's configured icon changes", () => {
    const { rerender } = renderWithContexts(<ResolvedIcon icon="plex.png" />);
    fireEvent.error(screen.getByTestId("next-image"));
    expect(screen.getByTestId("next-image").getAttribute("data-src")).toContain("/selfhst/");
    rerender(<ResolvedIcon icon="jellyfin.png" />);
    expect(screen.getByTestId("next-image").getAttribute("data-src")).toContain("/dashboard-icons/png/jellyfin.png");
  });
});
