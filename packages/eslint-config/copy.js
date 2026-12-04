// Flags user-facing text written directly in components (MAR-328). Text that
// people read belongs in the shared messages, so every language gets it: see
// "Copy and languages" in AGENTS.md.
//
// Shared by the web app and the marketing site (through `./next`) and by the
// native app (`apps/mobile/eslint.config.cjs`).

// Props whose text people read or hear.
const textProps = new Set([
  "aria-label",
  "placeholder",
  "title",
  "alt",
  "accessibilityLabel",
  "accessibilityHint",
  "label",
  "description",
]);

// Screen options whose text a navigator shows (expo-router / React Navigation):
// `<Stack.Screen options={{ title: "Ajustes" }} />` and
// `<Stack screenOptions={{ headerBackTitle: "Atrás" }} />`. Other components'
// `options` hold their own data, so only `*.Screen` elements count.
function isScreenOptions(attribute) {
  if (attribute.name.name === "screenOptions") return true;
  const element = attribute.parent.name;
  return (
    attribute.name.name === "options" &&
    element.type === "JSXMemberExpression" &&
    element.property.name === "Screen"
  );
}
const screenTextOptions = new Set([
  "title",
  "headerTitle",
  "headerBackTitle",
  "tabBarLabel",
  "drawerLabel",
]);

// Words that read the same in every language.
const sameInEveryLanguage = /\b(?:Padelaso|Elo|MVP)\b/giu;

/** Text with letters left once the words above are taken out. */
function isCopy(text) {
  return /\p{L}/u.test(text.replace(sameInEveryLanguage, ""));
}

// The strings an expression shows as is: `"Hola"`, `` `Hola ${name}` ``, and
// the sides of `a ? "Sí" : "No"`, `ok && "Hola"` and `"Hola " + name`.
// Strings passed to a function (`t("retry")`) are message keys or options.
function* shownStrings(node) {
  switch (node.type) {
    case "Literal":
      if (typeof node.value === "string") yield [node, node.value];
      break;
    case "TemplateLiteral":
      yield [node, node.quasis.map((quasi) => quasi.value.cooked ?? "").join(" ")];
      break;
    case "ConditionalExpression":
      yield* shownStrings(node.consequent);
      yield* shownStrings(node.alternate);
      break;
    case "LogicalExpression":
      yield* shownStrings(node.left);
      yield* shownStrings(node.right);
      break;
    case "BinaryExpression":
      if (node.operator === "+") {
        yield* shownStrings(node.left);
        yield* shownStrings(node.right);
      }
      break;
    case "TSAsExpression":
    case "TSSatisfiesExpression":
    case "TSNonNullExpression":
      yield* shownStrings(node.expression);
      break;
  }
}

const noLiteralCopy = {
  meta: {
    type: "problem",
    docs: { description: "Disallow user-facing text outside the message catalogs" },
    schema: [],
    messages: {
      copy: 'Move "{{text}}" to the shared messages (AGENTS.md, "Copy and languages")',
    },
  },
  create(context) {
    function check(node, text) {
      if (isCopy(text)) {
        context.report({ node, messageId: "copy", data: { text: text.trim() } });
      }
    }
    function checkExpression(expression) {
      for (const [node, text] of shownStrings(expression)) check(node, text);
    }
    // `{ title: "Ajustes" }`, or `({ route }) => ({ title: "Ajustes" })`.
    function checkScreenOptions(expression) {
      if (expression.type === "ArrowFunctionExpression") {
        checkScreenOptions(expression.body);
        return;
      }
      if (expression.type !== "ObjectExpression") return;
      for (const property of expression.properties) {
        if (
          property.type === "Property" &&
          !property.computed &&
          property.key.type === "Identifier" &&
          screenTextOptions.has(property.key.name)
        ) {
          checkExpression(property.value);
        }
      }
    }

    return {
      // `<p>Hola</p>`, at any depth: inside `.map()`, `memo()` or a prop's JSX.
      JSXText(node) {
        if (!isCopy(node.value)) return;
        // Point at the text itself, not the line break before it, so an
        // `eslint-disable-next-line` comment above the text applies.
        const start = node.range[0] + node.raw.length - node.raw.trimStart().length;
        context.report({
          loc: context.sourceCode.getLocFromIndex(start),
          messageId: "copy",
          data: { text: node.value.trim() },
        });
      },
      // `<p>{"Hola"}</p>`, `<p>{ok ? "Sí" : "No"}</p>`
      JSXExpressionContainer(node) {
        if (node.parent.type === "JSXElement" || node.parent.type === "JSXFragment") {
          checkExpression(node.expression);
        }
      },
      // `<input placeholder="Buscar" />`, `<button aria-label={ok ? "Abrir" : "Cerrar"} />`,
      // `<Stack.Screen options={{ title: "Ajustes" }} />`
      JSXAttribute(node) {
        if (node.name.type !== "JSXIdentifier" || !node.value) return;
        const value =
          node.value.type === "JSXExpressionContainer" ? node.value.expression : node.value;
        if (textProps.has(node.name.name)) checkExpression(value);
        else if (isScreenOptions(node)) checkScreenOptions(value);
      },
    };
  },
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
    plugins: { padelaso: { rules: { "no-literal-copy": noLiteralCopy } } },
    rules: {
      "padelaso/no-literal-copy": "error",
    },
  },
];
