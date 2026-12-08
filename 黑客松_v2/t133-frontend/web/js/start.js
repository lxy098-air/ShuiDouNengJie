import { startOnline } from './online.js';

startOnline({ solo: new URLSearchParams(location.search).get('demo') === '1' });
