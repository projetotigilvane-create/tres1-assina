import { useEffect, useState } from "react";
import { chamar } from "./comum";
import "./tres1.css";

// Quem envia indica o cliente que não sabe assinar, quem assina a rogo e as duas testemunhas,
// e manda ao cliente o link e, em outra mensagem, o código.
export default function RogoEnvio({ docId, documento, pessoas, aoSalvar }) {
  const lista = (pessoas || []).filter((p) => p.objectId);
  const [aberto, setAberto] = useState(false);
  const [f, setF] = useState({ nome: "", telefone: "", rogado: "", t1: "", t2: "" });
  const [salvo, setSalvo] = useState(false);
  const [codigo, setCodigo] = useState("");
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
  const abrirWhats = (texto) =>
    window.open(`https://wa.me/55${f.telefone.replace(/\D/g, "")}?text=${encodeURIComponent(texto)}`, "_blank", "noopener");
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
  const enviarLink = () => {
    // A janela abre no clique; o código vem logo depois.
    abrirWhats(
      `Olá, ${f.nome}. Você recebeu o documento "${documento}". Abra este link: ${window.location.origin}/aceite/${docId}\n\nNo celular você vai ouvir o documento, tirar uma foto do rosto e do seu documento e gravar um vídeo curto. Vou mandar o código na próxima mensagem.`
    );
    fazer(async () => setCodigo((await chamar("rogocodigo", { docId })).codigo));
  };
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
        <button type="button" className="t1-link" onClick={() => setAberto(true)}>
          Tem um cliente que não sabe assinar? (assinatura a rogo)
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
          <div className="t1-acoes">
            {!salvo && (
              <button className="t1-botao" disabled={ocupado}>
                Salvar
              </button>
            )}
            {salvo && (
              <button type="button" className="t1-botao" disabled={ocupado} onClick={enviarLink}>
                Enviar link ao cliente pelo WhatsApp
              </button>
            )}
            {codigo && (
              <button
                type="button"
                className="t1-link"
                onClick={() => abrirWhats(`Seu código para abrir o documento "${documento}": ${codigo}\nNão passe para ninguém.`)}
              >
                Agora envie o código {codigo}
              </button>
            )}
          </div>
        </form>
      )}
    </div>
  );
}
