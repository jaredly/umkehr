import {createAction} from 'remix/fetch-router';
import {TodoPage} from '../ui/App.tsx';
import {render} from '../utils/render.tsx';
import {routes} from '../routes.ts';

export const home = createAction(routes.home, {
    handler({request}) {
        return render(<TodoPage />, request);
    },
});
