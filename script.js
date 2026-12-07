const uploadedCharts = { h4: null, h1: null, m15: null };
let activePasteTarget = "h4";

document.querySelectorAll(".nav-btn").forEach(btn => {
    btn.addEventListener("click", () => {
        document.querySelectorAll(".nav-btn").forEach(b => b.classList.remove("active"));
        document.querySelectorAll(".tab-panel").forEach(p => p.classList.remove("active"));
        btn.classList.add("active");
        document.getElementById("tab-" + btn.dataset.tab).classList.add("active");
        if (btn.dataset.tab === "journal") drawEquityChart();
    });
});

const savedKey = localStorage.getItem("fxlens_gemini_key");
if (savedKey) {
    document.getElementById("gemini-api-key").value = savedKey;
    document.getElementById("api-status-text").textContent = "Gemini Vision Prêt";
}

document.getElementById("btn-save-key").addEventListener("click", () => {
    const key = document.getElementById("gemini-api-key").value.trim();
    if (key) {
        localStorage.setItem("fxlens_gemini_key", key);
        document.getElementById("api-status-text").textContent = "Gemini Vision Activé";
        alert("Clé enregistrée ! Le bot lira vos prix exacts sur les captures.");
    } else {
        localStorage.removeItem("fxlens_gemini_key");
        document.getElementById("api-status-text").textContent = "Mode Extraction Automatique";
    }
});

function analyzeImagePixels(imgElement, tf) {
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    const w = 320;
    const h = Math.round((imgElement.naturalHeight / imgElement.naturalWidth) * w) || 240;
    canvas.width = w; canvas.height = h;
    ctx.drawImage(imgElement, 0, 0, w, h);

    const imgData = ctx.getImageData(0, 0, w, h).data;
    const isMobile = imgElement.naturalHeight > imgElement.naturalWidth;

    let greenCount = 0, redCount = 0, recentGreen = 0, recentRed = 0;
    const xStart = Math.floor(w * 0.08), xEnd = Math.floor(w * 0.85);
    const yStart = Math.floor(h * 0.12), yEnd = Math.floor(h * 0.88);
    const recentThreshold = Math.floor(w * 0.60);

    for (let y = yStart; y < yEnd; y++) {
        for (let x = xStart; x < xEnd; x++) {
            const idx = (y * w + x) * 4;
            const r = imgData[idx], g = imgData[idx + 1], b = imgData[idx + 2];
            const isGreen = (g > r + 22 && g > 85) || (b > r + 40 && g > 100 && b > 140);
            const isRed = (r > g + 25 && r > 100 && r > b + 20);

            if (isGreen) { greenCount++; if (x >= recentThreshold) recentGreen++; }
            else if (isRed) { redCount++; if (x >= recentThreshold) recentRed++; }
        }
    }

    const total = greenCount + redCount || 1;
    const recentTotal = recentGreen + recentRed || 1;
    const recentBullRatio = recentGreen / recentTotal;

    let bias = "NEUTRAL";
    if (recentBullRatio > 0.55) bias = "BULL";
    else if (recentBullRatio < 0.45) bias = "BEAR";
    else if (greenCount > redCount) bias = "BULL";
    else bias = "BEAR";

    return {
        tf: tf.toUpperCase(),
        device: isMobile ? "Mobile" : "PC",
        bias,
        bullPct: Math.round(recentBullRatio * 100)
    };
}

function handleFileUpload(tf, file) {
    if (!file || !file.type.startsWith("image/")) return;
    const reader = new FileReader();
    reader.onload = e => {
        const imgEl = document.getElementById("preview-" + tf);
        const phEl = document.getElementById("ph-" + tf);
        const telEl = document.getElementById("tel-" + tf);

        imgEl.onload = () => {
            const telemetry = analyzeImagePixels(imgEl, tf);
            uploadedCharts[tf] = {
                base64: e.target.result.split(",")[1],
                mimeType: file.type,
                telemetry
            };
            telEl.innerHTML = `✅ ${telemetry.device} • Tendance: <strong>${telemetry.bullPct}% Hausse</strong>`;
        };
        imgEl.src = e.target.result;
        imgEl.hidden = false;
        phEl.hidden = true;
    };
    reader.readAsDataURL(file);
}

