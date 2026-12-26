import { ast, defineRule, nodeKinds, type AnyJsAstNode } from "@biomejs/runtime/plugin";
import { cookEscapes, identifier, memberName, roots, unquote, unwrap } from "../helpers/syntax.js";
import { ruleSupport } from "../helpers/rule-support.js";

const rule = ruleSupport("noSelfContainerQuery");

// Tailwind class and variant parsing follows Baseline 0.5.0. See LICENSE.
const classAttribute = /^(?:class|className|\w+ClassName)$/u;
const containerUtility = /^!?@container(?:-size)?(?:\/(?<name>[\w-]+))?!?$/u;
const queryName = /\/(?<name>[\w-]+)$/u;
const childSelector = /^\[[^\]]*&[>_+~]/u;
const joiners = new Set([
  "cn",
  "clsx",
  "classnames",
  "classNames",
  "cx",
  "twMerge",
  "twJoin",
]);

function childVariant(variant: string) {
  return variant === "*" || variant === "**" || childSelector.test(variant);
}

function segments(token: string) {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;

  for (let index = 0; index < token.length; index += 1) {
    const character = token.charAt(index);

    if (character === "[" || character === "(") {
      depth += 1;
    } else if (character === "]" || character === ")") {
      depth -= 1;
    } else if (character === ":" && depth === 0) {
      parts.push(token.slice(start, index));

      start = index + 1;
    }
  }

  parts.push(token.slice(start));

  return parts;
}

function utilities(classes: string) {
  const containers = new Set<string>();
  const queries: { variant: string; name: string }[] = [];

  for (const token of classes.split(/\s+/u).filter(Boolean)) {
    const parts = segments(token);
    const utility = parts.pop() ?? "";
    const container = containerUtility.exec(utility);

    if (container) {
      containers.add(container.groups?.["name"] ?? "");
    }

    if (parts.some((variant) => childVariant(variant))) {
      continue;
    }

    for (const variant of parts) {
      if (variant.startsWith("@")) {
        queries.push({
          variant,
          name: queryName.exec(variant)?.groups?.["name"] ?? "",
        });
      }
    }
  }

  return { containers, queries };
}

const elements = nodeKinds("JSX_ELEMENT", "JSX_SELF_CLOSING_ELEMENT");
const classValues = nodeKinds(
  "JSX_ELEMENT", "JSX_SELF_CLOSING_ELEMENT", "JSX_FRAGMENT", "JS_CALL_EXPRESSION",
  "JS_CONDITIONAL_EXPRESSION", "JS_STRING_LITERAL_EXPRESSION", "JS_TEMPLATE_CHUNK_ELEMENT",
);

type Branches = ReadonlyMap<object, boolean>;
type ClassValue = ReturnType<typeof utilities> & { branches: Branches };

function exclusive(left: Branches, right: Branches) {
  for (const [conditional, branch] of left) {
    if (right.has(conditional) && right.get(conditional) !== branch) return true;
  }
  return false;
}

function classes(value: AnyJsAstNode | undefined) {
  const values: ClassValue[] = [];
  function collect(node: AnyJsAstNode | undefined, branches: Branches, direct = false) {
    if (!node) return;
    switch (node.kind) {
      case "JS_STRING_LITERAL_EXPRESSION":
      case "JSX_STRING":
        values.push({ ...utilities(unquote(node.valueToken) ?? ""), branches });
        return;
      case "JS_TEMPLATE_CHUNK_ELEMENT":
        values.push({ ...utilities(cookEscapes(node.templateChunkToken ?? "")), branches });
        return;
      case "JS_CONDITIONAL_EXPRESSION":
        collect(node.test, branches);
        collect(node.consequent, new Map(branches).set(node, true));
        collect(node.alternate, new Map(branches).set(node, false));
        return;
      case "JS_CALL_EXPRESSION": {
        const callee = unwrap(node.callee);
        collect(callee, branches);
        const name = identifier(callee) ??
          (callee?.kind === "JS_STATIC_MEMBER_EXPRESSION" ? memberName(callee) : undefined);
        if (direct || joiners.has(name ?? "")) {
          for (const arg of node.arguments?.args ?? []) collect(arg, branches);
        }
        return;
      }
      case "JSX_ELEMENT":
      case "JSX_SELF_CLOSING_ELEMENT":
      case "JSX_FRAGMENT":
        return;
      default:
        node.walk(classValues, (child) => {
          collect(child, branches);
          return false;
        });
    }
  }

  if (value?.kind === "JSX_EXPRESSION_ATTRIBUTE_VALUE") collect(unwrap(value.expression), new Map(), true);
  else collect(value, new Map());
  return values;
}

export const noSelfContainerQuery = defineRule({
  query: ast(...roots),
  run(root, context) {
    const ancestors: ReadonlySet<string>[] = [];
    root.walk(elements, (element) => {
      const opening = element.kind === "JSX_ELEMENT" ? element.openingElement : element;
      const containerNames = new Set<string>();
      for (const attribute of opening?.attributes ?? []) {
        if (attribute.kind !== "JSX_ATTRIBUTE" || !classAttribute.test(attribute.name?.text.trim() ?? "")) continue;
        const values = classes(attribute.initializer?.value);
        const variants = new Set<string>();
        for (const query of values) {
          for (const name of query.containers) containerNames.add(name);
          for (const { name, variant } of query.queries) {
            const matches = (containers: ReadonlySet<string>) => name === "" ? containers.size > 0 : containers.has(name);
            if (!ancestors.some(matches) &&
                values.some((value) => matches(value.containers) && !exclusive(query.branches, value.branches))) {
              variants.add(variant);
            }
          }
        }
        for (const variant of variants) {
          rule.report(attribute,
            `${variant}: never matches this element's own @container; it queries an ancestor container. Move @container to a wrapper element.`);
        }
      }
      ancestors.push(containerNames);
    }, () => ancestors.pop());
  },
});
