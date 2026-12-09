import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router";
import Parse from "parse";
import Raposinha from "./Raposinha";
import "./tres1.css";

// Caminho fácil para o cliente que não sabe ler: três passos com desenho e a lista dos documentos em andamento.
const PASSOS = [
  ["📄", "Crie o documento", "Em Solicitar assinaturas, coloque quem vai assinar pelo cliente e duas testemunhas (3 pessoas)."],
  ["📱", "Mande o link ao cliente", "Escolha o documento aqui embaixo. Copie o link e o código e mande pelo WhatsApp."],
  ["👂", "O cliente ouve e concorda", "No celular ele ouve o documento, tira a selfie, fotografa o RG e grava um vídeo curto."],
  ["✍️", "Os três assinam", "Quem assina pelo cliente e as testemunhas assinam. Você acompanha tudo no Registro."]
];

export default function NaoSabeLer() {
  const navigate = useNavigate();
  const [docs, setDocs] = useState(null);
  const [erro, setErro] = useState("");

  useEffect(() => {
    const eu = Parse.User.current();
    if (!eu) return;
    const q = new Parse.Query("contracts_Document");
    q.equalTo("CreatedBy", eu);
    q.notEqualTo("IsCompleted", true);
    q.notEqualTo("IsDeclined", true);
    q.notEqualTo("IsArchive", true);
    q.notEqualTo("Type", "Folder");
    q.exists("Placeholders");
    q.exists("SignedUrl");
    q.greaterThan("ExpiryDate", new Date());
    q.include("Signers");
    q.descending("createdAt");
    q.limit(30);
    q.find()
      .then((lista) =>
        setDocs(
          lista.map((d) => {
            const signers = d.get("Signers") || [];
            const assinaram = new Set(
              (d.get("AuditTrail") || []).filter((a) => a.Activity === "Signed").map((a) => a.UserPtr?.objectId)
            );
            return {
              id: d.id,
              nome: d.get("Name"),
              pessoas: signers.map((s) => ({ nome: s.get("Name"), assinou: assinaram.has(s.id) }))
            };
          })
        )
      )
      .catch((e) => setErro(e.message));
  }, []);

  return (
    <div className="t1-pagina t1-nsl">
      <h1>
        <span aria-hidden="true">👂</span> Cliente que não sabe ler
      </h1>
      <p className="t1-nsl-sub">Ele não precisa ler nem assinar. Ele ouve o documento no celular e concorda.</p>
      <Raposinha falar="É fácil! Primeiro crie o documento com três pessoas. Depois escolha o documento aqui embaixo, copie o link e o código e mande ao cliente pelo WhatsApp.">
        É fácil! Já tem o documento com <b>3 pessoas</b>? Toque em <b>Escolher</b> aqui embaixo. Ainda não tem? Toque em{" "}
        <b>Criar documento novo</b>.
      </Raposinha>
      <ol className="t1-nsl-passos">
        {PASSOS.map(([icone, titulo, texto], i) => (
          <li key={titulo}>
            <span className="t1-nsl-icone" aria-hidden="true">{icone}</span>
            <b>
              {i + 1}. {titulo}
            </b>
            <span>{texto}</span>
          </li>
        ))}
      </ol>
      <div className="t1-acoes">
        <button type="button" className="t1-botao" onClick={() => navigate("/form/8mZzFxbG1z")}>
          Criar documento novo
        </button>
      </div>

      <h2>Escolha o documento</h2>
      {erro && (
        <p className="t1-erro" role="alert">
          {erro}
        </p>
      )}
      {!docs && !erro && <p>Carregando</p>}
      {docs?.length === 0 && <p>Nenhum documento em andamento. Crie um documento novo com 3 pessoas.</p>}
      <ul className="t1-nsl-docs">
        {docs?.map((d) => {
          const ok = d.pessoas.length >= 3;
          return (
            <li key={d.id}>
              <div>
                <b>{d.nome}</b>
                <div className="t1-chips">
                  {d.pessoas.map((p, i) => (
                    <span key={i} className={p.assinou ? "t1-chip t1-chip-ok" : "t1-chip t1-chip-falta"}>
                      {p.assinou ? "✅" : "⏳"} {p.nome}
                    </span>
                  ))}
                </div>
                {!ok && <small>Precisa de 3 pessoas: quem assina pelo cliente e duas testemunhas.</small>}
              </div>
              {ok && (
                <Link className="t1-botao" to={`/registro/${d.id}?rogo=1`}>
                  Escolher
                </Link>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
