import { defineConfig, loadEnv, Plugin } from "vite";
import react from "@vitejs/plugin-react";
import legacy from "@vitejs/plugin-legacy";
import svgr from "vite-plugin-svgr";
import browserslistToEsbuild from "browserslist-to-esbuild";
import { build as esbuild } from "esbuild";
import fs from "fs";
import path from "path";
import { sentryRelease } from "./src/sentryRelease";
import packageJson from "./package.json";

// The oldest browsers we support. "browserslist" in package.json is the one place they are set;
// see "Browser support" in AGENTS.md for everything that must change with it.
const supportedBrowsers = packageJson.browserslist;
// The same browsers as esbuild targets, e.g. "chrome64", so that newer syntax (e.g. `?.`) is lowered.
const esbuildTargets = browserslistToEsbuild(supportedBrowsers);

export default defineConfig(({ mode }) => {
    // The environment, and the .env files that Vite reads. For the developer server only: nothing
    // from here goes into the built site.
    const env = loadEnv(mode, process.cwd(), "");
    return {
        resolve: {
            alias: {
                FilterTypes: path.resolve(
                    __dirname,
                    "src/data-layer/types/FilterTypes"
                ),
            },
        },
        define: {
            // Tags each Sentry event with the commit that was built, so an issue resolved "in the
            // next release" stays resolved when an old build still open in a tab reports it again.
            // GitHub Actions sets GITHUB_SHA; local builds have none and send no release.
            __SENTRY_RELEASE__: JSON.stringify(
                sentryRelease(process.env.GITHUB_SHA)
            ),
        },
        server: {
            open: true,

            proxy: {
                // get past the CORS issue. getBloomApiUrl() detects we are running locally and uses "/api" so that we come here.
                "/api": {
                    target: "https://api.bloomlibrary.org",
                    changeOrigin: true,
                    secure: true,
                    rewrite: (path) => path.replace(/^\/api/, ""),
                },
                // The same, for when a page is opened with ?api=staging (see getApiChoice()).
                "/staging-api": {
                    target: "https://staging-api.bloomlibrary.org",
                    changeOrigin: true,
                    secure: true,
                    rewrite: (path) => path.replace(/^\/staging-api/, ""),
                },
                // A local copy of the Bloom API's Supabase functions, for a developer who sets this
                // variable; see "Review comments" in README.md.
                ...(env.VITE_LOCAL_SUPABASE_FUNCTIONS && {
                    "/local-supabase-functions": {
                        target: env.VITE_LOCAL_SUPABASE_FUNCTIONS,
                        changeOrigin: true,
                        headers: {
                            "x-bloom-worker-secret":
                                env.BLOOM_WORKER_SECRET ?? "",
                        },
                        rewrite: (path) =>
                            path.replace(/^\/local-supabase-functions/, ""),
                    },
                }),
                "/s3": {
                    target: "https://s3.amazonaws.com",
                    changeOrigin: true,
                    rewrite: (path) => {
                        return path.replace(/^\/s3/, "");
                    },
                },
            },
        },
        build: {
            outDir: "build",
            // Before we used vite, assets went into "static", so we're keeping it that way to minimize CD changes.
            assetsDir: "static",
            target: esbuildTargets,
        },

        plugins: [
            bundleBookNavigationInterceptorPlugin(), // For when Bloom Player needs to follow links in books
            serveTranslationsPlugin(),
            copyTranslationsPlugin(),
            // if you import an svg file with this ?react at the end, it will be converted to a React component
            svgr({
                include: "**/*.svg?react",
            }),
            react(),
            // The core-js polyfills that supportedBrowsers need, in the modern chunks only: no
            // legacy (nomodule) bundle. See "Browser support" in AGENTS.md.
            legacy({
                renderLegacyChunks: false,
                modernTargets: supportedBrowsers,
                modernPolyfills: true,
            }),
        ],
    };
});

