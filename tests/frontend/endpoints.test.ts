import { afterEach, describe, expect, it, vi } from "vitest";
import type { PluginHostRecord } from "@termix-ssh/plugin-sdk/frontend";
import type { WebEndpoint } from "../../src/shared/web-endpoint-config";

const mocks = vi.hoisted(() => ({
  openThroughTermix: vi.fn(),
}));

vi.mock("../../src/frontend/web-endpoint-api", () => ({
  onDesktop: () => false,
  openWebEndpointThroughTermix: (...args: unknown[]) =>
    mocks.openThroughTermix(...args),
}));

import { openEndpoint } from "../../src/frontend/endpoints";

const host = { id: 42 } as unknown as PluginHostRecord;
const endpoint: WebEndpoint = {
  id: "ep-1",
  label: "Proxmox",
  scheme: "https",
  port: 8006,
  access: "termix",
  render: "external",
};

describe("openEndpoint (Through Termix)", () => {
  afterEach(() => {
    mocks.openThroughTermix.mockReset();
    vi.restoreAllMocks();
  });

  it("opens the returned URL via window.open when about:blank returns null in a sandboxed frame", async () => {
    const targetUrl = "https://ep1.proxy.example.com/session";
    mocks.openThroughTermix.mockResolvedValue(targetUrl);
    const openSpy = vi.spyOn(window, "open").mockReturnValue(null);

    openEndpoint(host, endpoint, { openTab: vi.fn() });

    await vi.waitFor(() => {
      expect(openSpy).toHaveBeenCalledTimes(2);
    });
    expect(openSpy).toHaveBeenNthCalledWith(1, "about:blank", "_blank");
    expect(openSpy).toHaveBeenNthCalledWith(
      2,
      targetUrl,
      "_blank",
      "noopener,noreferrer",
    );
  });

  it("navigates the pre-opened blank tab when window.open returns a window", async () => {
    const targetUrl = "https://ep1.proxy.example.com/session";
    mocks.openThroughTermix.mockResolvedValue(targetUrl);
    const replace = vi.fn();
    const fakePage = { opener: window, location: { replace }, close: vi.fn() };
    const openSpy = vi
      .spyOn(window, "open")
      .mockReturnValue(fakePage as unknown as Window);

    openEndpoint(host, endpoint, { openTab: vi.fn() });

    await vi.waitFor(() => {
      expect(replace).toHaveBeenCalledWith(targetUrl);
    });
    expect(fakePage.opener).toBeNull();
    expect(openSpy).toHaveBeenCalledTimes(1);
  });
});
