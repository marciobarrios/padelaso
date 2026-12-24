// `import { z } from "zod"` keeps the whole namespace object, with every zod
// locale, in the browser bundle. `import * as z` lets the bundler drop them.
// `no-restricted-imports` can't say this: banning the name `z` also bans `* as z`.
const message =
  'Use `import * as z from "zod"`, which leaves zod\'s locales out of the browser bundle';

export default [
  {
    name: "padelaso/zod",
    files: ["**/*.{ts,tsx}"],
    ignores: [
      "**/*.test.{ts,tsx}",
      // Only ever run on the server.
      "src/app/**/route.ts",
      "src/cards/**",
      "src/lib/mcp/**",
    ],
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector:
            "ImportDeclaration[source.value='zod'] > :matches(ImportSpecifier[imported.name=/^(z|default)$/], ImportDefaultSpecifier)",
          message,
        },
      ],
    },
  },
];