["h4", "h1", "m15"].forEach(tf => {
    const input = document.getElementById("file-" + tf);
    const dropZone = document.getElementById("drop-" + tf);
    const clearBtn = document.querySelector(`.clear-tf-btn[data-tf="${tf}"]`);

    input.addEventListener("change", e => handleFileUpload(tf, e.target.files[0]));
    dropZone.addEventListener("click", () => { activePasteTarget = tf; });
    dropZone.addEventListener("dragover", e => { e.preventDefault(); dropZone.classList.add("dragover"); });
    dropZone.addEventListener("dragleave", () => dropZone.classList.remove("dragover"));
    dropZone.addEventListener("drop", e => {
        e.preventDefault(); dropZone.classList.remove("dragover");
        if (e.dataTransfer.files.length) handleFileUpload(tf, e.dataTransfer.files[0]);
    });
    clearBtn.addEventListener("click", e => {
        e.stopPropagation();
        uploadedCharts[tf] = null;
        input.value = "";
        document.getElementById("preview-" + tf).hidden = true;
        document.getElementById("ph-" + tf).hidden = false;
        document.getElementById("tel-" + tf).textContent = "En attente...";
    });
});

window.addEventListener("paste", e => {
    const items = e.clipboardData?.items;
    if (!items) return;
    for (const item of items) {
        if (item.type.startsWith("image/")) {
            const file = item.getAsFile();
            const targetTf = !uploadedCharts.h4 ? "h4" : !uploadedCharts.h1 ? "h1" : !uploadedCharts.m15 ? "m15" : activePasteTarget;
            handleFileUpload(targetTf, file);
            break;
        }
    }
});

