// PIF12 link: the Year of the Horse SBT (the "omamori") is the ticket to play.
// Shared by the phone and the server.

// The SBT contract on Ethereum mainnet. Year 1 (Horse) is token id 1.
export const SBT = {
  chainId: 1,
  address: '0x7491C2916958c4fE97144BBbF502a7A12fa0f67B',
  tokenId: 1n,
};
export const SBT_ABI = [
  {
    type: 'function',
    name: 'balanceOf',
    stateMutability: 'view',
    inputs: [
      { name: 'account', type: 'address' },
      { name: 'id', type: 'uint256' },
    ],
    outputs: [{ name: '', type: 'uint256' }],
  },
];

// Same Privy app as claim.jasonjlai.net, so people get back the wallet that
// holds their omamori. The app id is public: it also ships in the claim page.
export const PRIVY_APP_ID = 'cmqkvnevh00v00bjt8wo149g4';

// Free public RPCs for read-only checks. The server can use its own (RPC_URL).
export const PUBLIC_RPCS = ['https://ethereum-rpc.publicnode.com', 'https://eth.drpc.org'];

// Every wallet signature starts with this line, so it cannot be mistaken for
// a signature meant for another app.
export const APP_LINE = 'PIF12 紅線馬 Crypto Horse';
export const LOGIN_TTL = 10 * 60 * 1000; // a sign-in signature is good for 10 minutes
export const PASS_TTL = 15 * 60 * 1000; // a pass from the claim page is good for 15 minutes

const iso = (ms) => new Date(ms).toISOString();

// Signed inside the game. It ties the wallet to this phone's game key.
export const loginMessage = ({ address, key, time }) =>
  [
    APP_LINE,
    '用這個錢包登入遊戲。這只是簽名，不是交易，不花任何 gas。',
    'Sign in to the game with this wallet. This is a signature, not a transaction. No gas.',
    '',
    `Wallet: ${address}`,
    `Game key: ${key}`,
    `Time: ${iso(time)}`,
  ].join('\n');

// Signed on the claim page (claim-site/frontend in the PIF12 repo keeps a copy).
// A one-time pass that opens the game without a second sign-in.
export const passMessage = ({ address, pass, time }) =>
  [
    APP_LINE,
    '從御守領取頁直接進入遊戲的一次性通行證，15 分鐘內有效。這只是簽名，不是交易。',
    'One-time pass from the claim page into the game. Valid for 15 minutes. This is a signature, not a transaction.',
    '',
    `Wallet: ${address}`,
    `Pass: ${pass}`,
    `Time: ${iso(time)}`,
  ].join('\n');

// Read the labelled lines back out of a signed message.
export function readMessage(text) {
  const s = String(text || '');
  const field = (label) => s.match(new RegExp(`^${label}: (.+)$`, 'm'))?.[1]?.trim() || null;
  const time = Date.parse(field('Time') || '');
  return {
    app: s.split('\n')[0] === APP_LINE,
    wallet: field('Wallet'),
    key: field('Game key'),
    pass: field('Pass'),
    time: Number.isFinite(time) ? time : null,
  };
}

export const shortAddr = (a) => (a ? `${a.slice(0, 6)}…${a.slice(-4)}` : '');
