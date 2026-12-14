// Gets a Cloudflare Turnstile token, which proves to api.bloomlibrary.org that a request comes from
// a real browser on Bloom Library (see DownloadSession.ts). The Turnstile script is loaded the first
// time a token is needed, so pages where nobody downloads a book never load it.

// Bloom Library's production site key goes here. A site key is public (it is in every page that
// shows the widget); its secret key is set only on the API worker. Cloudflare's dashboard limits
// the key to the hostnames it lists, so this key works only on bloomlibrary.org and its subdomains.
const kProductionSiteKey = "";

// Cloudflare's documented test key for an invisible widget that always passes. It works on any
// host, including localhost, and its token (XXXX.DUMMY.TOKEN.XXXX) is accepted only by the
// matching test secret key; a worker that has the production secret answers 403.
export const kAlwaysPassesTestSiteKey = "1x00000000000000000000BB";

export function getTurnstileSiteKey(
    hostname: string = window.location.hostname
): string {
    const onBloomLibrary =
        hostname === "bloomlibrary.org" ||
        hostname.endsWith(".bloomlibrary.org");
    return onBloomLibrary && kProductionSiteKey
        ? kProductionSiteKey
        : kAlwaysPassesTestSiteKey;
}

const kScriptUrl =
    "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
const kScriptLoadTimeoutMs = 15000;

interface ITurnstile {
    render(container: HTMLElement, options: Record<string, unknown>): string;
    remove(widgetId: string): void;
}

declare global {
    interface Window {
        turnstile?: ITurnstile;
    }
}

let scriptLoading: Promise<ITurnstile> | undefined;

function loadTurnstile(): Promise<ITurnstile> {
    if (window.turnstile) return Promise.resolve(window.turnstile);
    if (!scriptLoading) {
        scriptLoading = new Promise<ITurnstile>((resolve, reject) => {
            const script = document.createElement("script");
            script.src = kScriptUrl;
            script.async = true;
            const fail = (reason: string) => {
                window.clearTimeout(timer);
                // Let a later download try to load it again.
                scriptLoading = undefined;
                script.remove();
                reject(new Error(reason));
            };
            const timer = window.setTimeout(
                () => fail("Turnstile script took too long to load"),
                kScriptLoadTimeoutMs
            );
            script.onload = () => {
                window.clearTimeout(timer);
                if (window.turnstile) resolve(window.turnstile);
                else fail("Turnstile script loaded without defining turnstile");
            };
            script.onerror = () => fail("Turnstile script failed to load");
            document.head.appendChild(script);
        });
    }
    return scriptLoading;
}

// Resolves with a single-use token, or rejects if Turnstile can't load or can't produce one.
// The widget is invisible unless Cloudflare decides the user must interact with it; then it shows
// in the corner of the page until the user completes it.
export async function getTurnstileToken(
    siteKey: string = getTurnstileSiteKey()
): Promise<string> {
    const turnstile = await loadTurnstile();
    const container = document.createElement("div");
    container.style.position = "fixed";
    container.style.right = "16px";
    container.style.bottom = "16px";
    container.style.zIndex = "2000"; // above MUI dialogs (1300)
    document.body.appendChild(container);
    let widgetId: string | undefined;
    try {
        return await new Promise<string>((resolve, reject) => {
            widgetId = turnstile.render(container, {
                sitekey: siteKey,
                action: "download",
                appearance: "interaction-only",
                callback: (token: string) => resolve(token),
                // Returning true tells Turnstile that we handled the error, so it doesn't retry.
                "error-callback": (code: string) => {
                    reject(new Error(`Turnstile error ${code}`));
                    return true;
                },
                "expired-callback": () =>
                    reject(new Error("Turnstile token expired")),
                "timeout-callback": () =>
                    reject(new Error("Turnstile challenge timed out")),
            });
        });
    } finally {
        if (widgetId !== undefined) turnstile.remove(widgetId);
        container.remove();
    }
}
