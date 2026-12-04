// Where the suite's copy of the site runs, and what makes it use dev.bloomlibrary.org's data.
//
// The site picks its database from the hostname it is served under (getDataSourceForHostname in
// src/connection/DataSource.ts): a hostname that starts with "dev" reads and writes
// dev-server.bloomlibrary.org, and any other, localhost included, reads and writes production's.
// So the suite opens the site as dev.localhost, which browsers resolve to this machine like
// localhost itself, and Vite's dev server accepts as one of its own hostnames.

/** The port of the suite's Vite dev server. Not 5174, which `pnpm dev` uses for a developer. */
export const kDevSitePort = 5175;

export const kDevSiteBaseUrl = `http://dev.localhost:${kDevSitePort}`;

/** Production's parse server. No request of the suite may reach it. */
export const kProductionParseServerHost = "server.bloomlibrary.org";
