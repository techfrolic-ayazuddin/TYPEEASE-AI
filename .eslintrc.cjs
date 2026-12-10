module.exports = {
  root: true,
  env: { es2022: true, browser: true, node: true },
  parser: "@typescript-eslint/parser",
  parserOptions: { ecmaVersion: "latest", sourceType: "module", ecmaFeatures: { jsx: true } },
  extends: [
    "@electron-toolkit",
    "eslint:recommended",
    "plugin:@typescript-eslint/recommended",
    "plugin:react-hooks/recommended",
    "prettier",
  ],
  plugins: ["@typescript-eslint", "react-hooks", "react-refresh"],
  ignorePatterns: ["out", "release", "dist", "node_modules", "coverage", "scripts/*.mjs", "docs/evidence/**"],
  rules: {
    "react-hooks/rules-of-hooks": "error",
    "react-hooks/exhaustive-deps": "warn",
    "react-refresh/only-export-components": ["warn", { allowConstantExport: true }],
    "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_", varsIgnorePattern: "^_" }],
    "@typescript-eslint/no-explicit-any": "error",
    "no-undef": "off",
  },
  overrides: [
    {
      // Shared UI files export variant helpers alongside components by design.
      files: ["src/shared/ui/**/*.tsx"],
      rules: { "react-refresh/only-export-components": "off" },
    },
    { files: ["*.cjs"], rules: { "@typescript-eslint/no-require-imports": "off" } },
  ],
};
