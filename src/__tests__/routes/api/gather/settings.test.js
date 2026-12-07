import { getToken } from "next-auth/jwt";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import handler from "pages/api/gather/settings";
import { validEditorOrigin } from "utils/gather/admin";
import { CONNECTION_FILES } from "utils/gather/config-files";
import { createStore } from "utils/gather/config-store";
import { sessionAccess } from "utils/gather/users-store";

vi.mock("next-auth/jwt", () => ({ getToken: vi.fn() }));
vi.mock("utils/gather/admin", async (importOriginal) => ({
  ...(await importOriginal()),
  validEditorOrigin: vi.fn(),
}));
vi.mock("utils/gather/users-store", async (importOriginal) => ({
  ...(await importOriginal()),
  sessionAccess: vi.fn(),
}));
vi.mock("utils/config/config", () => ({ CONF_DIR: "/test" }));
vi.mock("utils/gather/config-store", async (importOriginal) => {
  const original = await importOriginal();
  return { ...original, createStore: vi.fn() };
});
function response() {
  const res = { setHeader: vi.fn(), json: vi.fn(), status: vi.fn(), revalidate: vi.fn().mockResolvedValue() };
  res.status.mockReturnValue(res);
  return res;
}

function authorize(system = true) {
  const token = { sub: system ? "bootstrap" : "member" };
  getToken.mockResolvedValue(token);
  sessionAccess.mockReturnValue({ role: "admin", enabled: true });
  return token;
}

beforeEach(() => {
  vi.stubEnv("GATHER_AUTH_ENABLED", "true");
  vi.stubEnv("GATHER_EDITOR_ENABLED", "true");
  vi.stubEnv("GATHER_ADMIN_IDS", "bootstrap");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetAllMocks();
});

describe("settings API", () => {
  it("rejects unauthorized readers before accessing config files", async () => {
    getToken.mockResolvedValue(null);
    const res = response();
    await handler({ method: "GET", query: { file: "settings.yaml" } }, res);
    expect(res.status).toHaveBeenCalledWith(403);
    expect(createStore).not.toHaveBeenCalled();
    expect(res.setHeader).toHaveBeenCalledWith("Cache-Control", "private, no-store");
  });
  it.each([true, false])("checks the session once and lists files allowed by system access %s", async (system) => {
    const token = authorize(system);
    const res = response();

    await handler({ method: "GET", query: {} }, res);

    expect(getToken).toHaveBeenCalledTimes(1);
    expect(sessionAccess).toHaveBeenCalledExactlyOnceWith(token);
    const [body] = res.json.mock.calls[0];
    expect(body.capabilities).toEqual({ system });
    expect(body.files.filter((file) => CONNECTION_FILES.includes(file))).toEqual(system ? CONNECTION_FILES : []);
  });
  it("rejects cross-origin save attempts even for administrators", async () => {
    authorize();
    validEditorOrigin.mockReturnValue(false);
    const save = vi.fn();
    createStore.mockReturnValue({ save });
    const res = response();
    await handler({ method: "POST", body: { action: "save" } }, res);
    expect(res.status).toHaveBeenCalledWith(403);
    expect(save).not.toHaveBeenCalled();
  });
  it("saves through the versioned store then revalidates dashboard props", async () => {
    authorize();
    validEditorOrigin.mockReturnValue(true);
    const save = vi.fn().mockResolvedValue({ revision: "next" });
    createStore.mockReturnValue({ save, backups: vi.fn().mockResolvedValue([]) });
    const res = response();
    await handler(
      { method: "POST", body: { action: "save", file: "settings.yaml", text: "title: Test", revision: "old" } },
      res,
    );
    expect(save).toHaveBeenCalledWith("settings.yaml", "title: Test", "old", undefined);
    expect(res.revalidate).toHaveBeenCalledWith("/");
    expect(res.json).toHaveBeenCalledWith({
      revision: "next",
      backups: [],
      applied: true,
      capabilities: { system: true },
    });
  });
  it("validates source without mutating any files", async () => {
    authorize();
    validEditorOrigin.mockReturnValue(true);
    const save = vi.fn();
    createStore.mockReturnValue({ save });
    const res = response();
    await handler(
      { method: "POST", body: { action: "validate", file: "widgets.yaml", text: "- greeting: {text: Hello}" } },
      res,
    );
    expect(save).not.toHaveBeenCalled();
    expect(res.json).toHaveBeenCalledWith({ valid: true });
  });
});

it("denies connection reads and writes to ordinary administrators", async () => {
  authorize(false);
  const store = { document: vi.fn(), save: vi.fn() };
  createStore.mockReturnValue(store);
  for (const method of ["GET", "POST"]) {
    const res = response();
    await handler(
      { method, query: { file: "docker.yaml" }, body: { file: "docker.yaml", action: "save", text: "{}" } },
      res,
    );
    expect(res.status).toHaveBeenCalledWith(403);
  }
  expect(store.document).not.toHaveBeenCalled();
  expect(store.save).not.toHaveBeenCalled();
});
