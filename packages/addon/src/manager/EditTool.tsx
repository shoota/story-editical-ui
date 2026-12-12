import React from 'react';
import { Button } from 'storybook/internal/components';
import { setEditMode, useStore } from './store.ts';

/** ツールバーの編集モード切り替え。パネルを開いていなくても canvas 上で編集できる */
export function EditModeTool() {
  const editMode = useStore((s) => s.editMode);
  return (
    <Button
      size="small"
      variant={editMode ? 'solid' : 'ghost'}
      ariaLabel="編集モード（ツールバー）"
      aria-pressed={editMode}
      onClick={() => setEditMode(!editMode)}
    >
      ✎ 編集
    </Button>
  );
}
