// @vitest-environment node
import { ESLint } from "eslint";
import { fileURLToPath } from "node:url";
import { describe, it, expect } from "vitest";

// Checks the no-restricted-syntax rules in eslint.config.mjs that send every code split through
// codeSplit() and keep each codeSplit() call at module scope.
const eslint = new ESLint({
    cwd: fileURLToPath(new URL("..", import.meta.url)),
});

describe("the lint rules for code splitting", () => {
    it.each([
        {
            name: "reports React.lazy at module scope outside the helper",
            errors: 1,
            filePath: "src/components/Example.tsx",
            code: `import React from "react";
const Inner = React.lazy(() => import("./Inner"));
export const Wrapper = () => <Inner />;`,
        },
        {
            name: "reports an imported lazy called inside a component",
            errors: 1,
            filePath: "src/components/Example.tsx",
            code: `import { lazy } from "react";
export function Wrapper() {
    const Inner = lazy(() => import("./Inner"));
    return <Inner />;
}`,
        },
        {
            name: "allows React.lazy in the helper itself",
            errors: 0,
            filePath: "src/codeSplit.tsx",
            code: `import React from "react";
export function codeSplit(load: any) {
    return React.lazy(load);
}`,
        },
        {
            name: "reports codeSplit called inside a component",
            errors: 1,
            filePath: "src/components/Example.tsx",
            code: `import { codeSplit } from "../codeSplit";
export const Wrapper = () => {
    const Inner = codeSplit(() => import("./Inner"));
    return <Inner />;
};`,
        },
        {
            name: "allows codeSplit at module scope",
            errors: 0,
            filePath: "src/components/Example.tsx",
            code: `import { codeSplit } from "../codeSplit";
export const Wrapper = codeSplit(() => import("./Inner"));`,
        },
    ])("$name", async ({ code, errors, filePath }) => {
        const [result] = await eslint.lintText(code, { filePath });
        const splitErrors = result.messages.filter(
            (m) => m.ruleId === "no-restricted-syntax"
        );
        expect(splitErrors).toHaveLength(errors);
    });
});
