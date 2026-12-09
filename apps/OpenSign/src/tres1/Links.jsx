import { useState } from "react";
import { chamar } from "./comum";
import RogoEnvio from "./RogoEnvio";
import "./tres1.css";

// Link de cada pessoa: copiar ou abrir o WhatsApp com a mensagem pronta.
// Pelo WhatsApp vão duas mensagens: o link e, separado, o código de 6 números que abre só este documento.
export default function Links({ docId, documento, pessoas }) {
  const [copiado, setCopiado] = useState("");
  const [codigos, setCodigos] = useState({});
  const numeroDe = (p) => {
    const n = String(p.Phone || "").replace(/\D/g, "");
    return /^\d{10,11}$/.test(n) ? `55${n}` : n;
  };
  const abrirWhats = (p, texto) =>
    window.open(`https://wa.me/${numeroDe(p)}?text=${encodeURIComponent(texto)}`, "_blank", "noopener");
  const link = (p) =>
    `${window.location.origin}/login/${btoa(`${docId}/${p.Email}/${p.objectId}`)}`;
  const whatsapp = (p) => {
    // A janela abre já no clique (o navegador bloqueia se esperar); o código vem logo depois.
    abrirWhats(
      p,
      `Olá, ${p.Name}. Você recebeu o documento "${documento}" para ler e assinar: ${link(p)}?whats=1

Vou mandar o código de acesso na próxima mensagem.`
    );
    chamar("enviowhatsapp", { docId, contato: p.objectId }).catch(() => {});
    setCodigos((c) => ({ ...c, [p.objectId]: "..." }));
    chamar("codigowhatsapp", { docId, contato: p.objectId })
      .then((r) => setCodigos((c) => ({ ...c, [p.objectId]: r.codigo })))
      .catch((e) => setCodigos((c) => ({ ...c, [p.objectId]: `erro:${e.message}` })));
  };
  const enviarCodigo = (p) =>
    abrirWhats(p, `Seu código para abrir o documento "${documento}": ${codigos[p.objectId]}
Não passe para ninguém.`);
  const linhas = (pessoas || [])
    .filter((p) => p.Email && p.objectId)
    .map((p) => (
      <div className="t1-envio" key={p.objectId}>
        <span>
          {p.Name}
          <br />
          <small>{[p.Email, p.Phone].filter(Boolean).join(", ")}</small>
        </span>
        <button type="button" className="t1-link" onClick={() => whatsapp(p)}>
          Enviar pelo WhatsApp
        </button>
        {/^\d{6}$/.test(codigos[p.objectId] || "") && (
          <button type="button" className="t1-link" onClick={() => enviarCodigo(p)}>
            Agora envie o código {codigos[p.objectId]}
          </button>
        )}
        {codigos[p.objectId]?.startsWith("erro:") && (
          <small role="alert">{codigos[p.objectId].slice(5)}</small>
        )}
        <button
          type="button"
          className="t1-link"
          onClick={async () => {
            await navigator.clipboard.writeText(link(p));
            setCopiado(p.objectId);
          }}
        >
          {copiado === p.objectId ? "Link copiado" : "Copiar link"}
        </button>
      </div>
    ));
  return (
    <>
      {linhas}
      <RogoEnvio docId={docId} documento={documento} pessoas={pessoas} />
    </>
  );
}
