// An element that is defined later than a page waits for it (2 s): the page shows it with its
// attributes and makes it again once it is defined.
import './WcElementsTemp';

export default { title: 'Screens/WcSlow', component: 'se-slow' };

export const Default = { args: { id: 'slow-one' } };
