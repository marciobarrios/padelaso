// Lints sample components with each app's real ESLint config, so the copy rule
// (copy.js) is proven both to work and to be switched on where it should be.
import assert from "node:assert/strict";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { ESLint } from "eslint";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const rules = new Set(["i18next/no-literal-string", "no-restricted-syntax"]);

async function copyErrors(app, file, code) {
  const cwd = path.join(root, "apps", app);
  const eslint = new ESLint({ cwd });
  const [result] = await eslint.lintText(code, { filePath: path.join(cwd, file) });
  const fatal = result.messages.find((message) => message.fatal);
  assert.equal(fatal, undefined, fatal?.message);
  return result.messages.filter((message) => rules.has(message.ruleId)).length;
}

const component = (jsx) => `export function Probe({ ok, name, t }) {
  return ${jsx};
}
`;

const web = {
  fails: [
    "<p>Hola</p>",
    "<p>{\"Hola\"}</p>",
    "<p>{`Hola ${name}`}</p>",
    "<input placeholder=\"Buscar\" />",
    "<img alt=\"Foto\" src=\"/a.png\" />",
    "<button aria-label=\"Cerrar\" />",
    "<a title=\"Ayuda\" href=\"/\" />",
    "<a aria-label=\"Ayuda\" href=\"/\" />",
    "<a title={\"Ayuda\"} href=\"/\" />",
  ],
  // Each branch is reported.
  failsTwice: [
    "<p>{ok ? \"Sí\" : \"No\"}</p>",
    "<Button aria-label={ok ? \"Abrir\" : \"Cerrar\"} />",
    "<a title={ok ? \"Abrir\" : \"Cerrar\"} href=\"/\" />",
  ],
  passes: [
    "<p>{t(\"hello\")}</p>",
    "<p>{t.rich(\"intro\", { name })}</p>",
    "<p>Padelaso</p>",
    "<p>PADELASO</p>",
    "<h2>🏆 MVP</h2>",
    "<p>Elo · 1500</p>",
    "<span>·</span>",
    "<span>{ok ? \"▴\" : \"▾\"}</span>",
    "<p>{name} — 6-4</p>",
    "<div className=\"flex gap-2\" id=\"probe\" data-slot=\"card\" />",
    "<a href=\"https://padelaso.com\" target=\"_blank\" rel=\"noopener\" />",
    "<input type=\"email\" autoComplete=\"email\" />",
    "<a href=\"/\" aria-label={t(\"home\")} title={t(ok ? \"open\" : \"close\")} />",
    "<p>{new Intl.DateTimeFormat(\"es-ES\", { month: \"short\" }).format()}</p>",
  ],
};

for (const app of ["app", "marketing"]) {
  describe(`apps/${app}`, () => {
    for (const jsx of web.fails) {
      it(`flags ${jsx}`, async () => {
        assert.equal(await copyErrors(app, "src/components/probe.tsx", component(jsx)), 1);
      });
    }
    for (const jsx of web.failsTwice) {
      it(`flags both branches of ${jsx}`, async () => {
        assert.equal(await copyErrors(app, "src/components/probe.tsx", component(jsx)), 2);
      });
    }
    for (const jsx of web.passes) {
      it(`allows ${jsx}`, async () => {
        assert.equal(await copyErrors(app, "src/components/probe.tsx", component(jsx)), 0);
      });
    }
    it("skips tests", async () => {
      assert.equal(
        await copyErrors(app, "src/components/probe.test.tsx", component("<p>Hola</p>")),
        0,
      );
    });
  });
}

const native = `import { Pressable, Text, TextInput } from "react-native";
`;

describe("apps/mobile", () => {
  for (const jsx of [
    "<Text>Hola</Text>",
    "<Pressable accessibilityLabel=\"Cerrar\" />",
    "<Pressable accessibilityHint=\"Abre el partido\" />",
    "<TextInput placeholder=\"Nombre\" />",
  ]) {
    it(`flags ${jsx}`, async () => {
      assert.equal(
        await copyErrors("mobile", "src/components/probe.tsx", native + component(jsx)),
        1,
      );
    });
  }
  for (const jsx of [
    "<Text>{t(\"hello\")}</Text>",
    "<Text>›</Text>",
    "<Text>Padelaso</Text>",
    "<Pressable accessibilityRole=\"button\" testID=\"probe\" />",
  ]) {
    it(`allows ${jsx}`, async () => {
      assert.equal(
        await copyErrors("mobile", "src/components/probe.tsx", native + component(jsx)),
        0,
      );
    });
  }
});
