const logBox = document.getElementById("log");
const btnQuote = document.getElementById("btnQuote");
const btnSwap  = document.getElementById("btnSwap");

const apiBase = "https://api.changenow.io/v2";
let lastTxId = null;

const readInput = () => ({
  from: document.getElementById("from").value.trim(),
  to: document.getElementById("to").value.trim(),
  amount: parseFloat(document.getElementById("amount").value),
  payout: document.getElementById("payout").value.trim(),
  apiKey: document.getElementById("apiKey").value.trim(),
});

// Basic front-end validation to avoid pointless API calls
function validate(ctx, { requirePayout = false } = {}) {
  if (!ctx.apiKey) return "Nhập API key trước khi gọi API.";
  if (!ctx.from || !ctx.to) return "Nhập mã coin nguồn và đích.";
  if (!Number.isFinite(ctx.amount) || ctx.amount <= 0) return "Số lượng phải là số dương.";
  if (requirePayout && !ctx.payout) return "Nhập địa chỉ nhận.";
  return null;
}

function log(msg, reset=false) {
  logBox.textContent = reset ? msg : `${logBox.textContent}\n${msg}`;
}

async function getRange({ from, to, apiKey }) {
  const res = await fetch(`${apiBase}/exchange/range?fromCurrency=${from}&toCurrency=${to}`, {
    headers: { "x-changenow-api-key": apiKey }
  });
  if (!res.ok) throw new Error(`Range failed ${res.status}`);
  return res.json();
}

async function getQuote({ from, to, amount, apiKey }) {
  const url = `${apiBase}/exchange/estimated-amount?fromCurrency=${from}&toCurrency=${to}&fromAmount=${amount}`;
  const res = await fetch(url, { headers: { "x-changenow-api-key": apiKey }});
  if (!res.ok) throw new Error(`Quote failed ${res.status}`);
  return res.json();
}

async function createSwap({ from, to, amount, payout, apiKey }) {
  const body = {
    fromCurrency: from,
    toCurrency: to,
    fromAmount: amount,
    address: payout,
    flow: "standard"
  };
  const res = await fetch(`${apiBase}/exchange`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-changenow-api-key": apiKey
    },
    body: JSON.stringify(body)
  });
  if (!res.ok) throw new Error(`Create failed ${res.status}`);
  return res.json();
}

async function pollStatus(id, apiKey) {
  const res = await fetch(`${apiBase}/exchange/by-id?id=${id}`, {
    headers: { "x-changenow-api-key": apiKey }
  });
  if (!res.ok) throw new Error(`Status failed ${res.status}`);
  return res.json();
}

btnQuote.onclick = async () => {
  const ctx = readInput();
  const err = validate(ctx);
  if (err) {
    log(err, true);
    return;
  }
  try {
    btnQuote.disabled = true;
    log("Đang kiểm tra min/max...", true);
    const range = await getRange(ctx);
    const max = range.maxAmount ?? Infinity; // API trả null nếu không giới hạn
    if (ctx.amount < range.minAmount || ctx.amount > max) {
      const maxText = range.maxAmount ?? "không giới hạn";
      log(`Số lượng phải trong ${range.minAmount} - ${maxText}`);
      return;
    }
    const maxText = range.maxAmount ?? "không giới hạn";
    log(`Min/Max OK (${range.minAmount} - ${maxText})`);
    const quote = await getQuote(ctx);
    log(`Báo giá: gửi ${ctx.amount} ${ctx.from} nhận khoảng ${quote.toAmount} ${ctx.to}`);
  } catch (err) {
    log(`Lỗi: ${err.message}`);
  } finally {
    btnQuote.disabled = false;
  }
};

btnSwap.onclick = async () => {
  const ctx = readInput();
  const err = validate(ctx, { requirePayout: true });
  if (err) {
    log(err, true);
    return;
  }
  try {
    btnSwap.disabled = true;
    log("Tạo giao dịch...", true);
    const tx = await createSwap(ctx);
    lastTxId = tx.id;
    log(`Gửi coin tới: ${tx.payinAddress}${tx.payinExtraId ? " (memo/tag: " + tx.payinExtraId + ")" : ""}`);
    log(`ID giao dịch: ${tx.id}`);
    pollLoop(tx.id, ctx.apiKey);
  } catch (err) {
    log(`Lỗi: ${err.message}`);
  } finally {
    btnSwap.disabled = false;
  }
};

async function pollLoop(id, apiKey) {
  let tries = 0;
  while (tries < 40) { // ~20 phút nếu 30s/lần
    await wait(30000);
    try {
      const status = await pollStatus(id, apiKey);
      log(`[${new Date().toLocaleTimeString()}] status: ${status.status}`);
      if (["finished", "failed", "refunded"].includes(status.status)) return;
    } catch (err) {
      log(`Poll lỗi: ${err.message}`);
    }
    tries++;
  }
  log("Hết thời gian theo dõi, kiểm tra sau.");
}

const wait = (ms) => new Promise(r => setTimeout(r, ms));
