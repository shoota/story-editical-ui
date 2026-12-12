import type { TreeNode, TreePayload } from '../shared/protocol.ts';
import type { Mount } from './apply.ts';
import { labelFor, selectorFor } from './describe.ts';
import { isOwnUi } from './overlay.ts';

/** パネルに送る行数の上限。巨大な DOM でも重くしない */
export const MAX_TREE_NODES = 300;

const SKIP = /^(script|style|link|meta|template|noscript)$/;

/** story の DOM を、深さ付きの行の一覧にする。非表示の要素も含める（選択して元に戻せるように） */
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
