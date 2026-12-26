import { DataSource } from "../src/connection/DataSource";
import { createParseConnection } from "../src/connection/ParseConnectionConfig";

// Where the suite's copy of the site runs, and what makes it use dev.bloomlibrary.org's data.
//
// The site picks its database from the hostname it is served under (getDataSourceForHostname in
// src/connection/DataSource.ts). So the suite opens the site as dev.localhost, which that rule
// sends to dev.bloomlibrary.org's data, which browsers resolve to this machine like localhost
// itself, and which Vite's dev server accepts as one of its own hostnames.

/** The port of the suite's Vite dev server. Not 5174, which `pnpm dev` uses for a developer. */
export const kDevSitePort = 5175;

export const kDevSiteBaseUrl = `http://dev.localhost:${kDevSitePort}`;

/** The host of the parse server that the site uses for `source`'s data. */
export function parseServerHost(source: DataSource): string {
    return new URL(createParseConnection(source).url).hostname;
}

/** The key of the site's Firebase project, as src/authentication/firebase/firebase.ts has it. */
export const kFirebaseApiKey = "AIzaSyACJ7fi7_Rg_bFgTIacZef6OQckr6QKoTY";
