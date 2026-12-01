import type {
  PluginContext,
  PluginOperationContext,
} from "@termix-ssh/plugin-sdk/backend";
import { encodePowerShellCommand } from "@termix-ssh/plugin-sdk/host-commands";
import {
  parseWebUiConfig,
  type WebEndpoint,
} from "../shared/web-endpoint-config.js";

function requireHost(context: PluginOperationContext): number {
  if (context.hostId === undefined) throw new Error("This needs a host");
  return context.hostId;
}

function quote(value: string): string {
  return `'${value.replace(/'/g, `'\''`)}'`;
}

/** curl on the host itself, so it works for direct and tunnel endpoints. */
export function checkCommand(endpoint: WebEndpoint, windows = false): string {
  const path = endpoint.path?.startsWith("/") ? endpoint.path : "/";
  const url = `${endpoint.scheme}://127.0.0.1:${endpoint.port}${path}`;
  if (windows) {
    const script = `$url = '${url.replace(/'/g, "''")}'
$ignoreCert = ${endpoint.ignoreCert ? "$true" : "$false"}
if (Get-Command curl.exe -ErrorAction SilentlyContinue) {
  $curlArgs = @('-s', '-o', 'NUL', '--max-time', '10', '-w', '%{http_code}')
  if ($ignoreCert) { $curlArgs += '-k' }
  $code = & curl.exe @curlArgs $url
  if ($LASTEXITCODE -eq 0) { $code } else { '000' }
  exit
}
try {
  if ($ignoreCert) {
    [Net.ServicePointManager]::ServerCertificateValidationCallback = { $true }
  }
  $request = [Net.HttpWebRequest]::Create($url)
  $request.AllowAutoRedirect = $false
  $request.Timeout = 10000
  $response = $request.GetResponse()
} catch {
  $response = $_.Exception.GetBaseException().Response
}
if ($response) {
  [int]$response.StatusCode
  $response.Dispose()
} else {
  '000'
}`;
    return `powershell.exe -NoProfile -NonInteractive -EncodedCommand ${encodePowerShellCommand(script)}`;
  }
  return `command -v curl >/dev/null || { echo nocurl; exit 0; }; curl -sk -o /dev/null --max-time 10 -w '%{http_code}' ${quote(url)} || echo 000`;
}

const shells = new WeakMap<PluginContext, Map<number, Promise<boolean>>>();

async function endpointStatus(
  ctx: PluginContext,
  hostId: number,
  endpoint: WebEndpoint,
): Promise<string> {
  let hosts = shells.get(ctx);
  if (!hosts) {
    hosts = new Map();
    shells.set(ctx, hosts);
  }
  let probe = hosts.get(hostId);
  if (!probe) {
    const cache = hosts;
    probe = ctx.ssh
      .exec(hostId, "cmd /c echo %OS%", {
        purpose: "web-endpoint-check",
        timeoutMs: 10000,
      })
      .then((result) => /^Windows_NT$/i.test(result.stdout.trim()))
      .catch((error: unknown) => {
        cache.delete(hostId);
        throw error;
      });
    hosts.set(hostId, probe);
  }
  const result = await ctx.ssh.exec(
    hostId,
    checkCommand(endpoint, await probe),
    {
      purpose: "web-endpoint-check",
      timeoutMs: 20000,
    },
  );
  return result.stdout.trim();
}

/** Endpoints of a host that do not answer, as acting user over SSH. */
export async function downEndpoints(
  ctx: PluginContext,
  hostId: number,
): Promise<WebEndpoint[]> {
  const config = parseWebUiConfig(
    await ctx.settings.getHost(hostId, "webUiConfig"),
  );
  const down: WebEndpoint[] = [];
  for (const endpoint of config.endpoints) {
    const code = await endpointStatus(ctx, hostId, endpoint);
    if (code !== "nocurl" && !/^[1-4]\d\d$/.test(code)) down.push(endpoint);
  }
  return down;
}

/** Web endpoints as actions: list them and check that each one answers. */
export function registerOperations(ctx: PluginContext): void {
  if (typeof ctx.operations?.register !== "function") return;

  const endpointsOf = async (hostId: number) =>
    parseWebUiConfig(await ctx.settings.getHost(hostId, "webUiConfig"))
      .endpoints;

  ctx.operations.register("web-endpoint.check", {
    run: async (_input, context) => {
      const hostId = requireHost(context);
      const endpoints = await endpointsOf(hostId);
      if (endpoints.length === 0) {
        return {
          summary: "No web endpoints",
          data: { rows: [], status: "unknown", label: "None" },
        };
      }
      const rows = [];
      for (const endpoint of endpoints) {
        const code = await endpointStatus(ctx, hostId, endpoint);
        rows.push({
          id: endpoint.id,
          name: endpoint.label,
          port: endpoint.port,
          answer: code === "nocurl" ? "curl missing" : code,
          up: /^[1-4]\d\d$/.test(code),
        });
      }
      const down = rows.filter((row) => !row.up);
      const label = down.length
        ? `${down.map((row) => row.name).join(", ")} down`
        : `${rows.length} up`;
      return {
        summary: label,
        data: { rows, status: down.length ? "fail" : "ok", label },
      };
    },
  });
}
