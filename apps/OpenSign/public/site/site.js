// Número que recebe os contatos, só dígitos com 55 e DDD. Vazio: o link do WhatsApp não aparece.
const WHATSAPP = "5586988512372";

if (WHATSAPP) {
  const texto = encodeURIComponent("Olá! Quero conhecer o Tres1 Assina.");
  document.querySelectorAll("[data-contato]").forEach((a) => {
    a.href = `https://wa.me/${WHATSAPP}?text=${texto}`;
    a.hidden = false;
  });
}

// Assinatura de exemplo: fica só na tela do visitante.
const papel = document.getElementById("papel");
const quadro = document.getElementById("quadro");
const convite = document.getElementById("convite");
const situacao = document.getElementById("situacao");
const limpar = document.getElementById("limpar");
const inicial = situacao.textContent;
const ctx = quadro.getContext("2d");
let tracos = [];
let atual = null;

function desenhar() {
  const { width, height } = quadro.getBoundingClientRect();
  ctx.clearRect(0, 0, width, height);
  for (const t of tracos) {
    ctx.beginPath();
    t.forEach(([x, y], i) => (i ? ctx.lineTo(x * width, y * height) : ctx.moveTo(x * width, y * height)));
    ctx.stroke();
  }
}

function ajustar() {
  const escala = window.devicePixelRatio || 1;
  quadro.width = quadro.clientWidth * escala;
  quadro.height = quadro.clientHeight * escala;
  ctx.setTransform(escala, 0, 0, escala, 0, 0);
  ctx.lineWidth = 2.6;
  ctx.lineCap = ctx.lineJoin = "round";
  ctx.strokeStyle = "#1a2f7a";
  desenhar();
}

function ponto(e) {
  return [e.offsetX / quadro.clientWidth, e.offsetY / quadro.clientHeight];
}

quadro.addEventListener("pointerdown", (e) => {
  quadro.setPointerCapture(e.pointerId);
  atual = [ponto(e)];
  tracos.push(atual);
  convite.style.display = "none";
});
quadro.addEventListener("pointermove", (e) => {
  if (!atual) return;
  atual.push(ponto(e));
  desenhar();
});
function soltar() {
  if (!atual) return;
  atual = null;
  if (tracos.flat().length < 8) return;
  papel.classList.add("assinado");
  situacao.textContent = `Assinado em ${new Date().toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}. É simples assim.`;
  limpar.hidden = false;
}
quadro.addEventListener("pointerup", soltar);
quadro.addEventListener("pointercancel", soltar);
limpar.addEventListener("click", () => {
  tracos = [];
  desenhar();
  papel.classList.remove("assinado");
  situacao.textContent = inicial;
  convite.style.display = "";
  limpar.hidden = true;
});
new ResizeObserver(ajustar).observe(quadro);

// A raposa acena uma vez, quando aparece na tela.
const video = document.querySelector("video");
if (!matchMedia("(prefers-reduced-motion: reduce)").matches) {
  new IntersectionObserver((itens, obs) => {
    if (!itens[0].isIntersecting) return;
    video.play().catch(() => {});
    obs.disconnect();
  }, { threshold: 0.5 }).observe(video);
}

// Conversa com o servidor do sistema, sem cookie.
const servidor = location.hostname === "localhost" ? "http://localhost:8080/app" : "/api/app";
const chamar = (nome, dados = {}) =>
  fetch(`${servidor}/functions/${nome}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Parse-Application-Id": "opensign" },
    body: JSON.stringify(dados),
  }).then((r) => r.json());
chamar("visita", { pagina: "site" }).catch(() => {});

// Os preços vêm do painel do dono. Se o servidor não responder, a seção não aparece.
const precos = document.getElementById("precos");
const reais = (c) => (c / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
chamar("configpublica")
  .then(({ result }) => {
    document.getElementById("planos").replaceChildren(
      ...result.planos.map((p) => {
        const tr = document.createElement("tr");
        const valores = p.sobConsulta
          ? [p.nome, "Sob medida", "Sob consulta", "Sob consulta"]
          : [p.nome, p.total ? `${p.documentos} no total` : p.documentos, p.preco ? reais(p.preco) : "R$ 0", p.preco ? reais(p.preco * 10) : "R$ 0"];
        tr.append(...valores.map((v) => Object.assign(document.createElement("td"), { textContent: v })));
        return tr;
      })
    );
  })
  .catch(() => {
    precos.hidden = true;
    document.querySelector('a[href="#precos"]').hidden = true;
  });
