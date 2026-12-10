import {createRoot} from 'react-dom/client';
import {CitizenDelivery, CitizenOutbox} from '../../../components/citizen-outbox';
import {Intake} from '../../../components/intake';
import {CitizenDashboard} from '../../../components/citizen-workspace';
import {account} from './offline-runtime';

const root = createRoot(document.getElementById('root')!);
function render() {
  const owner = account();
  root.render(owner ? <CitizenOutbox key={owner} owner={owner}><CitizenDelivery/>
    {location.pathname === '/citizen' ? <CitizenDashboard receipts={[]}/> : <Intake citizen/>}
  </CitizenOutbox> :
    <h1>Sign in</h1>);
}
window.addEventListener('fixture-refresh',render);
render();
