import { isTestSupportPath } from "../../test-support.js";
import { projectSegments } from "./project-path.js";

export function isTestSupportFile(filename: string) {
  return isTestSupportPath(projectSegments(filename));
}
