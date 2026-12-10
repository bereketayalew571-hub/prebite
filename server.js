const express = require("express");
const cors = require("cors");
const fs = require("fs");
const path = require("path");

const app = express();
const PORT = process.env.PORT || 3000;
const ADMIN_PASS = process.env.ADMIN_PASS || "Uniquebeka@1998";
const DATA_FILE = path.join(__dirname, "orders.json");
const SEQ_FILE = path.join(__dirname, "order_seq.json");

app.use(cors());
// የደረሰኝ ፎቶ (base64) ትልቅ ሊሆን ስለሚችል ገደቡን ከፍ እናደርጋለን
app.use(express.json({ limit: "15mb" }));
app.use(express.static(__dirname));

function ensureDataFiles() {
  if (!fs.existsSync(DATA_FILE)) {
    fs.writeFileSync(DATA_FILE, JSON.stringify([], null, 2), "utf8");
  }
  if (!fs.existsSync(SEQ_FILE)) {
    fs.writeFileSync(SEQ_FILE, JSON.stringify({ lastSeq: 100 }, null, 2), "utf8");
  }
}

function readOrders() {
  ensureDataFiles();
  try {
    const raw = fs.readFileSync(DATA_FILE, "utf8");
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeOrders(orders) {
  ensureDataFiles();
  fs.writeFileSync(DATA_FILE, JSON.stringify(orders, null, 2), "utf8");
}

function nextOrderCode(existingOrders) {
  ensureDataFiles();
  let seq = 100;
  try {
    const s = JSON.parse(fs.readFileSync(SEQ_FILE, "utf8"));
    if (s && typeof s.lastSeq === "number" && s.lastSeq >= 100) {
      seq = s.lastSeq;
    }
  } catch {
    seq = 100;
  }

  const used = new Set(existingOrders.map((o) => o.orderCode).filter(Boolean));
  let code = "";
  do {
    seq += 1;
    code = `PB-${seq}`;
  } while (used.has(code));

  fs.writeFileSync(SEQ_FILE, JSON.stringify({ lastSeq: seq }, null, 2), "utf8");
  return code;
}

function requireAdmin(req, res, next) {
  const token = req.headers["x-admin-pass"];
  if (!token || token !== ADMIN_PASS) {
    return res.status(401).json({ error: "የአስተዳዳሪ የይለፍ ቃል የተሳሳተ ነው።" });
  }
  next();
}

// ደንበኛ ትዕዛዝ ለመላክ (POST /api/orders)
app.post("/api/orders", (req, res) => {
  const { customer, items, total, receipt } = req.body || {};

  if (!customer || !customer.name || !customer.phone || !customer.arrivalTime) {
    return res.status(400).json({ error: "የደንበኛ መረጃ ያልተሟላ ነው።" });
  }
  if (!Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ error: "ቢያንስ አንድ ምግብ መመረጥ አለበት።" });
  }
  if (!receipt) {
    return res.status(400).json({ error: "የክፍያ ደረሰኝ ፎቶ ያስፈልጋል።" });
  }

  const orders = readOrders();
  const nowMs = Date.now();
  const numericTotal = Number(total) || 0;

  // በ 15 ሰከንድ ውስጥ ተመሳሳይ ትዕዛዝ ደጋግሞ እንዳይገባ መከላከል
  const duplicate = orders.find((o) => {
    const samePhone = o.customer && o.customer.phone === customer.phone;
    const sameTime = o.customer && o.customer.arrivalTime === customer.arrivalTime;
    const sameTotal = Number(o.total) === numericTotal;
    const recent = o.submittedAtMs && nowMs - o.submittedAtMs < 15000;
    return samePhone && sameTime && sameTotal && recent;
  });

  if (duplicate) {
    return res.status(200).json({ order: duplicate, duplicateIgnored: true });
  }

  const orderCode = nextOrderCode(orders);
  const newOrder = {
    id: `ORD_${nowMs}_${Math.floor(Math.random() * 1000)}`,
    orderCode,
    submittedAtMs: nowMs,
    createdAt: new Date().toLocaleTimeString("am-ET"),
    customer: {
      name: String(customer.name).trim(),
      phone: String(customer.phone).trim(),
      arrivalTime: String(customer.arrivalTime).trim()
    },
    items,
    total: numericTotal,
    receipt,
    status: "pending"
  };

  orders.unshift(newOrder);
  writeOrders(orders);

  return res.status(201).json({ order: newOrder });
});

// ደንበኛ የራሱን ትዕዛዝ በስልክ ወይም በኮድ ለመከታተል (GET /api/orders/track?q=...)
app.get("/api/orders/track", (req, res) => {
  const q = String(req.query.q || "").trim().toLowerCase();
  if (!q) {
    return res.status(400).json({ error: "ስልክ ቁጥር ወይም ኮድ ያስገቡ።" });
  }

  const orders = readOrders();
  const found = orders.find((o) => {
    const phoneMatch = o.customer && String(o.customer.phone).toLowerCase() === q;
    const codeMatch = o.orderCode && String(o.orderCode).toLowerCase() === q;
    const idMatch = o.id && String(o.id).toLowerCase() === q;
    return phoneMatch || codeMatch || idMatch;
  });

  if (!found) {
    return res.status(404).json({ error: "ትዕዛዝ አልተገኘም።" });
  }

  return res.json({ order: found });
});

// Admin ሁሉንም ትዕዛዞች ለማየት (GET /api/orders)
app.get("/api/orders", requireAdmin, (req, res) => {
  const orders = readOrders();
  return res.json({ orders });
});

// Admin የትዕዛዝ ሁኔታ ለመቀየር (PATCH /api/orders/:id/status)
app.patch("/api/orders/:id/status", requireAdmin, (req, res) => {
  const { id } = req.params;
  const { status } = req.body || {};
  const allowed = ["pending", "accepted", "picked_up", "rejected"];

  if (!allowed.includes(status)) {
    return res.status(400).json({ error: "የማይታወቅ ሁኔታ።" });
  }

  const orders = readOrders();
  const idx = orders.findIndex((o) => o.id === id);
  if (idx === -1) {
    return res.status(404).json({ error: "ትዕዛዝ አልተገኘም።" });
  }

  orders[idx] = { ...orders[idx], status };
  writeOrders(orders);

  return res.json({ order: orders[idx] });
});

// Admin አንድ ትዕዛዝ ለማጥፋት (DELETE /api/orders/:id)
app.delete("/api/orders/:id", requireAdmin, (req, res) => {
  const { id } = req.params;
  const orders = readOrders();
  const filtered = orders.filter((o) => o.id !== id);
  writeOrders(filtered);
  return res.json({ ok: true, remainingCount: filtered.length });
});

// Admin የቀኑን ትዕዛዞች ለማጽዳት (DELETE /api/orders)
app.delete("/api/orders", requireAdmin, (req, res) => {
  writeOrders([]);
  return res.json({ ok: true, remainingCount: 0 });
});

app.listen(PORT, () => {
  ensureDataFiles();
  console.log(`PreBite server running on http://localhost:${PORT}`);
});