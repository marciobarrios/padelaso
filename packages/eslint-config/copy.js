// Flags user-facing text written directly in components (MAR-328). Text that
// people read belongs in the shared messages, so every language gets it: see
// "Copy and languages" in AGENTS.md.
//
// Shared by the web app and the marketing site (through `./next`) and by the
// native app (`apps/mobile/eslint.config.cjs`).
import i18next from "eslint-plugin-i18next";

// Words that read the same in every language.
const sameInEveryLanguage = ["Padelaso", "Elo", "MVP"];

/** Options for `i18next/no-literal-string`. Each list replaces the plugin's default. */
export const copyRuleOptions = {
  // JSX text, strings in JSX expressions (`{"Hola"}`, `{a ? "Sí" : "No"}`),
  // and the props below.
  mode: "jsx-only",
  "jsx-attributes": {
    include: [
      "aria-label",
      "placeholder",
      "title",
      "alt",
      "accessibilityLabel",
      "accessibilityHint",
    ],
  },
  // Template literals too: `{`Hola ${name}`}`.
  "should-validate-template": true,
  // Strings passed to a function are message keys (`t("retry")`,
  // `common("close")`), class names or options, never text on screen.
  callees: { exclude: [".*"] },
  // Object literals inside JSX hold options and styles.
  "object-properties": { exclude: [".*"] },
  words: {
    exclude: [
      // No letters: numbers, punctuation, symbols and emoji ("12", "·", "▾", "🏆").
      /^[^\p{L}]*$/u,
      // Only words from `sameInEveryLanguage`, in any case ("PADELASO", "🏆 MVP").
      new RegExp(
        `^[^\\p{L}]*(?:(?:${sameInEveryLanguage.join("|")})[^\\p{L}]*)+$`,
        "iu",
      ),
    ],
  },
  message:
    "Move this text to the shared messages (AGENTS.md, \"Copy and languages\")",
};

export default [
  {
    name: "padelaso/copy",
    files: ["**/*.{jsx,tsx}"],
    ignores: [
      "**/*.test.{jsx,tsx}",
      "**/*.spec.{jsx,tsx}",
      "**/*.stories.{jsx,tsx}",
      "**/test/**",
      "**/tests/**",
      "**/__tests__/**",
    ],
    plugins: { i18next },
    rules: {
      "i18next/no-literal-string": ["error", copyRuleOptions],
      // The plugin reads `<a>` as an SVG link and lets all its props through,
      // so a link's labels are checked here: a string with letters, directly
      // or in a ternary.
      "no-restricted-syntax": [
        "error",
        {
          selector: [
            "JSXOpeningElement[name.name='a']",
            "> JSXAttribute[name.name=/^(aria-label|title)$/]",
            ":matches(JSXAttribute > Literal, JSXExpressionContainer > Literal, JSXExpressionContainer > ConditionalExpression > Literal)[value=/[a-zà-ÿ]/i]",
          ].join(" "),
          message: copyRuleOptions.message,
        },
      ],
    },
  },
];
