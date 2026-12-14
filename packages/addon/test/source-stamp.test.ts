import assert from 'node:assert/strict';
import { test } from 'node:test';
import { stampSource } from '../src/node/source-stamp.ts';

test('stamps line and column only on DOM elements (offsets stay correct with accented Latin and a surrogate-pair emoji)', () => {
  const code = `const a = 'comentário: café, señor';
export const C = () => (
  <div title="é"><Button>Olé😀</Button><br /><span /></div>
);
`;
  const result = stampSource(code, '/p/src/C.tsx', 'src/C.tsx')!;
  const lines = result.code.split('\n');
  assert.equal(
    lines[2],
    '  <div data-se-loc="src/C.tsx:3:3" title="é"><Button>Olé😀</Button>' +
      '<br data-se-loc="src/C.tsx:3:40" /><span data-se-loc="src/C.tsx:3:46" /></div>',
  );
});

test('does nothing when there is nothing to stamp', () => {
  assert.equal(stampSource('export const a = 1;', '/p/a.tsx', 'a.tsx'), null);
});
