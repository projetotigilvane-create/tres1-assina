import { useState } from "react";
import { useNavigate } from "react-router";
import Parse from "parse";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { MODELOS, DATA_EXTENSO } from "./dadosModelos";
import Raposinha from "./Raposinha";
import { randomId, color, generatePdfName, getSecureUrl } from "../constant/Utils";
import { SaveFileSize } from "../constant/saveFileSize";
import { templateCls } from "../constant/const";
import "./tres1.css";

// A4 em pontos; a origem do pdf-lib é embaixo, a do OpenSign é em cima.
const LARG = 595.28;
const ALT = 841.89;
const MARGEM = 64;
const LARG_TEXTO = LARG - MARGEM * 2;
const ASSIN_L = 200; // largura do campo de assinatura
const ASSIN_A = 52;

// Só caracteres que a fonte padrão do PDF conhece.
const limpo = (t) =>
  String(t ?? "")
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, "-")
    .replace(/[^\x09\x0A\x0D\x20-\x7E\xA0-\xFF]/g, "");

function quebrar(texto, fonte, tamanho, largura) {
  const linhas = [];
  for (const bloco of limpo(texto).split("\n")) {
    let atual = "";
    for (const palavra of bloco.split(/\s+/).filter(Boolean)) {
      const tentativa = atual ? `${atual} ${palavra}` : palavra;
      if (fonte.widthOfTextAtSize(tentativa, tamanho) <= largura) atual = tentativa;
      else {
        if (atual) linhas.push(atual);
        atual = palavra;
      }
    }
    linhas.push(atual);
  }
  return linhas;
}

// Gera o PDF e devolve também onde fica cada assinatura (página e posição, medidas a partir do topo).
export async function gerarPdf(modelo, f, opcoes) {
  const pdf = await PDFDocument.create();
  const normal = await pdf.embedFont(StandardFonts.Helvetica);
  const negrito = await pdf.embedFont(StandardFonts.HelveticaBold);
  let pagina = pdf.addPage([LARG, ALT]);
  let y = ALT - MARGEM; // de baixo para cima
  const nova = () => {
    pagina = pdf.addPage([LARG, ALT]);
    y = ALT - MARGEM;
  };
  const escrever = (texto, { fonte = normal, tamanho = 11.5, centro = false, direita = false, antes = 0, depois = 10 } = {}) => {
    y -= antes;
    for (const linha of quebrar(texto, fonte, tamanho, LARG_TEXTO)) {
      if (y < MARGEM + tamanho) nova();
      const w = fonte.widthOfTextAtSize(linha, tamanho);
      const x = centro ? (LARG - w) / 2 : direita ? LARG - MARGEM - w : MARGEM;
      pagina.drawText(linha, { x, y: y - tamanho, size: tamanho, font: fonte, color: rgb(0.1, 0.1, 0.12) });
      y -= tamanho * 1.5;
    }
    y -= depois;
  };

  const [titulo, ...corpo] = modelo.texto(f);
  escrever(titulo, { fonte: negrito, tamanho: 14, centro: true, depois: 18 });
  corpo.forEach((p) => escrever(p));
  escrever(`${(f.cidade || "").trim() || "____________________"}, ${DATA_EXTENSO()}.`, { direita: true, antes: 8, depois: 30 });

  // Quem assina
  let quem = modelo.assinaturas(f);
  if (opcoes.rogo) {
    const cliente = (quem[0]?.nome || "").trim() || "____________________";
    quem = [{ papel: `A rogo de ${cliente}, que declara não saber ler nem assinar`, nome: "" }, ...quem.slice(1)];
  }
  if (opcoes.rogo || opcoes.testemunhas) {
    quem = [...quem, { papel: "Testemunha 1", nome: "", doc: true }, { papel: "Testemunha 2", nome: "", doc: true }];
  }

  const lugares = [];
  const COL = [MARGEM, LARG / 2 + 10];
  const BLOCO = ASSIN_A + 58;
  for (let i = 0; i < quem.length; i += 2) {
    if (y - BLOCO < MARGEM) nova();
    quem.slice(i, i + 2).forEach((q, j) => {
      const x = COL[j];
      const linhaY = y - ASSIN_A - 4;
      pagina.drawLine({ start: { x, y: linhaY }, end: { x: x + ASSIN_L, y: linhaY }, thickness: 0.8, color: rgb(0.2, 0.2, 0.25) });
      let ty = linhaY - 12;
      for (const linha of quebrar(q.papel, negrito, 9, ASSIN_L).slice(0, 2)) {
        pagina.drawText(linha, { x, y: ty, size: 9, font: negrito });
        ty -= 11;
      }
      const extra = q.nome?.trim() ? limpo(q.nome.trim()) : q.doc ? "Nome e CPF:" : "";
      if (extra) pagina.drawText(quebrar(extra, normal, 9, ASSIN_L)[0], { x, y: ty, size: 9, font: normal });
      lugares.push({ papel: q.papel, pagina: pdf.getPageCount(), x, topo: ALT - (y - 2) });
    });
    y -= BLOCO;
  }
  return { bytes: await pdf.save({ useObjectStreams: false }), lugares, papeis: quem.map((q) => q.papel) };
}

