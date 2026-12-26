// A component with props of every kind the props inspector has a field for, and a design page that
// uses it. Used by e2e/flows/15-props-inspector.js, which copies this file into
// examples/react-vite/src/screens/ and deletes it again.
export default {
  title: 'Screens/PropsTemp',
  component: Meter,
  argTypes: {
    value: { control: { type: 'number', min: 0, max: 100 } },
    mode: { control: 'select', options: ['a', 'b', 'c'] },
    tone: { control: 'select', options: ['one', 'two'], mapping: { one: 1, two: 2 } },
    label: { control: 'text', description: 'Shown before the value' },
    items: { control: 'object' },
    onChange: { action: 'changed' },
    // Hidden from the controls, though its type would give it a text field
    secret: { control: false, type: { name: 'string' } },
    style: { control: 'text' },
  },
};

function Meter(props: {
  value?: number;
  mode?: string;
  tone?: number;
  label?: string;
  items?: string[];
  secret?: string;
}) {
  const { value = 0, mode = 'a', tone = 0, label = '', items = [], secret = '' } = props;
  return (
    <div
      role="meter"
      aria-valuenow={value}
      data-mode={mode}
      data-tone={String(tone)}
      data-secret={secret}
    >
      {label}:{value}|{items.join(',')}
    </div>
  );
}

export const Default = {
  args: { value: 5, mode: 'a', label: 'Level', items: ['x', 'y'] },
};

export const Page = {
  parameters: {
    storyEditor: {
      design: {
        version: 1,
        nodes: [
          {
            id: 'n1',
            kind: 'component',
            story: 'screens-propstemp--default',
            name: 'Meter',
            props: { value: 5, mode: 'a', label: 'Level', items: ['x', 'y'] },
          },
        ],
      },
    },
  },
};

// A page whose label follows an arg (flow 16 runs it with args switched off)
export const PageBound = {
  args: { label: 'Bound' },
  parameters: {
    storyEditor: {
      design: {
        version: 1,
        nodes: [
          {
            id: 'n1',
            kind: 'component',
            story: 'screens-propstemp--default',
            name: 'Meter',
            props: { value: 5, mode: 'a', label: 'Level', items: ['x', 'y'] },
            bind: { label: 'label' },
          },
        ],
      },
    },
  },
};
