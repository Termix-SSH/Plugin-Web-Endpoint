import { describe, expect, it, vi } from "vitest";
import type { PluginContext } from "@termix-ssh/plugin-sdk/backend";
import { checkCommand, downEndpoints } from "../../src/backend/operations.js";

describe("checkCommand", () => {
  it("quotes the path so it cannot break out", () => {
    const command = checkCommand({
      id: "a",
      label: "A",
      scheme: "http",
      port: 8080,
      path: "/x';rm -rf /;'",
    } as never);
    expect(command).toContain("'http://127.0.0.1:8080/x'\'';rm -rf /;'\'''");
  });
});

describe("Windows status checks", () => {
  it("detects Windows once and sends encoded PowerShell checks", async () => {
    const getHost = vi.fn(async () => ({
      endpoints: [
        {
          id: "https",
          label: "HTTPS",
          scheme: "https",
          port: 8443,
          access: "direct",
          render: "external",
          ignoreCert: true,
        },
        {
          id: "http",
          label: "HTTP",
          scheme: "http",
          port: 8080,
          access: "direct",
          render: "external",
        },
      ],
    }));
    const exec = vi
      .fn()
      .mockResolvedValueOnce({ stdout: "Windows_NT\r\n" })
      .mockResolvedValue({ stdout: "200\r\n" });
    const ctx = {
      settings: { getHost },
      ssh: { exec },
    } as unknown as PluginContext;

    expect(await downEndpoints(ctx, 1)).toEqual([]);
    expect(await downEndpoints(ctx, 1)).toEqual([]);
    expect(exec).toHaveBeenCalledTimes(5);
    expect(exec.mock.calls[0][1]).toBe("cmd /c echo %OS%");
    const commands = exec.mock.calls.slice(1).map((call) => String(call[1]));
    expect(
      commands.every((command) => command.startsWith("powershell.exe ")),
    ).toBe(true);
    const script = Buffer.from(
      commands[0].split(" ").at(-1)!,
      "base64",
    ).toString("utf16le");
    expect(script).toContain("https://127.0.0.1:8443/");
    expect(script).toContain("$ignoreCert = $true");
  });
});
