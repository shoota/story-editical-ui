// A story file whose meta has no `component`: the story is only a `render`. It can be embedded, and
// it cannot be used as a component. Used by e2e/flows/31-embed-*.js, which copy this file next to
// EmbedTemp.stories.tsx for the run and delete it again.
export default { title: 'Screens/EmbedNoComponent' };

export const Render = {
  args: { text: 'No component here' },
  render: (args: { text: string }) => <p className="emb-nocomp">{args.text}</p>,
};
