import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getAuth, onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword, signOut, sendEmailVerification } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { getFirestore, doc, onSnapshot } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

// Dentro de frame (clickjacking) não liga login nem pagamento; antiframe.js já escondeu a página.
if (top !== self) throw new Error("em frame");

// Mesmos valores de app.js (Worker de pagamentos e configuração pública do Firebase).
const WORKER_URL = "https://rota-segura-pagamentos.dgarpiedits.workers.dev";
const app = initializeApp({
  apiKey: "AIzaSyCQrkSr2sT_D6_47VvasNlGzNaO3JmpvyQ",
  authDomain: "rota-segura-3a7d8.firebaseapp.com",
  projectId: "rota-segura-3a7d8",
  appId: "1:549328372452:web:1c1a5c335fefd1c851a2f1",
});
const auth = getAuth(app);
auth.languageCode = "pt-BR";
const db = getFirestore(app);
const $ = id => document.getElementById(id);
const ocupar = (b, on) => { b.disabled = on; b.classList.toggle("carregando", on); };
const say = text => { $("msg").textContent = text; };
const token = async () => `Bearer ${await auth.currentUser.getIdToken()}`;
const brl = n => n.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// Estado da venda: a tela certa sai daqui (plano -> conta -> pagamento -> download).
// Link "Trocar para o anual" da Minha conta chega com ?plano=anual.
const planoDaUrl = new URLSearchParams(location.search).get("plano");
// Voltou do Mercado Pago depois de tentar o mensal no cartão sem liberar: reabre o pagamento com a sugestão do Pix.
const lerFlag = () => { try { return sessionStorage.getItem("rs-cartao") === "1"; } catch { return false; } };
const gravarFlag = on => { try { on ? sessionStorage.setItem("rs-cartao", "1") : sessionStorage.removeItem("rs-cartao"); } catch {} };
let tentouCartao = lerFlag();
let plano = ["anual", "mensal", "pix", "gratis"].includes(planoDaUrl) ? planoDaUrl : tentouCartao ? "mensal" : null;
let usuario = null;    // conta com e-mail confirmado
let ativo = false;     // plano já liberado pelo servidor
// Reserva caso /precos falhe: segue a mesma virada de preço do Worker (01/01/2027, 00h de Brasília).
let precos = Date.now() < Date.parse("2027-01-01T03:00:00Z") ? { mensal: 9.9, anual: 79.9 } : { mensal: 20, anual: 170 };
let stopPlan = null;
let ultimoPasso = 0;

const NOMES = { mensal: "Mensal (cartão, renova todo mês)", anual: "Anual", pix: "Mensal no Pix (1 mês, não renova)" };
const precoDo = p => (p === "anual" ? precos.anual : precos.mensal);

// Preços vêm do Worker; o HTML já traz os valores padrão.
// Aviso de mudança de preço: o Worker diz até quando vale o preço atual e quanto será depois.
const avisoPreco = p => {
  if (!p.precoAntigo || !p.precoAntigoAte) return;
  const dia = new Date(Date.parse(p.precoAntigoAte) - 1000).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric" });
  const txt = `Preço válido para assinaturas feitas até ${dia}. A partir de 01/01, o plano passa a custar R$ ${brl(p.mensalNovo)}/mês ou R$ ${brl(p.anualNovo)}/ano.`;
  document.querySelectorAll("[data-aviso-preco]").forEach(e => { e.textContent = txt; e.hidden = false; });
};
fetch(`${WORKER_URL}/precos`).then(r => r.ok ? r.json() : Promise.reject()).then(p => {
  avisoPreco(p);
  precos = { mensal: p.mensal, anual: p.promo ? p.anualAtual : p.anual };
  document.querySelectorAll(".pMensal").forEach(e => { e.textContent = brl(precos.mensal); });
  document.querySelector(".pAnual").textContent = brl(precos.anual);
  const economia = precos.mensal * 12 - precos.anual;
  $("economia").textContent = economia > 0 ? `Você economiza R$ ${brl(economia)} por ano` : "";
}).catch(() => {});

