// Privy's wallet code expects Node's global Buffer. Browsers do not have it,
// and Safari on iPhone fails at sign-in with "Can't find variable: Buffer".
// privy.js imports this file first, before Privy loads.
import { Buffer } from 'buffer';

globalThis.Buffer ??= Buffer;