function bundleBookNavigationInterceptorPlugin(): Plugin {
    const serviceWorkerPath = "/book-navigation-interceptor-sw.js";
    const sourceFilePath = path.resolve(
        __dirname,
        "src/book-navigation-interceptor-sw.js"
    );

    return {
        name: "bundle-book-navigation-interceptor",
        configureServer(server) {
            // The book-navigation interceptor must be served from the site root so it can
            // register with scope "/" and intercept /book/... requests to make book navigation/links inside books work
            server.middlewares.use(
                serviceWorkerPath,
                async (_req, res, next) => {
                    try {
                        // During dev, bundle the worker to a single file so it keeps
                        // working as a classic service worker even though its source
                        // imports shared modules from src.
                        const bundledWorker = await bundleBookNavigationInterceptor(
                            sourceFilePath
                        );

                        res.setHeader("Content-Type", "application/javascript");
                        res.end(bundledWorker);
                    } catch (error) {
                        next(error as Error);
                    }
                }
            );
        },
        async writeBundle({ dir }) {
            const buildDir = dir || path.join(__dirname, "build");
            const bundledWorker = await bundleBookNavigationInterceptor(
                sourceFilePath
            );
            fs.writeFileSync(
                path.join(buildDir, "book-navigation-interceptor-sw.js"),
                bundledWorker
            );
        },
    };
}

async function bundleBookNavigationInterceptor(entryPoint: string) {
    const result = await esbuild({
        entryPoints: [entryPoint],
        bundle: true,
        format: "iife",
        platform: "browser",
        target: esbuildTargets,
        write: false,
    });

    const outputFile = result.outputFiles?.[0];
    if (!outputFile) {
        throw new Error(
            "Failed to bundle book-navigation interceptor service worker"
        );
    }

    return outputFile.text;
}

// Copies translation files from src to build
function copyTranslationsPlugin(): Plugin {
    // BloomLibrary.org is where the source (English) files are. We don't need them in the build.
    // I tried hard to make crowdin not download qaa-x-test but to no avail. I tried using the config file
    // and even directly putting --exclude-language on the command line call.
    const excludedDirectories = ["BloomLibrary.org", "qaa-x-test"];

    return {
        name: "copy-translations-plugin",
        writeBundle({ dir }) {
            const buildDir = dir || path.join(__dirname, "build");
            const srcTranslationsDir = path.join(__dirname, "src/translations");
            const buildTranslationsDir = path.join(buildDir, "translations");

            fs.mkdirSync(buildTranslationsDir, { recursive: true });

            fs.readdirSync(srcTranslationsDir, { withFileTypes: true })
                .filter(
                    (entry) =>
                        // We don't want the files (README.md, etc.), only the language directories.
                        entry.isDirectory() &&
                        !excludedDirectories.includes(entry.name)
                )
                .forEach((language) => {
                    fs.cpSync(
                        path.join(srcTranslationsDir, language.name),
                        path.join(buildTranslationsDir, language.name),
                        { recursive: true }
                    );
                });
        },
    };
}

// Used to serve translation files when running `vp run dev`
function serveTranslationsPlugin(): Plugin {
    return {
        name: "serve-translations",
        configureServer(server) {
            server.middlewares.use("/translations", (req, res, next) => {
                if (!req.url) {
                    next();
                    return;
                }

                // URL format: /translations/lang/BloomLibrary.org/file.json
                const parts = req.url.split("/");
                if (parts.length >= 4) {
                    const lang = parts[1];
                    const filename = parts[parts.length - 1];
                    const filePath = path.join(
                        __dirname,
                        "src/translations",
                        lang,
                        "BloomLibrary.org",
                        decodeURIComponent(filename)
                    );

                    if (fs.existsSync(filePath)) {
                        const content = fs.readFileSync(filePath, "utf8");
                        res.setHeader("Content-Type", "application/json");
                        res.end(content);
                        return;
                    } else {
                        console.error(
                            `Attempted to serve nonexistent translation file ${filePath}`
                        );
                    }
                }
                next();
            });
        },
    };
}