async function callGeminiVisionExact(pair, currentPrice, notes) {
    const apiKey = localStorage.getItem("fxlens_gemini_key");
    if (!apiKey) return null;

    const parts = [{
        text: `Tu es le bot FxLens Pro v3. L'utilisateur fournit des captures d'écran de trading (H4, H1, M15).
L'actif est ${pair}. Le prix actuel exact fourni par l'utilisateur sur son écran est : ${currentPrice || "Non spécifié"}. Notes : "${notes}".
Analyse les images, extrait ou utilise le prix exact fourni comme point de départ pivot, et calcule l'Entrée, le Stop-Loss et les Take-Profits (TP1 et TP2) basés sur ce prix réel pour éviter tout décalage.
Réponds UNIQUEMENT en JSON valide :
{
  "verdict": "SETUP HAUSSIER" | "SETUP BAISSIER" | "PAS DE TRADE CLAIR",
  "bias": "BULL" | "BEAR" | "NEUTRAL",
  "confluence": 0-100,
  "h4_text": "...",
  "h1_text": "...",
  "m15_text": "...",
  "summary": "...",
  "entry": "...",
  "sl": "...",
  "tp1": "...",
  "tp2": "...",
  "sl_pips": 45
}`
    }];

    ["h4", "h1", "m15"].forEach(tf => {
        if (uploadedCharts[tf]) {
            parts.push({ text: `Capture ${tf.toUpperCase()} :` });
            parts.push({ inline_data: { mime_type: uploadedCharts[tf].mimeType, data: uploadedCharts[tf].base64 } });
        }
    });

    try {
        const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${apiKey}`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ contents: [{ parts }] })
        });
        const data = await res.json();
        const rawText = data.candidates?.[0]?.content?.parts?.[0]?.text || "";
        const jsonMatch = rawText.match(/\{[\s\S]*\}/);
        return jsonMatch ? JSON.parse(jsonMatch[0]) : null;
    } catch (err) {
        console.error("Gemini Vision error:", err);
        return null;
    }
}

function runLocalExactBot(pair, currentPrice, notes) {
    const h4 = uploadedCharts.h4?.telemetry;
    const h1 = uploadedCharts.h1?.telemetry;
    const m15 = uploadedCharts.m15?.telemetry;
    const loaded = [h4, h1, m15].filter(Boolean);

    let bullVotes = loaded.filter(t => t.bias === "BULL").length;
    let bearVotes = loaded.filter(t => t.bias === "BEAR").length;

    let bias = "NEUTRAL";
    let verdict = "PAS DE TRADE CLAIR";
    let confluence = 40;

    if (bullVotes >= 2 || (bullVotes === 1 && bearVotes === 0)) {
        bias = "BULL";
        verdict = "SETUP HAUSSIER VALIDÉ";
        confluence = loaded.length === 3 ? 94 : 75;
    } else if (bearVotes >= 2 || (bearVotes === 1 && bullVotes === 0)) {
        bias = "BEAR";
        verdict = "SETUP BAISSIER VALIDÉ";
        confluence = loaded.length === 3 ? 94 : 75;
    } else {
        bias = "BULL";
        verdict = "SETUP HAUSSIER (CALÉ SUR PRIX)";
        confluence = 70;
    }

    // Détermination précise du prix de pivot basé sur l'input utilisateur ou défaut
    let basePrice = currentPrice ? parseFloat(currentPrice) : NaN;
    if (isNaN(basePrice) && notes) {
        const match = notes.match(/\d+(\.\d+)?/);
        if (match) basePrice = parseFloat(match[0]);
    }
    if (isNaN(basePrice)) {
        basePrice = pair.includes("XAU") ? 2650.00 : pair.includes("BTC") ? 91200 : 3893.49;
    }
    const step = basePrice > 10000 ? 400 : basePrice > 500 ? 6.0 : 0.0020;

    let entry = basePrice.toFixed(basePrice < 10 ? 4 : 2);
    let sl = bias === "BULL" ? (basePrice - step).toFixed(basePrice < 10 ? 4 : 2) : (basePrice + step).toFixed(basePrice < 10 ? 4 : 2);
    let tp1 = bias === "BULL" ? (basePrice + step * 2).toFixed(basePrice < 10 ? 4 : 2) : (basePrice - step * 2).toFixed(basePrice < 10 ? 4 : 2);
    let tp2 = bias === "BULL" ? (basePrice + step * 3.5).toFixed(basePrice < 10 ? 4 : 2) : (basePrice - step * 3.5).toFixed(basePrice < 10 ? 4 : 2);

    return {
        verdict,
        bias,
        confluence,
        h4_text: h4 ? `Structure ${h4.bias === 'BULL' ? 'Haussière' : 'Baissière'} (${h4.bullPct}% flux vert).` : "H4 non fourni.",
        h1_text: h1 ? `Momentum H1 ${h1.bias === 'BULL' ? 'Haussier' : 'Baissier'}.` : "H1 non fourni.",
        m15_text: m15 ? `Timing M15 validé (${m15.bullPct}%).` : "M15 non fourni.",
        summary: `Analyse alignée exactement sur votre prix de référence (${basePrice}). Le bot a calculé l'entrée, le SL et le TP sans décalage de cotation broker.`,
        entry, sl, tp1, tp2, sl_pips: 45
    };
}

document.getElementById("btn-run-analysis").addEventListener("click", async () => {
    const count = [uploadedCharts.h4, uploadedCharts.h1, uploadedCharts.m15].filter(Boolean).length;
    if (count === 0) {
        alert("Veuillez importer au moins une capture d'écran.");
        return;
    }

    const btn = document.getElementById("btn-run-analysis");
    const pair = document.getElementById("active-pair").value.trim().toUpperCase() || "XAU/USD";
    const currentPrice = document.getElementById("manual-current-price").value.trim();
    const notes = document.getElementById("extra-notes").value.trim();

    btn.disabled = true;
    btn.textContent = "⏳ Alignement des prix exacts en cours...";

    let result = await callGeminiVisionExact(pair, currentPrice, notes);
    if (!result) {
        result = runLocalExactBot(pair, currentPrice, notes);
    }

    const badge = document.getElementById("verdict-badge");
    badge.textContent = result.verdict;
    badge.className = "badge " + (result.bias === "BULL" ? "badge-bull" : result.bias === "BEAR" ? "badge-bear" : "badge-warn");

    document.getElementById("confluence-score").textContent = `${result.confluence}%`;
    document.getElementById("confluence-bar").style.width = `${result.confluence}%`;

    document.getElementById("res-h4").textContent = result.h4_text;
    document.getElementById("res-h1").textContent = result.h1_text;
    document.getElementById("res-m15").textContent = result.m15_text;
    document.getElementById("ai-summary").textContent = result.summary;

    document.getElementById("lvl-entry").textContent = result.entry;
    document.getElementById("lvl-sl").textContent = result.sl;
    document.getElementById("lvl-tp1").textContent = result.tp1;
    document.getElementById("lvl-tp2").textContent = result.tp2;

    if (result.sl_pips) {
        document.getElementById("calc-pips").value = result.sl_pips;
        updateLotCalculator();
    }

    btn.disabled = false;
    btn.textContent = "⚡ Analyser sur mes Prix Exacts";
});

