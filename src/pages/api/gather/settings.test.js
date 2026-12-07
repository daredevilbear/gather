import { getToken } from "next-auth/jwt";
import { afterEach, expect, it, vi } from "vitest";

import { CONNECTION_FILES } from "utils/gather/config-files";
import { sessionAccess } from "utils/gather/users-store";

import settings from "./settings";

vi.mock("next-auth/jwt", () => ({ getToken: vi.fn() }));
vi.mock("utils/gather/users-store", async (importOriginal) => ({
  ...(await importOriginal()),
  sessionAccess: vi.fn(),
}));

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetAllMocks();
});

it.each([
  ["bootstrap", true],
  ["member", false],
])("checks %s once and lists only the files their permissions allow", async (subject, system) => {
  vi.stubEnv("GATHER_AUTH_ENABLED", "true");
  vi.stubEnv("GATHER_EDITOR_ENABLED", "true");
  vi.stubEnv("GATHER_ADMIN_IDS", "bootstrap");
  const token = { sub: subject };
  getToken.mockResolvedValue(token);
  sessionAccess.mockReturnValue({ role: "admin", enabled: true });
  const res = { json: vi.fn(), setHeader: vi.fn() };

  await settings({ method: "GET", query: {} }, res);

  expect(getToken).toHaveBeenCalledTimes(1);
  expect(sessionAccess).toHaveBeenCalledExactlyOnceWith(token);
  expect(res.setHeader).toHaveBeenCalledWith("Cache-Control", "private, no-store");
  const [body] = res.json.mock.calls[0];
  expect(body.capabilities).toEqual({ system });
  expect(body.files.filter((file) => CONNECTION_FILES.includes(file))).toEqual(system ? CONNECTION_FILES : []);
});
