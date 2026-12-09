import { useEffect, useState } from "react";
import { chamar } from "./comum";
import "./tres1.css";

// Quem envia indica o cliente que não sabe assinar, quem assina a rogo e as duas testemunhas,
// e manda ao cliente o link e, em outra mensagem, o código.
export default function RogoEnvio({ docId, pessoas, aoSalvar, abrir }) {
  const lista = (pessoas || []).filter((p) => p.objectId);
  const [aberto, setAberto] = useState(!!abrir);
  const [f, setF] = useState({ nome: "", telefone: "", rogado: "", t1: "", t2: "" });
  const [salvo, setSalvo] = useState(false);
  const [codigo, setCodigo] = useState("");
  const [copiado, setCopiado] = useState("");
  const [erro, setErro] = useState("");
  const [ocupado, setOcupado] = useState(false);

  useEffect(() => {
    chamar("rogodono", { docId })
      .then((r) => {
        if (!r?.ativo) return;
        setF({ nome: r.nome, telefone: r.telefone.replace(/^55/, ""), rogado: r.rogado, t1: r.testemunhas[0], t2: r.testemunhas[1] });
        setSalvo(true);
        setAberto(true);
      })
      .catch(() => {});
  }, [docId]);

  if (lista.length < 3) return null;
  const mudar = (k) => (e) => {
    setF((x) => ({ ...x, [k]: e.target.value }));
    setSalvo(false);
    setCodigo("");
  };
  const link = `${window.location.origin}/aceite/${docId}`;
  const copiar = async (texto, qual) => {
    try {
      await navigator.clipboard.writeText(texto);
    } catch {
      // Navegador sem permissão de copiar: o texto fica selecionado no campo para copiar na mão.
      document.getElementById(`t1-rogo-${qual}`)?.select();
    }
    setCopiado(qual);
    setTimeout(() => setCopiado(""), 2500);
  };
  const fazer = async (acao) => {
    setErro("");
    setOcupado(true);
    try {
      await acao();
    } catch (e) {
      setErro(e.message);
    }
    setOcupado(false);
  };
  const salvar = (e) => {
    e.preventDefault();
    fazer(async () => {
      await chamar("rogoconfigurar", {
        docId,
        nome: f.nome,
        telefone: f.telefone,
        rogado: f.rogado,
        testemunhas: [f.t1, f.t2]
      });
      setSalvo(true);
      aoSalvar?.();
    });
  };
  const gerarCodigo = () => fazer(async () => setCodigo((await chamar("rogocodigo", { docId })).codigo));
  const escolha = (k, rotulo) => (
    <label>
      {rotulo}
      <select value={f[k]} onChange={mudar(k)} required>
        <option value="">Escolha</option>
        {lista.map((p) => (
          <option key={p.objectId} value={p.objectId}>
            {p.Name}
          </option>
        ))}
      </select>
    </label>
  );

  return (
    <div className="t1-rogo">
      {!aberto ? (
        <button type="button" className="t1-rogo-cartao" onClick={() => setAberto(true)}>
          <span aria-hidden="true">👂</span>
          <span>
            <b>Tem um cliente que não sabe ler?</b>
            <small>Toque aqui. Ele ouve o documento no celular e concorda; depois assinam por ele e duas testemunhas.</small>
          </span>
        </button>
      ) : (
        <form className="t1-pagina t1-form" onSubmit={salvar}>
          <h2>Cliente que não sabe assinar</h2>
          <p>
            O cliente ouve o documento, tira selfie, fotografa o documento de identidade e grava
            um vídeo dizendo que concorda. Depois assinam a pessoa que assina por ele (a rogo) e
            duas testemunhas.
          </p>
          <label>
            Nome completo do cliente
            <input value={f.nome} onChange={mudar("nome")} required minLength={3} maxLength={120} />
          </label>
          <label>
            Celular do cliente com DDD
            <input value={f.telefone} onChange={mudar("telefone")} inputMode="tel" required placeholder="86 99999-0000" />
          </label>
          {escolha("rogado", "Quem assina a rogo")}
          {escolha("t1", "Testemunha 1")}
          {escolha("t2", "Testemunha 2")}
          {erro && (
            <p className="t1-erro" role="alert">
              {erro}
            </p>
          )}
          {!salvo && (
            <div className="t1-acoes">
              <button className="t1-botao" disabled={ocupado}>
                Salvar
              </button>
            </div>
          )}
          {salvo && (
            <div className="t1-rogo-envio">
              <p>
                <b>1.</b> Copie o link e mande ao cliente, pelo WhatsApp ou como preferir.
              </p>
              <div className="t1-copiar">
                <input id="t1-rogo-link" readOnly value={link} onFocus={(e) => e.target.select()} aria-label="Link para o cliente" />
                <button type="button" className="t1-botao" onClick={() => copiar(link, "link")}>
                  {copiado === "link" ? "Copiado" : "Copiar link"}
                </button>
              </div>
              <p>
                <b>2.</b> Gere o código e mande numa mensagem separada. O cliente digita esse código para abrir o link.
              </p>
              {!codigo ? (
                <button type="button" className="t1-botao" disabled={ocupado} onClick={gerarCodigo}>
                  Gerar código
                </button>
              ) : (
                <>
                  <div className="t1-copiar">
                    <input id="t1-rogo-codigo" readOnly value={codigo} onFocus={(e) => e.target.select()} aria-label="Código para o cliente" className="t1-codigo" />
                    <button type="button" className="t1-botao" onClick={() => copiar(codigo, "codigo")}>
                      {copiado === "codigo" ? "Copiado" : "Copiar código"}
                    </button>
                  </div>
                  <p className="t1-dica">Vale 72 horas. Se gerar outro, este deixa de valer.</p>
                  <button type="button" className="t1-link" disabled={ocupado} onClick={gerarCodigo}>
                    Gerar outro código
                  </button>
                </>
              )}
            </div>
          )}
        </form>
      )}
    </div>
  );
}
