# 紅線馬 Crypto Horse

An icebreaker game for the **PIF12 Year of the Horse gathering** (2026-12-12).
Scan someone's QR, they tap 綁上 (accept), and you are tied with a red thread.
Every friend wraps one band of their colour around your paper horse. After 12 threads it gallops.

To play, you sign in with the wallet that holds the **PIF12 Year of the Horse SBT** (the omamori 御守),
or you enter with the host's guest QR.

The game was made by [Giorno-Giovanna-Dio](https://github.com/Giorno-Giovanna-Dio/crypto-horse-game).
This fork adds the PIF12 SBT sign-in.
The idea comes from FrogCrypto's "frog request" ([design notes](https://github.com/proofcarryingdata/frogcrypto/blob/main/apps/api/DESIGN.md#3-social-interaction-frog-requests-and-exchanges)).
The look follows Jason's PIF12 invitation: paper, ink, red thread and gold.

## How it plays

| Step | What happens |
| --- | --- |
| 1. Sign in | Tap **登入，牽一匹馬** and sign in the same way you claimed your omamori (email, LINE, Google or a wallet). The wallet signs one message. This is not a transaction and costs no gas. |
| 2. Get a horse | Enter your name, an "ask me about…" line and a thread colour. The phone makes its own private key. |
| 3. Meet someone | Show **我的 QR**. They scan it with their phone camera or the in-game scanner. If the camera fails, they type your **3-digit number** (shown under your QR). |
| 4. Tie the thread | You see their request and **hold** 按住綁上 until the red thread winds round. Both phones celebrate and show the **same** conversation question. |
| Tap your horse | Its bands slide apart (exploded view) with each friend's name. |
| 5. Grow | 1 thread: first thread · 3: walks · 6: trots · 12: gallops (一馬當先) |
| Big screen | `/board` shows everyone on a clock face, every red thread between people, and a ranking. Tap a name, a dot or a ranking row to see what that person likes to talk about (the "Ask me about" topic from their name tag). The card has no button to tie a thread: people still meet and scan each other's QR. Names always stay on screen: on a phone the clock shrinks and long names wrap, and on a crowded board all names get smaller (people can pinch to zoom). Each new thread makes all the dots swarm into a horse (tap an empty part of the clock to replay). Anyone can open `/board`, so the names and topics on it are public. |
| Motion lab | `/lab` compares design options side by side (palettes, unravel, button, particles). |
| Host page | `/admin` (needs `ADMIN_KEY`) opens or closes guest entry and shows the guest QR. It also lists every horse by thread count, draws raffle winners on a wheel, saves the raffle list, and wipes the test data before the event. See [Host page](#host-page-admin). |

If two people scan each other, they are linked right away (two signed requests count as consent).

## Who can play

| Way in | How it works |
| --- | --- |
| **Omamori holder** | The wallet signs a sign-in message that names this phone's game key. The server checks the signature (normal wallets, and smart wallets through ERC-1271). Then it reads `balanceOf(wallet, 1)` on the PIF12Nexus contract on Ethereum mainnet ([`0x7491…f67B`](https://etherscan.io/address/0x7491C2916958c4fE97144BBbF502a7A12fa0f67B)). Token id 1 is the Year of the Horse SBT. |
| **Straight from the claim page** | After someone claims at claim.jasonjlai.net, the **去玩紅線馬** button signs a one-time pass and opens this game. The pass is good for 15 minutes and works once. If the mint is still on its way, the game keeps checking for up to 3 minutes. |
| **Guest** | The host opens guest entry on `/admin` and shows the guest QR (`https://<your-site>/?guest=<code>`). A guest gets a horse without a wallet. Later the guest can tap **領到御守了？** in the footer and sign in. The horse and its threads stay. |

Other rules:

- One wallet has one horse. If the same wallet signs in on a new phone, the horse moves there and the old phone signs out.
- The server does not store wallet addresses. It keeps an HMAC of the address (keyed by `WALLET_SALT`) only to find the same horse again.
- Without the SBT and without a valid guest code, the API refuses to make a horse (`403`).
- Guests and holders play in the same game. Anyone can tie a red thread with anyone, and the big screen shows every horse the same way.
  Only the guest's own phone shows a guest tag, and the raffle list marks guests.

## Host page (/admin)

Open `https://<your-site>/admin` and enter the `ADMIN_KEY`. The key stays in that browser tab until the tab closes.

### Guest entry

- **開放訪客入場** makes a guest code and shows its QR. The QR opens `https://<your-site>/?guest=<code>`.
- **放大給訪客掃** shows the QR full screen, for guests to scan from your phone or a screen at the door. The screen stays on while the QR shows. Tap anywhere to close it.
- **下載 QR 圖檔** saves a 1200 × 1200 PNG to print, with the date and time in the file name. Anyone with the PNG can enter, so show it only at the event.
- **換一組新的 QR** makes a new code. The old QR stops working at once, printed copies too.
- **關閉訪客入場** turns guest entry off.
- Guests who already have a horse keep playing after a new code or a close.
- A phone with an old or closed guest QR tells the guest what to do next: scan the newest QR, or ask the host.
- The code lives in Redis, so a change needs no redeploy. A `reset` keeps the code.

The big screen's "Scan to join" QR (`/board`) has no guest code, because anyone can open `/board`. Show the guest QR from this page instead.

### Raffle

- The page lists every horse by number of red threads. Each friend counts once.
- The threshold starts at 12, the gallop level (一馬當先). Tap 3, 6, 9, 12, 15 or 18, or type a number in 自填.
- **開始抽獎** reloads the list and opens a full-screen wheel. Each horse at or above the threshold gets one slice,
  guests included. Pick 1, 2 or 3 winners first (1 by default). The wheel spins once for each winner.
- The browser's crypto random source picks the winner before the wheel turns. The spin only shows the result,
  so every horse on the wheel has the same chance.
- **這位不在現場，重抽這一位** takes that winner off the wheel and spins again for the same place.
- Winners are kept in this browser, so a reload does not lose them and a later draw skips them.
  **清除抽獎紀錄** forgets them. A wipe forgets them too. Another device has its own record.
- On a projector, the wheel is on the left and the winner on the right. Put the browser in full screen first.
- **下載達標名單** saves a CSV of the horses at or above the threshold.
  Columns: horse number, name, threads, threads with omamori holders, holder or guest, join time.
- **複製達標名單** copies one line per horse (`#number name`) for a lucky-draw tool.
- **下載全部的馬** saves every horse, for your records.
- If "threads with omamori holders" is much lower than the total, extra guest horses may be tied to that player.
- The list has no wallet addresses, because the server does not store them.
- Save the list before you wipe the game. A wipe deletes every horse and every thread.

### Wipe the game

**清空遊戲資料**, at the bottom of the page, deletes every horse and every thread, test horses too. Use it once, before the event.
You must type 清空 to confirm, so a stray tap during the event cannot wipe the game.
Guest entry stays as it is. A wipe cannot be undone, so save **下載全部的馬** first if you want a record.

## Signatures without gas

Each phone makes an ECDSA P-256 key with WebCrypto. Your id is a hash of your public key.
A request is signed by the person who scans. An accept is signed by the person who taps 綁上.
The server checks both signatures and stores them with the thread. Each phone checks them again (`✓ 雙方簽名`).
So nobody can fake a thread for someone else.
Threads are not written to a blockchain. The chain is read only once, at sign-in, to check the omamori.

## Run locally

```bash
npm install
ADMIN_KEY=dev-admin npm run dev    # http://localhost:5173 (the API runs inside Vite, data kept in memory)
npm run test:flow                  # end-to-end API check: 17 scenarios incl. forged signatures, passes, guest entry and the raffle list
```

- To play as a guest, open `http://localhost:5173/admin`, enter `dev-admin`, tap **開放訪客入場**, and open the link in the QR.
- Wallet sign-in on localhost works only if `http://localhost:5173` is in the Privy app's allowed domains.
  If it is not, the Privy wallet frame is blocked. The guest path still works.

## Deploy (Vercel + Upstash Redis)

1. Import this repo at <https://vercel.com/new> (Vite is detected; no settings needed).
2. In the project go to **Storage → Create → Upstash for Redis (free)** and connect it to the project.
   This adds `KV_REST_API_URL` and `KV_REST_API_TOKEN`.
3. Add the environment variables below, then redeploy.
4. In the Privy dashboard, add the site's domain to **Allowed domains**. Without this step, wallet sign-in fails on the site.
5. Before the event, wipe the test data with **清空遊戲資料** on `/admin`. Guest entry stays as it is.
   The same call from a terminal:
   ```bash
   curl -X POST https://<your-site>/api/game -H 'content-type: application/json' -d '{"action":"reset","key":"<ADMIN_KEY>"}'
   ```

Without Redis the API falls back to memory and loses data between requests, so step 2 is required.

| Variable | Needed? | What it does |
| --- | --- | --- |
| `ADMIN_KEY` | For `/admin` | Password for the host page `/admin` (guest entry and raffle list) and for the `reset` call above. Without it, nobody can open guest entry. |
| `RPC_URL` | Recommended for the event | Your own Ethereum mainnet RPC (for example Alchemy). Free public RPCs are the fallback. |
| `WALLET_SALT` | Optional | Secret for the address HMAC. Defaults to the Redis token. Set it before the event and do not change it, or wallets lose their horses. |
| `VITE_PRIVY_APP_ID` | Optional | Defaults to the PIF12 claim site's Privy app, so people get back the wallet that holds their omamori. |

Older versions read the guest code from a `GUEST_CODE` variable. The game no longer reads it, so you can delete it.

## Files

```
index.html, src/main.js   phone app (intro, sign-in, sign-up, horse, QR, scanner, celebration)
src/privy.js              wallet sign-in with Privy (loaded only when someone signs in)
src/horse.js              the SVG horse and its thread bands
board.html, src/board.js  big-screen live board
admin.html, src/admin.js  host page: guest entry and its QR, raffle list and CSV download (needs ADMIN_KEY)
api/game.js               the whole API (one Vercel function)
api/_lib/store.js         Upstash Redis, or an in-memory map for dev
api/_lib/wallet.js        wallet signature check, SBT balance check, address HMAC
shared/proto.js           signing format shared by phone and server
shared/pif12.js           PIF12 contract, Privy app id, sign-in and pass messages
scripts/flow-test.mjs     rerunnable API test
```
