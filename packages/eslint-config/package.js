// For the shared packages, which `tsc` checks: ESLint adds only our own rules.
import { defineConfig, globalIgnores } from "eslint/config";
import tseslint from "typescript-eslint";
import zod from "./zod.js";

export default defineConfig([
  { files: ["**/*.ts"], languageOptions: { parser: tseslint.parser } },
  ...zod,
  globalIgnores(["dist/**"]),
]);
