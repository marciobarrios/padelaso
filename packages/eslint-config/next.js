import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";
import copy from "./copy.js";
import zod from "./zod.js";

export default defineConfig([
  ...nextVitals,
  ...nextTs,
  ...copy,
  ...zod,
  globalIgnores([
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
  ]),
]);
