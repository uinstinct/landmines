import { ast, defineRule, nodeKinds, type AnyJsAstNode } from "@biomejs/runtime/plugin";
import { keyName, roots, unwrap } from "../helpers/syntax.js";
import { ruleSupport } from "../helpers/rule-support.js";

const rule = ruleSupport("noProjectMaxWorkers");
const properties = nodeKinds("JS_PROPERTY_OBJECT_MEMBER");
const configFile = /(?:^|\/)vitest[^/]*\.config\.[cm]?[jt]s$/u;
const rootFile = /(?:^|\/)vitest\.config\.[cm]?[jt]s$/u;

function object(node: AnyJsAstNode | undefined) {
  node = unwrap(node);
  return node?.kind === "JS_OBJECT_EXPRESSION" ? node : undefined;
}

function configObject(node: AnyJsAstNode | undefined) {
  node = unwrap(node);
  return object(node?.kind === "JS_CALL_EXPRESSION" ? node.arguments?.args[0] : node);
}

function propertyName(node: AnyJsAstNode) {
  if (node.kind === "JS_SHORTHAND_PROPERTY_OBJECT_MEMBER") return node.name?.valueToken;
  if ("name" in node && node.kind.endsWith("_OBJECT_MEMBER")) return keyName(node.name);
}

function member(node: ReturnType<typeof object>, key: string) {
  return node?.members.find((property) => propertyName(property) === key);
}

function value(property: AnyJsAstNode | undefined) {
  return property?.kind === "JS_PROPERTY_OBJECT_MEMBER" ? unwrap(property.value) : undefined;
}

function groupOrder(test: ReturnType<typeof object>) {
  if (!test || test.members.some(({ kind }) => kind === "JS_SPREAD")) return;
  const sequenceProperty = member(test, "sequence");
  if (!sequenceProperty) return 0;

  const sequence = object(value(sequenceProperty));
  if (!sequence || sequence.members.some(({ kind }) => kind === "JS_SPREAD")) return;
  const order = member(sequence, "groupOrder");
  if (!order) return 0;
  const orderValue = value(order);
  if (orderValue?.kind === "JS_NUMBER_LITERAL_EXPRESSION" && orderValue.valueToken) {
    return Number(orderValue.valueToken.replaceAll("_", ""));
  }
}

function projectList(config: AnyJsAstNode) {
  let element = config.parent?.kind === "JS_CALL_ARGUMENT_LIST" ? config.parent.parent?.parent : config;
  while (element?.parent?.kind === "JS_PARENTHESIZED_EXPRESSION") element = element.parent;
  const array = element?.parent?.parent;
  const property = array?.parent;
  return array?.kind === "JS_ARRAY_EXPRESSION" && property?.kind === "JS_PROPERTY_OBJECT_MEMBER" &&
    keyName(property.name) === "projects" ? array.elements : undefined;
}

export const noProjectMaxWorkers = defineRule({
  query: ast(...roots),
  run(root, context) {
    const { filePath } = context;
    const filename = filePath.replaceAll("\\", "/");
    if (!configFile.test(filename)) return;
    for (const property of root.descendants(properties)) {
      if (keyName(property.name) !== "test") continue;
      const test = object(property.value);
      const config = property.parent?.parent;
      if (!test || !member(test, "name") || config?.kind !== "JS_OBJECT_EXPRESSION") continue;

      const order = groupOrder(test);
      if (order === undefined) continue;
      const projects = projectList(config);
      const shared = projects
        ? projects.filter((project) => groupOrder(object(value(member(configObject(project), "test")))) === order).length > 1
        : !rootFile.test(filename) && !member(test, "projects") && order === 0;
      if (!shared) continue;
      for (const workerLimit of test.members.filter((member) => propertyName(member) === "maxWorkers")) {
        rule.report(workerLimit,
          "Vitest applies a project's maxWorkers only to a project with its own sequence.groupOrder; in a shared group it does not cap file scheduling. Give the project a distinct sequence.groupOrder, use fileParallelism: false for files that must be serial, or delete this.");
      }
    }
  },
});
