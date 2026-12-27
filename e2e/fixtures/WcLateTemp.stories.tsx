// Elements that are not defined when the story is loaded: `se-late` is defined 700 ms later (a
// page waits for it), `se-never` is not defined at all (the page shows the tag as it is).
import './WcElementsTemp';

export default { title: 'Screens/WcLate', component: 'se-late' };

export const Default = { args: { id: 'late-one' } };
