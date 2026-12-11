// Two languages, one small table. Chinese mode keeps the original bilingual look;
// English mode shows English only. Picked from ?lang=, then the saved choice,
// then the phone's language. Switching saves the choice and reloads the page.
const saved = (() => { try { return localStorage.getItem('horse.lang'); } catch { return null; } })();
const asked = new URLSearchParams(location.search).get('lang');
const pick = (l) => (l === 'en' || l === 'zh' ? l : null);
export const LANG = pick(asked) || pick(saved) || (/^zh/i.test(navigator.language || '') ? 'zh' : 'en');
document.documentElement.lang = LANG === 'zh' ? 'zh-Hant' : 'en';

export function setLang(l) {
  try { localStorage.setItem('horse.lang', l); } catch { /* private mode */ }
  const u = new URL(location.href);
  u.searchParams.delete('lang');
  location.replace(u);
}

// The button that switches: shows the *other* language.
export const langButton = (cls = 'pill') =>
  `<button type="button" class="${cls} lang-btn" data-lang="${LANG === 'zh' ? 'en' : 'zh'}" aria-label="${LANG === 'zh' ? 'Switch to English' : '切換到中文'}">${LANG === 'zh' ? 'EN' : '中'}</button>`;
export function wireLang(root = document) {
  root.querySelectorAll('.lang-btn').forEach((b) => (b.onclick = () => setLang(b.dataset.lang)));
}