const CRIADA = "Conta criada! Enviamos um link de confirmação para o seu e-mail. Abra o e-mail e toque no link. Não achou? Olhe na caixa de spam ou em promoções. Depois toque em “Já confirmei: entrar”.";
const ERROS = {
  "auth/invalid-credential": "E-mail ou senha incorretos.",
  "auth/email-already-in-use": "Esse e-mail já tem conta. Toque em “Já tenho conta: entrar”.",
  "auth/weak-password": "A senha precisa ter pelo menos 8 caracteres, com letras e números.",
  "auth/invalid-email": "E-mail inválido.",
  "auth/too-many-requests": "Muitas tentativas. Espere alguns minutos.",
};
const erro = e => say(ERROS[e.code] || "Não deu certo. Confira a internet e tente de novo.");

// Passo 1: escolher o plano. Ao escolher, a próxima tela aparece sozinha.
document.querySelectorAll(".escolha").forEach(b => b.onclick = () => {
  plano = b.dataset.plano;
  document.querySelectorAll(".escolha").forEach(x => x.setAttribute("aria-pressed", String(x === b)));
  say("");
  render();
});

// Voltar: troca o plano (a conta continua logada).
document.querySelectorAll("[data-voltar]").forEach(b => b.onclick = () => {
  plano = null;
  say("");
  render();
});