const ROTULO_PAPEL = (p) => (p.length > 40 ? "Assina a rogo" : p);

export default function ModelosProntos() {
  const navigate = useNavigate();
  const [escolhido, setEscolhido] = useState(null);
  const [f, setF] = useState({});
  const [opcoes, setOpcoes] = useState({ testemunhas: false, rogo: false });
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState("");

  const escolher = (m) => {
    setEscolhido(m);
    setF(Object.fromEntries(m.campos.filter((c) => c.padrao).map((c) => [c.k, c.padrao])));
    setOpcoes({ testemunhas: false, rogo: false });
    setErro("");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const verPdf = async () => {
    const { bytes } = await gerarPdf(escolhido, f, opcoes);
    window.open(URL.createObjectURL(new Blob([bytes], { type: "application/pdf" })), "_blank", "noopener");
  };

  const criar = async (e) => {
    e.preventDefault();
    setOcupado(true);
    setErro("");
    try {
      const { bytes, lugares, papeis } = await gerarPdf(escolhido, f, opcoes);
      const arquivo = new Parse.File(`${generatePdfName(16)}.pdf`, [...bytes], "application/pdf");
      const salvo = await arquivo.save();
      const url = (await getSecureUrl(salvo.url()))?.url;
      if (!url) throw new Error("Não consegui guardar o PDF. Tente de novo.");
      const ext = JSON.parse(localStorage.getItem("Extand_Class") || "[]")[0];
      SaveFileSize(bytes.byteLength, url, localStorage.getItem("TenantId"), ext?.UserId?.objectId);

      const placeholders = papeis.map((papel, i) => {
        const l = lugares[i];
        const Id = randomId();
        return {
          Id,
          Role: ROTULO_PAPEL(papel),
          blockColor: color[i % color.length],
          signerPtr: {},
          signerObjId: "",
          placeHolder: [
            {
              pageNumber: l.pagina,
              pos: [
                {
                  key: randomId(),
                  type: "signature",
                  xPosition: l.x,
                  yPosition: l.topo,
                  Width: ASSIN_L,
                  Height: ASSIN_A,
                  scale: 1,
                  zIndex: i + 1,
                  options: { name: `signature-${randomId(6)}-1`, status: "required" }
                }
              ]
            }
          ]
        };
      });

      const t = new Parse.Object(templateCls);
      const titulo = (f.onome || f.cliente || f.destinatario || f.recebedor || "").trim();
      t.set("Name", `${escolhido.titulo}${titulo ? ` - ${titulo}` : ""}`.slice(0, 200));
      t.set("Description", escolhido.descricao);
      t.set("Note", "Por favor, leia e assine este documento");
      t.set("URL", url);
      t.set("SendinOrder", false);
      t.set("SendInOrderStrict", false);
      t.set("AutomaticReminders", false);
      t.set("RemindOnceInEvery", 5);
      t.set("IsTourEnabled", false);
      t.set("TimeToCompleteDays", 15);
      t.set("AllowModifications", false);
      t.set("IsEnableOTP", false);
      t.set("NotifyOnSignatures", true);
      t.set("Placeholders", placeholders);
      t.set("Signers", []);
      t.set("CreatedBy", Parse.User.createWithoutData(Parse.User.current().id));
      if (ext?.objectId) t.set("ExtUserPtr", { __type: "Pointer", className: "contracts_Users", objectId: ext.objectId });
      const novo = await t.save();
      navigate(`/template/${novo.id}`);
    } catch (x) {
      setErro(x.message || "Algo deu errado. Tente de novo.");
    }
    setOcupado(false);
  };

  if (!escolhido) {
    return (
      <div className="t1-pagina t1-nsl">
        <h1>
          <span aria-hidden="true">📚</span> Modelos prontos
        </h1>
        <p className="t1-nsl-sub">Escolha um modelo, preencha o que souber e pronto: o documento já sai com os lugares de assinatura.</p>
        <Raposinha chave="modelos-prontos" falar="Escolha um modelo. Depois preencha o que souber. O que ficar vazio sai como linha em branco para completar depois.">
          📚 Escolha um modelo. Preencha o que souber: o que ficar vazio sai como <b>linha em branco</b> para completar depois.
        </Raposinha>
        <ul className="t1-galeria">
          {MODELOS.map((m) => (
            <li key={m.id}>
              <button type="button" onClick={() => escolher(m)}>
                <span className="t1-galeria-icone" aria-hidden="true">{m.icone}</span>
                <b>{m.titulo}</b>
                <span>{m.descricao}</span>
                <span className="t1-galeria-usar">Usar este modelo</span>
              </button>
            </li>
          ))}
        </ul>
        <p className="t1-dica">Os textos são modelos de partida. Revise antes de mandar assinar.</p>
      </div>
    );
  }

  return (
    <div className="t1-pagina t1-nsl">
      <button type="button" className="t1-link" onClick={() => setEscolhido(null)}>
        ← Voltar aos modelos
      </button>
      <h1>
        <span aria-hidden="true">{escolhido.icone}</span> {escolhido.titulo}
      </h1>
      <Raposinha pequena falar="Preencha o que souber. Depois toque em Ver como fica, ou em Criar modelo.">
        ✏️ Preencha o que souber. Toque em <b>Ver como fica</b> para conferir o PDF. Depois, <b>Criar modelo</b>.
      </Raposinha>
      <form className="t1-form t1-modelo-form" onSubmit={criar}>
        {escolhido.campos.map((c) => (
          <label key={c.k} className={c.grande ? "t1-campo-grande" : undefined}>
            {c.rotulo}
            {c.grande ? (
              <textarea rows={6} value={f[c.k] || ""} onChange={(e) => setF({ ...f, [c.k]: e.target.value })} maxLength={4000} />
            ) : (
              <input value={f[c.k] || ""} onChange={(e) => setF({ ...f, [c.k]: e.target.value })} maxLength={300} />
            )}
          </label>
        ))}
        <fieldset className="t1-opcoes">
          <legend>Quem mais assina</legend>
          <label className="t1-marcar">
            <input
              type="checkbox"
              checked={opcoes.testemunhas || opcoes.rogo}
              disabled={opcoes.rogo}
              onChange={(e) => setOpcoes({ ...opcoes, testemunhas: e.target.checked })}
            />
            Com duas testemunhas
          </label>
          <label className="t1-marcar">
            <input type="checkbox" checked={opcoes.rogo} onChange={(e) => setOpcoes({ ...opcoes, rogo: e.target.checked })} />
            👂 Cliente que não sabe ler (alguém assina por ele, a rogo, com duas testemunhas)
          </label>
        </fieldset>
        {erro && (
          <p className="t1-erro" role="alert">
            {erro}
          </p>
        )}
        <div className="t1-acoes">
          <button type="button" className="t1-botao t1-botao-claro" onClick={verPdf} disabled={ocupado}>
            👀 Ver como fica
          </button>
          <button className="t1-botao" disabled={ocupado}>
            {ocupado ? "Criando…" : "Criar modelo"}
          </button>
        </div>
      </form>
    </div>
  );
}
