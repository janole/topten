import js from "@eslint/js";
import stylistic from "@stylistic/eslint-plugin";
import simpleImportSort from "eslint-plugin-simple-import-sort";
import eslintPluginUnicorn from "eslint-plugin-unicorn";
import globals from "globals";
import tseslint from "typescript-eslint";

// House style, adapted for a single Node and Workers package.

const localRules = {
    rules: {
        "single-line-imports": {
            meta: {
                type: "layout",
                docs: {
                    description: "Enforce import declarations on a single line",
                },
                schema: [],
                fixable: "whitespace",
                messages: {
                    singleLineImport: "Import declarations must stay on a single line.",
                },
            },
            create(context)
            {
                const sourceCode = context.sourceCode;

                return {
                    ImportDeclaration(node)
                    {
                        if (!node.loc || node.loc.start.line === node.loc.end.line) return;

                        context.report({
                            node,
                            messageId: "singleLineImport",
                            fix(fixer)
                            {
                                const text = sourceCode.getText(node);
                                const fixed = text.replace(/\s+/g, " ").trim();

                                return fixer.replaceText(node, fixed);
                            },
                        });
                    },
                };
            },
        },
    },
};

export default tseslint.config(
    {
        ignores: ["**/dist/**", "**/node_modules/**", "**/coverage/**"],
    },
    js.configs.recommended,
    {
        files: ["src/**/*.ts", "test/**/*.ts"],
        extends: [tseslint.configs.strictTypeChecked],
        languageOptions: {
            globals: globals.node,
            parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
        },
        plugins: {
            "@stylistic": stylistic,
            "simple-import-sort": simpleImportSort,
            "local": localRules,
            "unicorn": eslintPluginUnicorn,
        },
        rules: {
            "no-undef": "off",
            "no-redeclare": "off",
            "@typescript-eslint/no-redeclare": "error",
            "curly": "warn",
            "eqeqeq": "warn",
            "no-dupe-keys": "error",
            "@typescript-eslint/restrict-plus-operands": ["error", { allowNumberAndString: true }],
            "@typescript-eslint/restrict-template-expressions": ["error", { allowNumber: true }],
            "@typescript-eslint/no-explicit-any": "error",
            "@typescript-eslint/consistent-type-imports": ["error", {
                prefer: "type-imports",
                fixStyle: "separate-type-imports",
            }],
            "@typescript-eslint/no-unused-vars": ["error", {
                argsIgnorePattern: "^_",
                varsIgnorePattern: "^_",
                caughtErrorsIgnorePattern: "^_",
            }],
            "@typescript-eslint/no-unused-expressions": ["error", {
                allowShortCircuit: true,
            }],
            "@typescript-eslint/naming-convention": ["warn", {
                selector: "import",
                format: ["camelCase", "PascalCase"],
            }],
            "local/single-line-imports": "error",
            "simple-import-sort/imports": "error",
            "simple-import-sort/exports": "error",
            "unicorn/filename-case": ["error", { case: "kebabCase" }],
            "max-lines": ["warn", { max: 2000, skipBlankLines: true, skipComments: true }],
            "complexity": ["warn", { max: 15, variant: "classic" }],
            "@stylistic/brace-style": ["error", "allman", { allowSingleLine: true }],
            "@stylistic/quotes": ["error", "double"],
            "@stylistic/comma-dangle": ["error", "always-multiline"],
            "@stylistic/indent": ["error", 4],
            "@stylistic/eol-last": ["error", "always"],
            "@stylistic/no-trailing-spaces": "error",
            "@stylistic/object-curly-spacing": ["error", "always"],
            "@stylistic/semi": ["error", "always"],
        },
    },
    {
        // Everything else must also run on Cloudflare Workers.
        files: ["src/**/*.ts"],
        ignores: ["src/server.ts", "src/sqlite-store.ts", "src/backup.ts", "src/admin.ts"],
        rules: {
            "no-restricted-imports": ["error", { patterns: ["node:*", "@hono/node-server*"] }],
        },
    },
    {
        files: ["test/**/*.ts"],
        rules: {
            // node:test tracks its own promises.
            "@typescript-eslint/no-floating-promises": "off",
        },
    },
    {
        // Config files are plain Node modules.
        files: ["**/*.mjs", "**/*.cjs", "**/*.js"],
        languageOptions: {
            globals: globals.node,
        },
    },
);