const S = {
  // intro
  eyebrowIntro: ['PIF12 · 馬年聚會 · 破冰遊戲', 'PIF12 · Year of the Horse · Icebreaker'],
  quote: ['他人即地獄？', 'Is hell other people?'],
  introSub: ['掃一個人，綁一條紅線。<br/>集滿十二條，你的紙馬就會奔起來。', 'Scan someone, tie a red thread.<br/>Twelve threads and your paper horse gallops.'],
  introSubEn: ['<p class="sub en">Scan someone, tie a red thread. Twelve threads and your paper horse gallops.</p>', ''],
  invited: ['有人邀你綁紅線，先牽一匹馬吧。', 'Someone wants to tie a thread with you. Get your horse first.'],
  // sign-in with the PIF12 omamori (Year of the Horse SBT)
  signIn: ['登入，牽一匹馬', 'Sign in & get your horse'],
  signInNote: ['需要一枚 PIF12 馬年御守（SBT）。請用領御守時的同一種方式登入：Google、email、LINE 或錢包。',
    'You need a PIF12 Year of the Horse omamori (SBT). Sign in the same way you did when you claimed it: Google, email, LINE or a wallet.'],
  guestEnter: ['訪客入場', 'Enter as a guest'],
  guestOld: ['這個訪客 QR 已經換新了。請掃現場最新的訪客 QR。', 'This guest QR has been replaced. Please scan the newest guest QR at the event.'],
  guestClosed: ['現在沒有開放訪客入場，請找主持人。', 'Guest entry is closed right now. Please ask the host.'],
  opening: ['開啟登入視窗…', 'Opening sign-in…'],
  checkingSbt: ['確認你的御守中…', 'Checking your omamori…'],
  passMinting: ['你的御守正在寫上區塊鏈，通常要 15 秒到 1 分鐘。<br/>這個畫面會自己更新，不用重新整理。',
    'Your omamori is being written to the blockchain. This usually takes 15 seconds to a minute.<br/>This page updates by itself.'],
  omamori: ['馬年御守', 'Horse omamori'],
  noSbtTitle: ['這個帳號沒有馬年御守', 'No omamori in this account'],
  noSbtBody: ['我們查了錢包 {addr}，沒有找到 PIF12 馬年御守。剛領取的話，等一分鐘再查一次。',
    'We checked wallet {addr} and found no PIF12 Year of the Horse omamori. If you just claimed it, wait a minute and check again.'],
  checkAgain: ['再查一次', 'Check again'],
  otherAccount: ['換一個帳號登入', 'Use another account'],
  backToHorse: ['回到我的馬', 'Back to my horse'],
  noSbtHelp: ['還沒有御守？請在現場找 Jason 領一枚，再回來這裡。', 'No omamori yet? Find Jason at the gathering to get one, then come back.'],
  sbtOk: ['✓ 已確認 PIF12 馬年御守', '✓ PIF12 omamori confirmed'],
  guestTag: ['訪客 · Guest', 'Guest'],
  welcomeBack: ['歡迎回來，你的馬在這裡', 'Welcome back. Here is your horse.'],
  movedAway: ['你的馬已在另一支手機登入。要在這裡玩，請再登入一次。', 'Your horse is now signed in on another phone. Sign in again to play here.'],
  lostHorse: ['伺服器找不到你的馬了，請重新登入。', 'The server cannot find your horse. Please sign in again.'],
  signInAgain: ['登入逾時了，請再登入一次。', 'Your sign-in timed out. Please sign in again.'],
  holderFoot: ['✓ PIF12 馬年御守', '✓ PIF12 omamori'],
  switchAccount: ['換帳號', 'Switch account'],
  switchConfirm: ['要在這支手機登出嗎？之後用同一個帳號登入，馬和紅線都會回來。', 'Sign out on this phone? Sign in with the same account later and your horse and threads come back.'],
  guestFoot: ['訪客模式', 'Guest mode'],
  upgrade: ['領到御守了？登入後馬和紅線都會保留', 'Got your omamori? Sign in and keep your horse and threads'],
  loginFail: ['登入沒有成功：', 'Sign-in failed: '],
  passUsed: ['這張通行證已經用過了，請直接登入。', 'This pass was already used. Please sign in.'],
  passExpired: ['通行證過期了（15 分鐘），請直接登入。', 'The pass expired (15 minutes). Please sign in.'],
  chainBusy: ['區塊鏈查詢忙線中，請再試一次。', 'The blockchain check is busy. Please try again.'],
  privyDown: ['登入視窗沒有載入。請確認網路，或換一個瀏覽器再試。', 'The sign-in window did not load. Check your connection, or try another browser.'],
  noWallet: ['登入了，但找不到錢包。請再試一次。', 'Signed in, but no wallet was found. Please try again.'],
  walletRequired: ['請先用御守登入', 'Please sign in with your omamori first'],
  walletHasHorse: ['這個帳號已經有一匹馬了，請重新登入。', 'This account already has a horse. Please sign in again.'],
  // onboarding
  nameTag: ['替你的馬掛上名牌', 'Give your horse a name tag'],
  name: ['名字 <span>Name</span>', 'Name'],
  namePh: ['大家怎麼叫你', 'What people call you'],
  ask: ['問我關於… <span>Ask me about</span>', 'Ask me about…'],
  askPh: ['AI 創業、潛水、我的貓', 'AI startups, diving, my cat'],
  colour: ['你的線 <span>Your thread colour</span>', 'Your thread colour'],
  makeKey: ['掛上名牌，開始', 'Tag it & start'],
  makingKey: ['準備中…', 'Getting ready…'],
  keyFine: ['錢包只簽了一次名，用來確認你有御守，不花任何 gas。之後每一條紅線，都由這支手機上只屬於你的數位鑰匙和對方一起簽名，無法偽造。<br/><span class="en">Your wallet signed once, only to show you hold the omamori. Every thread is signed on this phone by both people.</span>',
    'Your wallet signed once, only to show you hold the omamori. No gas. After that, every thread is signed by a private key on this phone and by the other person, so it cannot be faked.'],
  keyFineGuest: ['我們會在這支手機上產生一把只屬於你的數位鑰匙，每一條紅線都由雙方簽名，無法偽造。<br/><span class="en">A private key is created on this phone. Every thread is signed by both people.</span>',
    'A private key is created on this phone, just for you. Every thread is signed by both people, so it cannot be faked.'],
  oops: ['出了點問題：', 'Something went wrong: '],
  // home
  hintFirst: ['找一個還不認識的人，請對方掃你的 QR。', 'Find someone you do not know yet and let them scan your QR.'],
  hintDone: ['十二條紅線集滿！給 Jason 看你的馬。', 'All twelve threads! Show Jason your horse.'],
  hintLeft: ['再 {n} 條紅線，你的馬就會{stage}。', '{n} more to go and your horse starts {stage}.'],
  horseOf: ['{name} 的馬', "{name}'s horse"],
  tapHint: ['點一下馬，看看是誰的線 · Tap the horse to see whose threads', 'Tap the horse to see whose threads'],
  myQR: ['我的 QR', 'My QR'],
  scan: ['掃描對方', 'Scan them'],
  sent: ['已送出 {n} 個邀請，等對方按「綁上」。', '{n} sent. Waiting for them to tie.'],
  threads: ['紅線名冊 <span>Threads</span>', 'Threads'],
  noThreads: ['還沒有紅線。第一條最難，也最值得。', 'No threads yet. The first is the hardest, and the best.'],
  askMe: ['問我關於：', 'Ask me about: '],
  checking: ['驗證簽名中…', 'Checking signatures…'],
  signedOk: ['✓ 雙方簽名', '✓ Signed by both'],
  signedBad: ['✗ 簽名不符', '✗ Signatures do not match'],
  myNumber: ['我的號碼 <b class="mycode">{code}</b> · 相機不能用時，請對方輸入這個號碼', 'My number <b class="mycode">{code}</b> · if the camera fails, they can type this in'],
  toBoard: ['看全場紅線牆 →', 'See the Red Thread Board →'],
  board: ['紅線牆', 'Board'],
  // QR sheet
  letScan: ['請對方掃這個 · Let them scan', 'Let them scan this'],
  myNumberLabel: ['我的號碼 · My number', 'My number'],
  qrFine: ['對方用手機相機或遊戲裡的「掃描」都可以。<br/>掃不到時，請對方在「掃描」裡輸入上面的號碼。', 'They can use their phone camera or "Scan them" in the game.<br/>If it will not scan, they can type the number above.'],
  close: ['關閉', 'Close'],
  // scan sheet
  pointAt: ['對準對方的 QR · Point at their QR', 'Point at their QR'],
  camOpening: ['開啟相機中…', 'Opening camera…'],
  typeNumber: ['掃不到？輸入對方的號碼', "Won't scan? Type their number"],
  send: ['送出', 'Send'],
  cancel: ['取消', 'Cancel'],
  noNumber: ['找不到號碼 {n} 的馬，再確認一次', 'No horse with number {n}. Check it again.'],
  numberFormat: ['號碼是 3 到 4 位數字', 'The number is 3 or 4 digits'],
  noCam: ['無法開啟相機。可以用手機內建相機掃，或輸入對方的號碼。', 'Cannot open the camera. Use your phone camera app, or type their number.'],
  // requests
  yourself: ['這是你自己的馬 🙂', 'That is your own horse 🙂'],
  already: ['你們已經綁過紅線了', 'You two are already tied'],
  threadSent: ['紅線已拋出 · Sent', 'Thread sent'],
  askToTie: ['請 {name} 按「綁上」', 'Ask {name} to tie it'],
  askNow: ['趁現在問問：', 'Ask them now: '],
  closeWait: ['先關掉，等等再看', 'Close, check later'],
  notFound: ['找不到這匹馬，請對方重新整理', 'Horse not found. Ask them to refresh.'],
  sendFail: ['送出失敗：', 'Could not send: '],
  incoming: ['有人拋來紅線 · Thread request', 'Thread request'],
  wantsTie: ['想跟你綁一條紅線', 'wants to tie a red thread with you'],
  notNow: ['先不要', 'Not now'],
  holdTie: ['按住綁上', 'Hold to tie'],
  holdFine: ['按住，等紅線繞一圈 · Hold until the thread goes all the way round', 'Hold until the thread goes all the way round'],
  failed: ['失敗：', 'Failed: '],
  // celebration
  threadNo: ['第 {n} 條紅線 · Thread #{n}', 'Thread #{n}'],
  tiedWith: ['你和 {name} 綁上了', 'You and {name} are tied'],
  askThem: ['問 {name} 關於：', 'Ask {name} about: '],
  talk: ['一起聊 · Talk about this', 'Talk about this'],
  seeHorse: ['看我的馬', 'See my horse'],
  // boot
  loading: ['牽馬中…', 'Fetching your horse…'],
  offline: ['連不上伺服器，稍後自動重試…', 'Cannot reach the server. Retrying soon…'],
  // board
  boardTitle: ['紅線牆', 'Red Thread Board'],
  boardCount: ['<b id="nThreads">0</b> 條紅線 · <b id="nHorses">0</b> 匹馬', '<b id="nThreads">0</b> threads · <b id="nHorses">0</b> horses'],
  myHorse: ['我的馬', 'My horse'],
  most: ['誰綁最多 <span>Most threads</span>', 'Most threads'],
  join: ['掃我加入<br /><span>Scan to join</span>', 'Scan to join'],
  clockSub: ['條紅線 threads', 'threads'],
  feedTied: ['{a} × {b} 綁上紅線', '{a} × {b} tied a thread'],
  tapName: ['點名字，看對方想聊什麼。字太小可以兩指放大。', 'Tap a name to see their topic. Pinch to zoom in.'],
  whoThreads: ['已綁 {n} 條紅線', 'Red threads: {n}'],
  whoNoAsk: ['{name} 還沒寫想聊的主題，直接去打聲招呼吧。', '{name} has not written a topic yet. Just go and say hi.'],
  whoHint: ['想綁紅線？先找 {name} 聊聊，再掃對方手機上的 QR。', 'Want a red thread? Talk with {name} first, then scan the QR on their phone.'],
};

