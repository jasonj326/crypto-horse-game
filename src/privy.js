// Wallet sign-in with Privy. This file (with React and Privy) is loaded only
// when someone taps "sign in", so the game itself stays small and fast.
// It uses the same Privy app as claim.jasonjlai.net: people who claimed their
// omamori with email, Google or LINE get the same wallet back here.
import './buffer-shim.js'; // must stay first: Privy needs a global Buffer
import { createElement as h, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { PrivyProvider, useLogin, usePrivy, useSignMessage, useWallets } from '@privy-io/react-auth';
import { createPublicClient, fallback, http } from 'viem';
import { mainnet } from 'viem/chains';
import { PRIVY_APP_ID, PUBLIC_RPCS, SBT, SBT_ABI, loginMessage } from '../shared/pif12.js';
import { LANG } from './i18n.js';

const rpc = createPublicClient({ chain: mainnet, transport: fallback(PUBLIC_RPCS.map((u) => http(u, { timeout: 8000 }))) });
const holds = (address) =>
  rpc
    .readContract({ address: SBT.address, abi: SBT_ABI, functionName: 'balanceOf', args: [address, SBT.tokenId] })
    .then((n) => n > 0n, () => false);

const cancelled = (why) => Object.assign(new Error(why), { cancelled: true });
let job = null; // what the page asked for: { kind: 'sign' | 'logout', key, resolve, reject, timers }
let wake = () => {};

function finish(result, error) {
  const j = job;
  if (!j) return;
  job = null;
  j.timers.forEach(clearTimeout);
  if (error) j.reject(error);
  else j.resolve(result);
}

// Several wallets (the embedded one plus a connected one)? Use the one that
// holds the omamori. Otherwise the embedded wallet, then the first one.
async function proveWallet(wallets, signMessage, key) {
  let wallet = null;
  if (wallets.length > 1) {
    for (const w of wallets) {
      if (await holds(w.address)) {
        wallet = w;
        break;
      }
    }
  }
  wallet ||= wallets.find((w) => w.walletClientType === 'privy') || wallets[0];
  const message = loginMessage({ address: wallet.address, key, time: Date.now() });
  const signature =
    wallet.walletClientType === 'privy'
      ? (await signMessage({ message }, { address: wallet.address, uiOptions: { showWalletUIs: false } })).signature
      : await wallet.sign(message);
  return { address: wallet.address, message, signature };
}

// Lives inside PrivyProvider and does whatever `job` asks for.
function Bridge() {
  const [, setTick] = useState(0);
  useEffect(() => {
    wake = () => setTick((n) => n + 1);
    return () => {
      wake = () => {};
    };
  }, []);
  const { ready, authenticated, logout } = usePrivy();
  const { wallets, ready: walletsReady } = useWallets();
  const { signMessage } = useSignMessage();
  // Only "the person closed the window" is a quiet cancel. Any other code
  // (for example an account clash) goes back to the page so it can be shown.
  const { login } = useLogin({
    onError: (code) => finish(null, code === 'exited_auth_flow' ? cancelled(String(code)) : new Error(String(code))),
  });

  useEffect(() => {
    const j = job;
    if (!j || !ready || j.busy) return;
    if (j.kind === 'logout') {
      j.busy = true;
      Promise.resolve(authenticated ? logout() : null).then(() => finish(true), (e) => finish(null, e));
      return;
    }
    if (!authenticated) {
      if (!j.asked) {
        j.asked = true;
        login();
      }
      return;
    }
    if (!walletsReady || !wallets.length) {
      // Signed in, but the wallet is not there yet (an embedded wallet takes a moment).
      if (!j.walletTimer) {
        j.walletTimer = setTimeout(() => job === j && !j.busy && finish(null, new Error('no wallet')), 20000);
        j.timers.push(j.walletTimer);
      }
      return;
    }
    j.busy = true;
    proveWallet(wallets, signMessage, j.key).then((r) => finish(r), (e) => finish(null, e));
  });
  return null;
}

let mounted = false;
function mount() {
  if (mounted) return;
  mounted = true;
  const el = document.createElement('div');
  el.id = 'privy-root';
  document.body.appendChild(el);
  const zh = LANG === 'zh';
  createRoot(el).render(
    h(
      PrivyProvider,
      {
        appId: import.meta.env.VITE_PRIVY_APP_ID || PRIVY_APP_ID,
        config: {
          // Same sign-in methods as the claim page.
          loginMethods: ['email', 'line', 'google', 'wallet'],
          appearance: {
            theme: 'light',
            accentColor: '#c8312a',
            landingHeader: zh ? '登入紅線馬' : 'Sign in to Crypto Horse',
            loginMessage: zh ? '用你領御守時的同一種方式登入' : 'Sign in the same way you did to claim your omamori',
          },
          embeddedWallets: { createOnLogin: 'users-without-wallets', showWalletUIs: false },
        },
      },
      h(Bridge),
    ),
  );
}

function run(kind, key) {
  if (job) finish(null, cancelled('replaced'));
  return new Promise((resolve, reject) => {
    const j = (job = { kind, key, resolve, reject, timers: [] });
    // Privy should be ready within seconds. If it is not (no network, or this
    // site is not on the Privy app's allowed list), say so instead of waiting.
    j.timers.push(setTimeout(() => job === j && !j.asked && !j.busy && finish(null, new Error('sign-in did not load')), 25000));
    mount();
    wake();
  });
}

// Sign in if needed, then sign one message that ties the wallet to this phone's game key.
export const walletProof = (key) => run('sign', key);
// Sign out of Privy too, so the next sign-in can pick another account.
export const walletLogout = () => run('logout');
