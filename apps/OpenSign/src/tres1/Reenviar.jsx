import { useState } from "react";
import { convidar } from "../constant/Utils";
import { chamar } from "./comum";
import confirmar from "./confirmar";
import "./tres1.css";

// Uma pessoa na janela "Reenviar e-mail": reenviar ou corrigir o e-mail e reenviar.
export default function Reenviar({ doc, pessoa, aoTrocar, aoEnviar }) {
  const [novo, setNovo] = useState(null);
  const [erro, setErro] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const contato = pessoa.signerPtr || {};
  const email = pessoa.email || contato.Email;
  const id = pessoa.signerObjId || contato.objectId;
  const situacao = doc.AuditTrail?.find((a) => a.UserPtr?.objectId === id)?.Activity;
  const editando = novo !== null;

  const enviar = async (e) => {
    e.preventDefault();
    const para = editando ? novo.trim().toLowerCase() : email;
    const mudou = para !== email;
    setErro("");
    if (
      mudou &&
      !(await confirmar({
        titulo: "Mudar o e-mail e reenviar?",
        texto: `O documento vai para ${para}. O link enviado para ${email} deixa de funcionar.`,
        sim: "Sim, reenviar"
      }))
    )
      return;
    setOcupado(true);
    let trocou = false;
    try {
      if (mudou) {
        aoTrocar(id, await chamar("trocaremail", { docId: doc.objectId, contato: id, email: para }));
        trocou = true;
        setNovo(null);
      }
      if ((await convidar(doc.objectId, para)) !== "success") throw new Error("envio");
      aoEnviar(`E-mail enviado para ${para}.`);
    } catch (e) {
      const motivo = e.message === "envio" ? "O e-mail não foi enviado. Tente de novo." : e.message;
      setErro(trocou ? `E-mail alterado, mas não enviado. ${motivo}` : motivo);
      setOcupado(false);
    }
  };

  return (
    <form className="t1-reenviar" onSubmit={enviar}>
      <p>
        <b>{contato.Name || "-"}</b>
        <span className="t1-selo">
          {{ Signed: "Assinou", Viewed: "Abriu" }[situacao] || "Aguardando"}
        </span>
      </p>
      {editando ? (
        <label>
          Novo e-mail
          <input
            type="email"
            required
            autoFocus
            maxLength={254}
            value={novo}
            onChange={(e) => setNovo(e.target.value)}
          />
        </label>
      ) : (
        <p>{email}</p>
      )}
      {erro && (
        <p className="t1-erro" role="alert">
          {erro}
        </p>
      )}
      {situacao !== "Signed" && (
        <div className="t1-acoes">
          <button className="t1-botao" disabled={ocupado}>
            {ocupado ? "Enviando..." : "Reenviar"}
          </button>
          <button
            type="button"
            className="t1-link"
            disabled={ocupado}
            onClick={() => {
              setErro("");
              setNovo(editando ? null : email);
            }}
          >
            {editando ? "Voltar" : "Mudar e-mail"}
          </button>
        </div>
      )}
    </form>
  );
}
