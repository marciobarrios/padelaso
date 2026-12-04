// Lints sample components with each app's real ESLint config, so the copy rule
// (copy.js) is proven both to work and to be switched on where it should be.
import assert from "node:assert/strict";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { ESLint } from "eslint";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const rule = "padelaso/no-literal-copy";

async function copyErrors(app, file, code) {
  const cwd = path.join(root, "apps", app);
  const eslint = new ESLint({ cwd });
  const [result] = await eslint.lintText(code, { filePath: path.join(cwd, file) });
  const fatal = result.messages.find((message) => message.fatal);
  assert.equal(fatal, undefined, fatal?.message);
  return result.messages.filter((message) => message.ruleId === rule).length;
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
    "<a aria-label={`Ir a ${name}`} href=\"/\" />",
    "<a title={ok && \"Ayuda\"} href=\"/\" />",
    "<svg role=\"img\" aria-label=\"Trofeo\" />",
    "<Button label=\"Guardar\" />",
    "<Field description={`Hola ${name}`} />",
    "<p>{ok && \"Hola\"}</p>",
    "<p>{\"Hola \" + name}</p>",
    "<a title={\"Ver \" + name} href=\"/\" />",
    "<p>{\"Hola\" as string}</p>",
    "<>Hola</>",
    // Nested in calls and in other props.
    "<ul>{[1, 2].map((i) => <li key={i}>Hola</li>)}</ul>",
    "<Suspense fallback={<p>Cargando</p>} />",
    "<Dialog render={<button>Abrir</button>} />",
    "<Card footer={<button aria-label=\"Cerrar\" />} />",
    "<Table columns={[{ header: <span>Nombre</span> }]} />",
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
    "<a aria-label=\"Padelaso\" href=\"/\" />",
    "<p>&nbsp;&middot;&nbsp;</p>",
    "<p>PADELASO</p>",
    "<h2>🏆 MVP</h2>",
    "<p>Elo · 1500</p>",
    "<span>·</span>",
    "<span>{ok ? \"▴\" : \"▾\"}</span>",
    "<p>{name} — 6-4</p>",
    "<p>{ok + 1}</p>",
    "<div className=\"flex gap-2\" id=\"probe\" data-slot=\"card\" />",
    "<a href=\"https://padelaso.com\" target=\"_blank\" rel=\"noopener\" />",
    "<input type=\"email\" autoComplete=\"email\" />",
    "<a href=\"/\" aria-label={t(\"home\")} title={t(ok ? \"open\" : \"close\")} />",
    "<Button label={t(\"save\")} description={t(\"saveHint\")} />",
    // A message key held in data, read through `t()` later.
    "<Nav items={[{ href: \"/\", label: \"home\" }]} />",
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
    it("flags text in memo(), useMemo() and ALL_CAPS components", async () => {
      const code = `import { memo, useMemo } from "react";
export const A = memo(function A() { return <p>Hola</p>; });
export const FAQ = () => <p>Hola</p>;
export function B() { return useMemo(() => <p>Hola</p>, []); }
`;
      assert.equal(await copyErrors(app, "src/components/probe.tsx", code), 3);
    });
    it("honours a disable comment above text on its own line", async () => {
      const jsx = `<p>
      {/* eslint-disable-next-line padelaso/no-literal-copy -- sample */}
      Hola
    </p>`;
      assert.equal(await copyErrors(app, "src/components/probe.tsx", component(jsx)), 0);
    });
    it("skips tests", async () => {
      assert.equal(
        await copyErrors(app, "src/components/probe.test.tsx", component("<p>Hola</p>")),
        0,
      );
    });
  });
}

const native = `import { Stack, Tabs } from "expo-router";
import { FlatList, Pressable, Text, TextInput } from "react-native";
`;

describe("apps/mobile", () => {
  for (const jsx of [
    "<Text>Hola</Text>",
    "<Pressable accessibilityLabel=\"Cerrar\" />",
    "<Pressable accessibilityHint=\"Abre el partido\" />",
    "<TextInput placeholder=\"Nombre\" />",
    "<FlatList data={[]} renderItem={() => <Text>Hola</Text>} />",
    "<Field label=\"Nombre\" />",
    "<Stack.Screen options={{ title: \"Ajustes\" }} />",
    "<Stack.Screen options={() => ({ headerTitle: `Partido ${name}` })} />",
    "<Stack screenOptions={{ headerBackTitle: \"Atrás\" }} />",
    "<Tabs.Screen options={{ tabBarLabel: ok ? \"Inicio\" : name }} />",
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
    "<Stack.Screen options={{ title: t(\"titles.settings\") }} />",
    "<Stack.Screen options={{ title: `${name} ${name}` }} />",
    "<Stack screenOptions={{ headerShown: false, animation: \"fade\" }} />",
    "<Picker options={[{ title: \"es\" }]} />",
  ]) {
    it(`allows ${jsx}`, async () => {
      assert.equal(
        await copyErrors("mobile", "src/components/probe.tsx", native + component(jsx)),
        0,
      );
    });
  }
});
