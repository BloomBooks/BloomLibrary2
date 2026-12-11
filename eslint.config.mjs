import globals from "globals";
import tseslint from "typescript-eslint";
import pluginReact from "eslint-plugin-react";
import pluginReactHooks from "eslint-plugin-react-hooks";

export default [
    {
        files: ["**/*.{js,mjs,cjs,ts,jsx,tsx}"],
        ...pluginReact.configs.flat.recommended,
    },
    // { languageOptions: { globals: globals.browser } },
    ...tseslint.configs.recommended,
    {
        plugins: {
            react: pluginReact,
            "react-hooks": pluginReactHooks,
        },
        rules: {
            "no-var": "warn",
            "prefer-const": "warn",
            "no-bitwise": "warn",
            "no-warning-comments": [
                1,
                { terms: ["nocommit"], location: "anywhere" },
            ],

            "@typescript-eslint/no-explicit-any": "off",
            "@typescript-eslint/no-unused-vars": "off",
            "@typescript-eslint/ban-types": "off",
            "@typescript-eslint/ban-ts-comment": "off",
            "@typescript-eslint/no-empty-object-type": "off",
            "@typescript-eslint/reportUnusedDisableDirectives": "off",
            "react/react-in-jsx-scope": "off",
            "react/display-name": "off",
            "react/no-unescaped-entities": "off",
            "react/no-unknown-property": ["error", { ignore: ["css"] }],
            "no-restricted-syntax": [
                "error",
                {
                    selector:
                        "CallExpression[callee.object.name='React'][callee.property.name='lazy'], CallExpression[callee.name='lazy']",
                    message:
                        "Use codeSplit() from src/codeSplit.tsx to load a component from a separate js file.",
                },
                {
                    selector:
                        ":function CallExpression[callee.name='codeSplit']",
                    message:
                        "Call codeSplit at module scope: one made inside a function is a new component type each time, so React remounts its child on every render.",
                },
            ],
            ...pluginReactHooks.configs.recommended.rules,
        },
        ignores: ["node_modules", "public"],

        // We need this until/if we get all the rules sorted out after switching to vite
        linterOptions: { reportUnusedDisableDirectives: "off" },

        settings: {
            react: {
                version: "detect",
            },
        },
    },
    {
        // The one place that calls React.lazy, for every other file to use.
        files: ["src/codeSplit.tsx"],
        rules: { "no-restricted-syntax": "off" },
    },
];
