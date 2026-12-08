import { useState } from "react";
import { chamar } from "./comum";
import "./tres1.css";

// Link de cada pessoa: copiar ou abrir o WhatsApp com a mensagem pronta.
export default function Links({ docId, documento, pessoas }) {
  const [copiado, setCopiado] = useState("");
  const link = (p) =>
    `${window.location.origin}/login/${btoa(`${docId}/${p.Email}/${p.objectId}`)}`;
  const whatsapp = (p) => {
    const n = String(p.Phone || "").replace(/\D/g, "");
    const numero = /^\d{10,11}$/.test(n) ? `55${n}` : n;
    const texto = `Olá, ${p.Name}. Você recebeu o documento "${documento}" para ler e assinar: ${link(p)}`;
    window.open(`https://wa.me/${numero}?text=${encodeURIComponent(texto)}`, "_blank", "noopener");
    chamar("enviowhatsapp", { docId, contato: p.objectId }).catch(() => {});
  };
  return (pessoas || [])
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
}
