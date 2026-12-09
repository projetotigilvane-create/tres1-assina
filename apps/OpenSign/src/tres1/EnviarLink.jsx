import { useState } from "react";
import { chamar } from "./comum";
import "./tres1.css";

// O link de uma pessoa, do jeito que quem envia preferir: copiar, WhatsApp ou e-mail.
// Pelo WhatsApp a pessoa entra com um código de 6 números (mandado em outra mensagem), sem precisar do e-mail.
export default function EnviarLink({ docId, documento, pessoa }) {
  const [copiado, setCopiado] = useState("");
  const [codigo, setCodigo] = useState("");
  const [erro, setErro] = useState("");
  const link = `${window.location.origin}/login/${btoa(`${docId}/${pessoa.email}/${pessoa.contato}`)}`;

  const copiar = async (texto, qual) => {
    try {
      await navigator.clipboard.writeText(texto);
    } catch {
      window.prompt("Copie:", texto);
    }
    setCopiado(qual);
    setTimeout(() => setCopiado(""), 2500);
  };
  const whatsapp = () => {
    // A janela abre no clique (o navegador bloqueia se esperar); o código vem logo depois.
    const texto = `Olá, ${pessoa.nome}. Você recebeu o documento "${documento}" para assinar: ${link}?whats=1\n\nVou mandar o código de acesso na próxima mensagem.`;
    window.open(`https://wa.me/?text=${encodeURIComponent(texto)}`, "_blank", "noopener");
    setErro("");
    setCodigo("...");
    chamar("enviowhatsapp", { docId, contato: pessoa.contato }).catch(() => {});
    chamar("codigowhatsapp", { docId, contato: pessoa.contato })
      .then((r) => setCodigo(r.codigo))
      .catch((e) => {
        setCodigo("");
        setErro(e.message);
      });
  };
  const email = () => {
    const assunto = `Documento para assinar: ${documento}`;
    const corpo = `Olá, ${pessoa.nome}.\n\nVocê recebeu o documento "${documento}" para assinar. Abra este link:\n${link}\n\nAo abrir, chega um código no seu e-mail para entrar.`;
    window.location.href = `mailto:${pessoa.email}?subject=${encodeURIComponent(assunto)}&body=${encodeURIComponent(corpo)}`;
  };

  return (
    <div className="t1-enviar">
      <div className="t1-enviar-botoes">
        <button type="button" className="t1-enviar-b" onClick={() => copiar(link, "link")}>
          🔗 {copiado === "link" ? "Copiado" : "Copiar link"}
        </button>
        <button type="button" className="t1-enviar-b t1-enviar-zap" onClick={whatsapp}>
          💬 WhatsApp
        </button>
        {pessoa.email && (
          <button type="button" className="t1-enviar-b" onClick={email}>
            ✉️ E-mail
          </button>
        )}
      </div>
      {codigo && (
        <div className="t1-enviar-codigo">
          {codigo === "..." ? (
            "Gerando o código"
          ) : (
            <>
              Agora mande o código <b>{codigo}</b> numa segunda mensagem.
              <button type="button" className="t1-link" onClick={() => copiar(codigo, "codigo")}>
                {copiado === "codigo" ? "Copiado" : "Copiar código"}
              </button>
            </>
          )}
        </div>
      )}
      {erro && (
        <small className="t1-erro" role="alert">
          {erro}
        </small>
      )}
    </div>
  );
}
