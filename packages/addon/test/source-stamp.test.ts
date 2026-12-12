import assert from 'node:assert/strict';
import { test } from 'node:test';
import { stampSource } from '../src/node/source-stamp.ts';

test('DOM 要素にだけ行・列を付与する（日本語を含むコードでも位置がずれない）', () => {
  const code = `const a = '日本語のコメント';
export const C = () => (
  <div title="あ"><Button>テスト😀</Button><br /><span /></div>
);
`;
  const result = stampSource(code, '/p/src/C.tsx', 'src/C.tsx')!;
  const lines = result.code.split('\n');
  assert.equal(
    lines[2],
    '  <div data-se-loc="src/C.tsx:3:3" title="あ"><Button>テスト😀</Button>' +
      '<br data-se-loc="src/C.tsx:3:40" /><span data-se-loc="src/C.tsx:3:46" /></div>',
  );
});

test('付与する対象がなければ何もしない', () => {
  assert.equal(stampSource('export const a = 1;', '/p/a.tsx', 'a.tsx'), null);
});