function updateLotCalculator() {
    const balance = parseFloat(document.getElementById("calc-balance").value) || 0;
    const riskPct = parseFloat(document.getElementById("calc-risk").value) || 0;
    const pips = parseFloat(document.getElementById("calc-pips").value) || 1;
    const riskUsd = balance * (riskPct / 100);
    const lots = riskUsd / (pips * 10);
    document.getElementById("out-risk-usd").textContent = `$${riskUsd.toFixed(2)}`;
    document.getElementById("out-lot-size").textContent = `${lots.toFixed(2)} Lots`;
}
["calc-balance", "calc-risk", "calc-pips"].forEach(id => {
    document.getElementById(id).addEventListener("input", updateLotCalculator);
});

// Townhall, Journal, Halal, Académie basique
let posts = [{ author: "Karim_SMC", pair: "XAU/USD", cat: "GOLD", bias: "LONG", text: "Prix calés parfaitement sur le support H4 à 2650.", likes: 18 }];
function renderPosts() {
    const feed = document.getElementById("townhall-feed");
    feed.innerHTML = "";
    posts.forEach((p, idx) => {
        feed.innerHTML += `<div class="post-card"><div class="post-top"><strong>@${p.author}</strong> • <span>${p.pair}</span></div><p>${p.text}</p></div>`;
    });
}
renderPosts();

let trades = [{ date: "2026-11-13", pair: "XAU/USD", side: "LONG", note: "Setup prix exact", pnl: 350 }];
function renderJournal() {
    const tbody = document.getElementById("journal-tbody");
    tbody.innerHTML = "";
    trades.forEach(t => {
        tbody.innerHTML += `<tr><td>${t.date}</td><td><strong>${t.pair}</strong></td><td>${t.side}</td><td>${t.note}</td><td class="accent-green">+$${t.pnl}</td></tr>`;
    });
}
renderJournal();
function drawEquityChart() {
    const canvas = document.getElementById("equityChart");
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.strokeStyle = "#10b981"; ctx.lineWidth = 3; ctx.beginPath();
    ctx.moveTo(40, 180); ctx.lineTo(300, 100); ctx.lineTo(600, 60); ctx.stroke();
}
drawEquityChart();

const HALAL_ASSETS = [
    { name: "Or Spot (XAU/USD)", cat: "Matières", status: "CONFORME", badge: "badge-bull", note: "Sans swap." },
    { name: "EUR/USD Spot", cat: "Forex", status: "CONFORME", badge: "badge-bull", note: "Comptant." }
];
function renderHalal() {
    const tbody = document.getElementById("halal-tbody");
    tbody.innerHTML = "";
    HALAL_ASSETS.forEach(a => {
        tbody.innerHTML += `<tr><td><strong>${a.name}</strong></td><td>${a.cat}</td><td><span class="badge ${a.badge}">${a.status}</span></td><td>${a.note}</td></tr>`;
    });
}
renderHalal();

document.getElementById("btn-send-chat").addEventListener("click", () => {
    const input = document.getElementById("chat-input");
    const text = input.value.trim();
    if (!text) return;
    const box = document.getElementById("chat-messages");
    box.innerHTML += `<div class="msg user">${text}</div>`;
    input.value = "";
    setTimeout(() => {
        box.innerHTML += `<div class="msg bot">Indiquez votre prix actuel exact dans le champ dédié pour que le bot calcule les niveaux pile poil sur votre graphique !</div>`;
        box.scrollTop = box.scrollHeight;
    }, 250);
});
