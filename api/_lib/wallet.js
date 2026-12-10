// Server-side wallet checks: who signed, and does that wallet hold the PIF12
// omamori (the Year of the Horse SBT)?
import { createHmac } from 'node:crypto';
import { createPublicClient, fallback, http, isAddress, verifyMessage } from 'viem';
import { mainnet } from 'viem/chains';
import { PUBLIC_RPCS, SBT, SBT_ABI } from '../../shared/pif12.js';

const rpcs = [process.env.RPC_URL, ...PUBLIC_RPCS].filter(Boolean);
const client = createPublicClient({ chain: mainnet, transport: fallback(rpcs.map((u) => http(u, { timeout: 8000 }))) });

// The two calls that need the chain. The API test swaps these out.
export const chain = {
  async holds(address) {
    const n = await client.readContract({
      address: SBT.address,
      abi: SBT_ABI,
      functionName: 'balanceOf',
      args: [address, SBT.tokenId],
    });
    return n > 0n;
  },
  // Smart-contract wallets (ERC-1271) can only be checked on chain.
  async verifyContractWallet(address, message, signature) {
    return client.verifyMessage({ address, message, signature });
  },
};

// True if `address` signed `message`.
export async function signedBy(address, message, signature) {
  if (!isAddress(address, { strict: false }) || typeof message !== 'string' || typeof signature !== 'string') return false;
  try {
    // Normal wallets (Privy, MetaMask, ...): pure maths, no network.
    if (await verifyMessage({ address, message, signature })) return true;
  } catch {
    /* not a plain signature: try the contract-wallet check */
  }
  try {
    return await chain.verifyContractWallet(address, message, signature);
  } catch {
    return false;
  }
}

// We never store wallet addresses. A keyed hash is enough to recognise a
// returning wallet, and it cannot be turned back into the address without the
// server's secret. WALLET_SALT is optional: the Redis token is a secret too.
const SALT =
  process.env.WALLET_SALT || process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN || 'local-dev-only';
export const walletKey = (address) =>
  createHmac('sha256', SALT).update(String(address).toLowerCase()).digest('base64url').slice(0, 22);
