const http = require("http");
const https = require("https");

const NTFY_TOPIC = process.env.NTFY_TOPIC || "meu-webhook-loja";
const PORT = process.env.PORT || 3000;

function formatCurrency(cents) {
  const value = (cents / 100).toFixed(2).replace(".", ",");
  return `R$ ${value}`;
}

function parseMetadata(raw) {
  try {
    if (typeof raw === "string") return JSON.parse(raw);
    return raw || {};
  } catch {
    return {};
  }
}

function sendNtfy({ title, message, tags, priority, click }) {
  return new Promise((resolve, reject) => {
    const body = JSON.stringify({
      topic: NTFY_TOPIC,
      title,
      message,
      tags,
      priority: priority || 3,
      click: click || undefined,
    });

    const options = {
      hostname: "ntfy.sh",
      path: "/",
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Content-Length": Buffer.byteLength(body),
      },
    };

    const req = https.request(options, (res) => {
      let data = "";
      res.on("data", (chunk) => (data += chunk));
      res.on("end", () => resolve(data));
    });

    req.on("error", reject);
    req.write(body);
    req.end();
  });
}

function buildNotification(payload) {
  const data = payload.data || payload;
  const status = (data.status || "").toLowerCase();
  const amount = data.amount ? formatCurrency(data.amount) : "R$ ???";
  const customer = data.customer || {};
  const name = customer.name || "Cliente desconhecido";
  const email = customer.email || "";
  const phone = customer.phone || "";
  const method = data.paymentMethod || data.payment_method || "N/A";
  const meta = parseMetadata(data.metadata);
  const orderId = meta.order_id || data.id || "";
  const checkoutUrl = meta.checkout_url || "";

  if (status === "paid" || status === "approved") {
    return {
      title: "✅ COMPRA APROVADA",
      message: [
        `💰 ${amount}`,
        `👤 ${name}`,
        `📧 ${email}`,
        `📱 ${phone}`,
        `💳 ${method}`,
        `🆔 ${orderId}`,
      ].join("\n"),
      tags: ["white_check_mark", "moneybag"],
      priority: 5, // prioridade máxima - som diferente
      click: checkoutUrl,
    };
  }

  if (status === "waiting_payment" || status === "pending") {
    return {
      title: "🛒 NOVO PEDIDO GERADO",
      message: [
        `💲 ${amount}`,
        `👤 ${name}`,
        `📧 ${email}`,
        `📱 ${phone}`,
        `💳 ${method}`,
        `🆔 ${orderId}`,
      ].join("\n"),
      tags: ["shopping_cart"],
      priority: 3, // prioridade normal
      click: checkoutUrl,
    };
  }

  if (status === "refused" || status === "refunded" || status === "chargedback" || status === "cancelled") {
    return {
      title: "❌ PAGAMENTO RECUSADO / CANCELADO",
      message: [
        `Status: ${status.toUpperCase()}`,
        `💲 ${amount}`,
        `👤 ${name}`,
        `📧 ${email}`,
        `🆔 ${orderId}`,
      ].join("\n"),
      tags: ["x"],
      priority: 4, // prioridade alta
      click: checkoutUrl,
    };
  }

  // fallback genérico
  return {
    title: `📦 Transação: ${status.toUpperCase()}`,
    message: [
      `💲 ${amount}`,
      `👤 ${name}`,
      `📧 ${email}`,
      `🆔 ${orderId}`,
    ].join("\n"),
    tags: ["package"],
    priority: 3,
    click: checkoutUrl,
  };
}

const server = http.createServer((req, res) => {
  // Health check
  if (req.method === "GET" && req.url === "/") {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ status: "ok", topic: NTFY_TOPIC }));
    return;
  }

  // Webhook endpoint
  if (req.method === "POST" && (req.url === "/webhook" || req.url === "/")) {
    let body = "";

    req.on("data", (chunk) => (body += chunk));

    req.on("end", async () => {
      // Responde 200 imediatamente pro gateway não dar timeout
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ received: true }));

      try {
        const payload = JSON.parse(body);
        console.log(`[${new Date().toISOString()}] Webhook recebido: ${payload?.data?.status || "unknown"}`);

        const notification = buildNotification(payload);
        await sendNtfy(notification);

        console.log(`[${new Date().toISOString()}] Notificação enviada: ${notification.title}`);
      } catch (err) {
        console.error("Erro ao processar webhook:", err.message);
      }
    });

    return;
  }

  res.writeHead(404);
  res.end("Not found");
});

server.listen(PORT, () => {
  console.log(`🚀 Webhook server rodando na porta ${PORT}`);
  console.log(`📲 Notificações serão enviadas para ntfy.sh/${NTFY_TOPIC}`);
});