// Horse stages, keyed by stageOf().key
const STAGES = {
  sketch: ['紙馬', 'Paper horse'],
  stand: ['初繫', 'First thread'],
  walk: ['起步', 'Walking'],
  trot: ['小跑', 'Trotting'],
  gallop: ['一馬當先', 'Galloping'],
};
// "your horse starts {stage}" in English needs a verb form.
const STAGE_NEXT_EN = { stand: 'standing', walk: 'walking', trot: 'trotting', gallop: 'galloping' };

const idx = LANG === 'zh' ? 0 : 1;
export function t(key, vars = {}) {
  const s = S[key]?.[idx] ?? key;
  return s.replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? '');
}
// Title line of the horse card: zh shows "小跑 <small>Trotting</small>", en shows "Trotting".
export const stageTitle = (key) => (idx === 0 ? `${STAGES[key][0]} <small>${STAGES[key][1]}</small>` : STAGES[key][1]);
export const stageNext = (key) => (idx === 0 ? STAGES[key][0] : STAGE_NEXT_EN[key]);
// Talk-about question: zh shows both lines, en shows English only.
export const questionLines = ([zh, en]) => (idx === 0 ? [zh, en] : [en, null]);
export const timeLocale = idx === 0 ? 'zh-TW' : 'en-GB';