// Passo 2: criar conta ou entrar.
$("login").onsubmit = e => {
  e.preventDefault();
  say("");
  const b = $("entrar");
  ocupar(b, true);
  signInWithEmailAndPassword(auth, $("email").value.trim(), $("senha").value)
    .then(c => {
      if (c.user.emailVerified) return;
      say(`Seu e-mail ainda não foi confirmado. Abra o link que enviamos para ${c.user.email} (veja também o spam) e entre de novo.`);
      sendEmailVerification(c.user).catch(() => {});
    })
    .catch(erro)
    .finally(() => ocupar(b, false));
};
// Domínios comuns: se o digitado estiver a até 2 letras de um deles (gemail.com, gamil.com, gmail.con), bloqueia o cadastro.
const DOMINIOS_COMUNS = ["gmail.com", "hotmail.com", "outlook.com", "outlook.com.br", "icloud.com", "yahoo.com", "yahoo.com.br", "live.com", "msn.com", "uol.com.br", "bol.com.br", "terra.com.br", "ig.com.br"];
function distancia(a, b) {
  let ant = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const atu = [i];
    for (let j = 1; j <= b.length; j++) atu[j] = Math.min(ant[j] + 1, atu[j - 1] + 1, ant[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    ant = atu;
  }
  return ant[b.length];
}
function dominioParecidoComo(email) {
  const dom = email.split("@")[1] || "";
  if (DOMINIOS_COMUNS.includes(dom) || /\.[a-z]{2}$/.test(dom)) return null; // .ar, .bo etc. são domínios reais
  let melhor = null, dist = 9;
  for (const c of DOMINIOS_COMUNS) { const d = distancia(dom, c); if (d < dist) { dist = d; melhor = c; } }
  return dist <= 2 ? melhor : null;
}
$("criar").onclick = () => {
  if (!$("login").reportValidity()) return;
  const sugestao = dominioParecidoComo($("email").value.trim().toLowerCase());
  if (sugestao) return say(`O domínio do e-mail parece errado. Você quis dizer "${sugestao}"? Corrija o e-mail antes de criar a conta.`);
  say("");
  const b = $("criar");
  ocupar(b, true);
  createUserWithEmailAndPassword(auth, $("email").value.trim(), $("senha").value)
    .then(c => sendEmailVerification(c.user))
    .then(() => {
      // Depois de criar, sai o botão Criar conta e fica em destaque o Entrar (com o mesmo e-mail e senha).
      $("criar").hidden = true;
      $("entrar").textContent = "Já confirmei: entrar";
      $("entrar").classList.remove("sec");
      say(CRIADA);
    })
    .catch(erro)
    .finally(() => ocupar(b, false));
};

// Confere o plano em tempo real; o passo 4 aparece sozinho quando o servidor confirma.
onAuthStateChanged(auth, user => {
  stopPlan?.(); stopPlan = null;
  usuario = user?.emailVerified ? user : null;
  ativo = false;
  if (usuario) {
    $("mpEmail").value ||= usuario.email;
    if (new URLSearchParams(location.search).has("pago")) {
      say("Pagamento enviado! O plano é liberado assim que o Mercado Pago confirmar, normalmente em segundos.");
      verificar(false);
    }
    stopPlan = onSnapshot(doc(db, "users", usuario.uid), snap => {
      const until = snap.data()?.paidUntil?.toDate();
      ativo = !!until && until > new Date();
      if (ativo) { say(""); tentouCartao = false; gravarFlag(false); }
      render();
    }, () => say("Não foi possível ler seu plano agora."));
  }
  render();
});

render(); // mostra já o plano pedido pela URL (?plano=), sem esperar o Firebase
// Mostra só a tela do passo atual e atualiza a barra de progresso.
function render() {
  // Quem já tem plano ativo só volta a comprar para trocar pelo anual.
  // Gratuito pula o pagamento: conta (passo 2) e direto para o download (passo 4).
  const gratis = plano === "gratis";
  const escolheu = plano && !(ativo && plano === "mensal");
  const passo = gratis ? (usuario ? 4 : 2) : escolheu ? (usuario ? 3 : 2) : (ativo ? 4 : 1);
  $("pagoMsg").hidden = gratis;
  $("avisoGratis").hidden = !gratis;
  $("avisoTroca").hidden = !(plano === "anual" && ativo);
  $("avisoPix").hidden = plano !== "pix";
  $("sugestaoPix").hidden = !(plano === "mensal" && tentouCartao && !ativo);
  $("mpEmailCampo").hidden = plano !== "mensal"; // só a assinatura no cartão pede login no MP com este e-mail
  for (let n = 1; n <= 4; n++) $(`passo${n}`).hidden = n !== passo;
  $("prog").dataset.step = passo;
  $("progTxt").textContent = `Passo ${passo} de 4`;
  if (plano && !gratis) {
    $("resumoPlano").textContent = NOMES[plano];
    $("resumoValor").textContent = `R$ ${brl(precoDo(plano))}`;
    $("pagarBtn").textContent = `Pagar R$ ${brl(precoDo(plano))} agora`;
  }
  $("contaArea").hidden = !usuario;
  if (passo !== ultimoPasso) window.scrollTo({ top: 0 });
  ultimoPasso = passo;
}

// Passo 3: pagamento no Mercado Pago (mesmos endpoints do site principal).
async function pagar(btn) {
  ocupar(btn, true);
  say("");
  try {
    const [path, body] = plano === "anual" ? ["/anual", {}]
      : plano === "pix" ? ["/mensal-pix", {}]
      : ["/checkout", { payerEmail: $("mpEmail").value.trim(), plano: "mensal" }];
    const res = await fetch(`${WORKER_URL}${path}`, {
      method: "POST",
      headers: { Authorization: await token(), "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    // Só redireciona para o Mercado Pago (produção ou sandbox).
    if (!res.ok || !/^https:\/\/([a-z0-9-]+\.)*(mercadopago\.com(\.br)?|mpago\.la)\//.test(data.url || "")) throw new Error(data.error);
    gravarFlag(plano === "mensal");
    location.href = data.url;
  } catch (e) {
    say(e.message === "email" ? "Confira o e-mail do Mercado Pago." : "Não foi possível abrir o pagamento. Tente de novo.");
    ocupar(btn, false);
  }
}
$("pagarBtn").onclick = () => pagar($("pagarBtn"));
$("irPix").onclick = () => { plano = "pix"; say(""); render(); };
// Voltar do Mercado Pago pelo botão "voltar" do navegador pode reabrir a página da memória: recarrega para ver a sugestão.
addEventListener("pageshow", e => { if (e.persisted && lerFlag()) location.reload(); });

async function verificar(avisar) {
  const btn = $("verificarBtn");
  ocupar(btn, true);
  try {
    const res = await fetch(`${WORKER_URL}/verificar`, { method: "POST", headers: { Authorization: await token() } });
    const data = await res.json().catch(() => ({}));
    if (avisar && !data.ok && res.ok && plano === "mensal") { tentouCartao = true; render(); } // mostra a saída pelo Pix
    if (avisar && !data.ok) say(res.ok
      ? "Ainda não achamos pagamento aprovado nesta conta. Se acabou de pagar, espere alguns minutos e tente de novo."
      : "Não foi possível verificar agora. Tente de novo.");
  } catch {
    if (avisar) say("Não foi possível verificar agora. Tente de novo.");
  }
  ocupar(btn, false);
}
$("verificarBtn").onclick = () => { say(""); verificar(true); };
