import type { TreeNode, TreePayload } from '../shared/protocol.ts';
import type { Mount } from './apply.ts';
import { labelFor, selectorFor } from './describe.ts';
import { isOwnUi } from './overlay.ts';

/** Maximum number of rows sent to the panel. Keeps things light even with a huge DOM */
export const MAX_TREE_NODES = 300;

const SKIP = /^(script|style|link|meta|template|noscript)$/;

/** Turns the story's DOM into a list of rows with depth. Hidden elements are included (so they can be selected and restored) */
export function buildTree(mount: Mount): TreePayload {
  const nodes: TreeNode[] = [];
  let truncated = false;
  const walk = (parent: Element, depth: number) => {
    for (const child of parent.children) {
      if (SKIP.test(child.localName) || isOwnUi(child)) continue;
      if (nodes.length >= MAX_TREE_NODES) {
        truncated = true;
        return;
      }
      nodes.push({
        selector: selectorFor(child, mount.root),
        tag: child.localName,
        label: labelFor(child),
        depth,
        hidden: getComputedStyle(child).display === 'none',
      });
      walk(child, depth + 1);
      if (truncated) return;
    }
  };
  walk(mount.root, 0);
  return { storyId: mount.storyId, nodes, truncated };
}
