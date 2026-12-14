import React, { useEffect, useState } from "react";
import { IntlShape, useIntl } from "react-intl";
import {
    addDownloadToken,
    DownloadSessionRejectedError,
    ensureDownloadSession,
} from "../../connection/DownloadSession";

// Starts the download of a book file from api.bloomlibrary.org/v1/fs (a URL from
// getArtifactDownloadUrl), with the download token that the API asks for added to the URL (see
// DownloadSession.ts). Every button or link that downloads a book file uses this, directly or
// through BookDownloadLink.
//
// If the API rejects the browser (403), the user is told and may try again; if they don't, nothing
// downloads. Any other failure (Turnstile can't load, the network or the API fails) starts the
// download anyway, without a token: the API decides whether to serve it, and a problem on our side
// shouldn't block a download that the API might allow.
// Resolves true once the download has started, or false if the user gave up.
export async function downloadBookFile(
    url: string,
    l10n: IntlShape,
    ensureSession: () => Promise<string> = ensureDownloadSession
): Promise<boolean> {
    let downloadUrl = url;
    try {
        downloadUrl = addDownloadToken(url, await ensureSession());
    } catch (error) {
        if (error instanceof DownloadSessionRejectedError) {
            const retry = window.confirm(
                l10n.formatMessage({
                    id: "book.download.sessionRejected",
                    defaultMessage:
                        "Sorry, Bloom Library could not confirm that this download request came from a person using a web browser. Click OK to try again.",
                })
            );
            if (retry) return downloadBookFile(url, l10n, ensureSession);
            return false;
        }
        console.warn("Could not get a download session", error);
    }
    // Empty download attribute: the server names the file.
    followUrl(downloadUrl, "");
    return true;
}

// A link that downloads a book file. It keeps its href so it still looks and behaves like a link
// (e.g. "copy link address"), but a click goes through downloadBookFile so the download carries a
// token. The empty download attribute keeps the browser from first navigating the whole SPA to
// the URL; the server names the file.
export const BookDownloadLink: React.FunctionComponent<{
    url: string;
    className?: string;
    // Runs once the download has started (not if the user gives up), e.g. for analytics.
    onDownloadStarted?: () => void;
}> = (props) => {
    const l10n = useIntl();
    return (
        <a
            href={props.url}
            download=""
            className={props.className}
            onClick={(event) => {
                event.preventDefault();
                downloadBookFile(props.url, l10n).then((started) => {
                    if (started) props.onDownloadStarted?.();
                });
            }}
        >
            {props.children}
        </a>
    );
};

// How often useDownloadToken asks for its token again. The session answers from its cache until
// the token is within kExpiryMarginMs (60 s) of expiring, then renews it, so asking more often
// than that margin keeps the links' token current.
export const kDownloadTokenRefreshMs = 30 * 1000;

// What useDownloadToken gives: `pending` is true until the first request for a token has
// succeeded or failed; after a failure `token` is undefined and the links go without one, as
// downloadBookFile's do.
export interface IDownloadToken {
    pending: boolean;
    token?: string;
}

// A download token for links that a user opens without going through downloadBookFile (the staff
// formats panel opens files in a new tab, where waiting for a token after the click would trip
// popup blockers). It is fetched when the component that uses it mounts, if enabled, so mount it
// only when it is shown, and renewed while it stays mounted. After a failure it stops asking, so
// an open panel doesn't keep running Turnstile against an API that refuses or isn't there.
export function useDownloadToken(
    enabled: boolean,
    ensureSession: () => Promise<string> = ensureDownloadSession
): IDownloadToken {
    const [state, setState] = useState<{ settled: boolean; token?: string }>({
        settled: false,
    });
    useEffect(() => {
        if (!enabled) return;
        let mounted = true;
        const refresh = () =>
            ensureSession().then(
                (token) => {
                    if (mounted) setState({ settled: true, token });
                },
                (error) => {
                    console.warn("Could not get a download token", error);
                    window.clearInterval(timer);
                    // A failed renewal keeps the token we have; it is good until it expires.
                    if (mounted)
                        setState((previous) => ({
                            ...previous,
                            settled: true,
                        }));
                }
            );
        // refresh's failure handler runs after this line, so `timer` is set by then.
        const timer = window.setInterval(refresh, kDownloadTokenRefreshMs);
        refresh();
        return () => {
            mounted = false;
            window.clearInterval(timer);
        };
    }, [enabled, ensureSession]);
    return { pending: enabled && !state.settled, token: state.token };
}

// There ought to be an easier way of doing this, but I can't find it.
// https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/API/downloads/download
// indicates that there is an api browser.downloads.download, but it's not supported on at least
// one browser, so this is safer.
// Appreciation to https://davidwalsh.name/javascript-download for this idea.
// The idea is to do whatever the browser would normally do when a link is clicked,
// if the link has the specified url as its href, and (optionally) the specified fileName
// as its download attribute. With a filename, the user will be given a chance to
// save the specified file from the URL. Without one, potentially we might navigate to the
// link, but the other main use case besides a simple file download is downloading to Bloom desktop,
//  where the URL is a special one that causes Bloom Desktop to be launched to handle the download.
export function followUrl(url: string, fileName?: string) {
    // Create an invisible A element
    const a = document.createElement("a");
    a.style.display = "none";
    document.body.appendChild(a);

    // Set the HREF to the thing we want to download.
    a.href = url;

    // Use download attribute to specify filename and prevent actually navigating.
    // An empty one lets the server's Content-Disposition name the file.
    if (fileName !== undefined) {
        a.setAttribute("download", fileName);
    }

    // Trigger the download by simulating click
    a.click();

    document.body.removeChild(a);
}
