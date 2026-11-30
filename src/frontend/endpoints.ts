import i18next from "i18next";
import { toast } from "sonner";
import type {
  PluginHostRecord,
  ShellApi,
} from "@termix-ssh/plugin-sdk/frontend";
import type { WebEndpoint } from "../shared/web-endpoint-config";
import {
  onDesktop,
  openWebEndpointExternally,
  openWebEndpointThroughTermix,
} from "./web-endpoint-api";

export const TAB_TYPE = "web-endpoint";

export function webEndpointSettings(host: PluginHostRecord): {
  enableWebUi: boolean;
  webUiConfig: { endpoints: WebEndpoint[] };
} {
  const settings = (
    host.pluginSettings as Record<string, Record<string, unknown>> | undefined
  )?.["web-endpoint"];
  return {
    enableWebUi: settings?.enableWebUi === true,
    webUiConfig: (settings?.webUiConfig as
      { endpoints: WebEndpoint[] } | undefined) ?? {
      endpoints: [],
    },
  };
}

export function endpointsOf(host: PluginHostRecord): WebEndpoint[] {
  const { enableWebUi, webUiConfig } = webEndpointSettings(host);
  if (!enableWebUi) return [];
  return webUiConfig.endpoints ?? [];
}

/** Through Termix opens its own page in a browser, never in a frame. */
export function opensThroughTermix(endpoint: WebEndpoint): boolean {
  return endpoint.access === "termix" && !onDesktop();
}

export function openEndpoint(
  host: PluginHostRecord,
  endpoint: WebEndpoint,
  shell: Pick<ShellApi, "openTab">,
): void {
  if (opensThroughTermix(endpoint)) {
    // Opened now, while the click still counts, or it is blocked as a popup.
    const page = window.open("about:blank", "_blank");
    openWebEndpointThroughTermix(Number(host.id), endpoint.id)
      .then((url) => {
        if (page) {
          page.opener = null;
          page.location.replace(url);
          return;
        }
        // In a sandboxed plugin frame, window.open("about:blank") returns null;
        // calling window.open with the http(s) URL lets the frame shim hand it
        // to the shell to open in a new tab.
        window.open(url, "_blank", "noopener,noreferrer");
      })
      .catch((error: unknown) => {
        page?.close();
        toast.error(
          error instanceof Error
            ? error.message
            : i18next.t("web-endpoint:hosts.webUiOpenFailed"),
        );
      });
    return;
  }
  if (endpoint.render === "external") {
    // No tab at all: the real browser opens it. On the desktop the plugin
    // asks the backend to open it in an isolated window.
    openWebEndpointExternally(
      host as unknown as { id: string; ip: string },
      endpoint,
    ).catch((error: unknown) => {
      toast.error(
        error instanceof Error
          ? error.message
          : i18next.t("web-endpoint:hosts.webUiOpenFailed"),
      );
    });
    return;
  }
  shell.openTab(host, TAB_TYPE, {
    label: endpoint.label,
    data: { endpointId: endpoint.id },
  });
}
