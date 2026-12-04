// @vitest-environment node
import { ESLint } from "eslint";
import { fileURLToPath } from "node:url";
import { describe, it, expect } from "vitest";

// Checks the no-restricted-syntax rule for React.lazy in eslint.config.mjs.
const eslint = new ESLint({
    cwd: fileURLToPath(new URL("..", import.meta.url)),
});

describe("the lint rule that keeps React.lazy at module scope", () => {
    it.each([
        {
            name: "reports React.lazy called inside a component",
            errors: 1,
            code: `import React from "react";
export const Wrapper = () => {
    const Inner = React.lazy(() => import("./Inner"));
    return <Inner />;
};`,
        },
        {
            name: "reports an imported lazy called inside a component",
            errors: 1,
            code: `import { lazy } from "react";
export function Wrapper() {
    const Inner = lazy(() => import("./Inner"));
    return <Inner />;
}`,
        },
        {
            name: "allows React.lazy at module scope",
            errors: 0,
            code: `import React from "react";
const Inner = React.lazy(() => import("./Inner"));
export const Wrapper = () => <Inner />;`,
        },
    ])("$name", async ({ code, errors }) => {
        const [result] = await eslint.lintText(code, {
            filePath: "src/components/Example.tsx",
        });
        const lazyErrors = result.messages.filter(
            (m) => m.ruleId === "no-restricted-syntax"
        );
        expect(lazyErrors).toHaveLength(errors);
    });
});
