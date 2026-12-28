// A story file for the webComponents flows: the component of the meta is the tag of a custom
// element, as a design system built on Web Components writes it. Its stories use the default
// render, which shows the tag with the args as props.
import './WcElementsTemp';

export default { title: 'Screens/WcCard', component: 'se-card' };

export const Default = { args: { heading: 'Card heading' } };
export const WithItems = { args: { heading: 'With items', items: [1, 2, 3] } };

// Stories the hostile flow gives other components, through the store, before the editor first
// loads them: nothing here is read for itself
export const Odd1 = {};
export const Odd2 = {};
export const Odd3 = {};
export const Odd4 = {};
export const Odd5 = {};
export const Odd6 = {};
