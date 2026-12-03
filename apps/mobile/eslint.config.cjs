const { defineConfig } = require("eslint/config");
const expo = require("eslint-config-expo/flat");
// Loaded by path, not as a dependency: a new dependency in package.json would
// change the native fingerprint and call for a store build (RELEASE.md).
const { default: copy } = require("../../packages/eslint-config/copy.js");

module.exports = defineConfig([
  expo,
  ...copy,
  {
    files: ["*.cjs"],
    languageOptions: {
      globals: {
        __dirname: "readonly",
        module: "readonly",
        require: "readonly",
      },
    },
  },
  { ignores: ["dist/**", ".expo/**", "ios/**", "android/**"] },
  {
    files: ["**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            "next",
            "next/*",
            "react-dom",
            "react-dom/*",
            "@padelaso/app",
            "@padelaso/app/*",
            "**/apps/app/**",
            "**/apps/marketing/**",
          ],
        },
      ],
    },
  },
]);
