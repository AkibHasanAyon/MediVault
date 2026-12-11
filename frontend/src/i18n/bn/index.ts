/** All Bangla dictionaries in one chunk, loaded only when Bangla is chosen (see ../index.ts). */
import common from './common.json';
import auth from './auth.json';
import patient from './patient.json';
import doctor from './doctor.json';
import assistant from './assistant.json';

const BN: Record<string, string> = { ...common, ...auth, ...patient, ...doctor, ...assistant };
export default BN;
