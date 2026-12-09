import { useEffect, useState } from "react";
import { useParams, useSearchParams } from "react-router";
import { chamar, dataHora, duracao } from "./comum";
import RogoEnvio from "./RogoEnvio";
import Raposinha from "./Raposinha";
import EnviarLink from "./EnviarLink";
import "./tres1.css";

// Tudo o que aconteceu com um documento, com o cronômetro de cada pessoa.
export default function Registro() {
  const { id } = useParams();
  const [busca] = useSearchParams();
  const [r, setR] = useState();
  const [erro, setErro] = useState("");
  const [agora, setAgora] = useState(Date.now());
  const [foto, setFoto] = useState(null);
  const [rogo, setRogo] = useState(null);
  useEffect(() => {
    chamar("rogodono", { docId: id }).then(setRogo).catch(() => {});
  }, [id, r?.linhas?.length]);
  const verProva = async (tipo, rotulo) => {
    try {
      const p = await chamar("rogodono", { docId: id, tipo });
      setFoto({ imagem: p.dados, nome: `${rogo.nome} (${rotulo})`, video: tipo === "video" });
    } catch (e) {
      setErro(e.message);
    }
  };
  const verSelfie = async (p) => {
    try {
      const f = await chamar("verselfie", { docId: id, contato: p.contato });
      setFoto({ ...f, nome: p.nome });
    } catch (e) {
      setErro(e.message);
    }
  };

  useEffect(() => {
    const ler = () =>
      chamar("trilha", { docId: id })
        .then(setR)
        .catch((e) => setErro(e.message));
    ler();
    const relogio = setInterval(() => setAgora(Date.now()), 1000);
    const atualizar = setInterval(ler, 20000);
    return () => {
      clearInterval(relogio);
      clearInterval(atualizar);
    };
  }, [id]);

  if (!r) return <div className="t1-pagina">{erro || "Carregando"}</div>;
  const tempo = (p, fim) => {
    if (!p.enviado) return "Ainda não enviado";
    return fim
      ? `${duracao(p.enviado, fim)} depois do envio`
      : `Aguardando há ${duracao(p.enviado, agora)}`;
  };
  return (
    <div className="t1-pagina">
      <h1>{r.nome}</h1>
      {!r.intacta && (
        <p className="t1-erro" role="alert">
          Atenção: este registro não passou na conferência.
        </p>
      )}
      <Raposinha
        key={r.pessoas.every((p) => p.assinado) ? "fim" : "falta"}
        falar={
          r.pessoas.every((p) => p.assinado)
            ? "Pronto! Todos assinaram. O documento está concluído."
            : "Verde é quem já assinou. Laranja é quem falta. Para mandar o link de novo, escolha: copiar o link, WhatsApp ou e-mail."
        }
      >
        {r.pessoas.every((p) => p.assinado) ? (
          <>
            <b>Pronto! 🎉</b> Todos assinaram. O documento está concluído.
          </>
        ) : (
          <>
            <b>✅ Verde</b> é quem já assinou. <b>⏳ Laranja</b> é quem falta. Para mandar o link de novo, escolha:{" "}
            <b>🔗 Copiar link</b>, <b>💬 WhatsApp</b> ou <b>✉️ E-mail</b>.
          </>
        )}
      </Raposinha>
      <Situacao pessoas={r.pessoas} />
      <Tabela
        nomes={["Pessoa", "Situação", "Enviado em", "Abriu", "Assinou"]}
        linhas={r.pessoas.map((p) => [
          <span key="p">
            {p.nome}
            <br />
            <small>{p.email}</small>
            {p.selfie && (
              <>
                <br />
                <button type="button" className="t1-link" onClick={() => verSelfie(p)}>
                  Ver selfie
                </button>
              </>
            )}
          </span>,
          p.assinado ? (
            <span key="s" className="t1-chip t1-chip-ok">✅ Assinou</span>
          ) : (
            <span key="s" className="t1-situacao">
              <span className="t1-chip t1-chip-falta">⏳ Falta assinar</span>
              {p.email && p.contato && <EnviarLink docId={id} documento={r.nome} pessoa={p} />}
            </span>
          ),
          dataHora(p.enviado),
          tempo(p, p.aberto),
          tempo(p, p.assinado)
        ])}
      />
      {rogo && !rogo.aceite && (
        <RogoEnvio
          key={rogo.ativo ? "ativo" : "novo"}
          docId={id}
          documento={r.nome}
          pessoas={r.pessoas.map((p) => ({ objectId: p.contato, Name: p.nome }))}
          abrir={busca.get("rogo") === "1"}
          aoSalvar={() => chamar("rogodono", { docId: id }).then(setRogo)}
        />
      )}
      {rogo?.ativo && (
        <section className="t1-rogo">
          <h2>Cliente que não sabe assinar: {rogo.nome}</h2>
          <p>
            Assina a rogo: {rogo.nomes.rogado}. Testemunhas: {rogo.nomes.testemunhas.join(" e ")}.
          </p>
          <p>
            {rogo.aceite
              ? `Concordou em ${dataHora(rogo.aceite)}.`
              : "Ainda não confirmou pelo celular. Ninguém assina antes disso."}
          </p>
          <p className="t1-enviar-botoes">
            {[
              ["selfie", "📸 Ver selfie"],
              ["docfrente", "🪪 Ver documento (frente)"],
              ["docverso", "🪪 Ver documento (verso)"],
              ["video", "🎥 Ver vídeo"]
            ]
              .filter(([t]) => rogo.provas[t])
              .map(([t, rotulo]) => (
                <button key={t} type="button" className="t1-enviar-b" onClick={() => verProva(t, rotulo)}>
                  {rotulo}
                </button>
              ))}
          </p>
          <ProximasAssinaturas docId={id} documento={r.nome} rogo={rogo} pessoas={r.pessoas} />
        </section>
      )}
      {foto && (
        <figure className="t1-selfie">
          {foto.video ? (
            <video src={foto.imagem} controls playsInline className="t1-aceite-video" />
          ) : foto.imagem ? (
            <img src={foto.imagem} alt={`Foto de ${foto.nome}`} className="t1-selfie-foto" />
          ) : (
            <p>Selfie não encontrada.</p>
          )}
          <button type="button" className="t1-link" onClick={() => setFoto(null)}>
            Fechar: {foto.nome}
          </button>
        </figure>
      )}
      {erro && (
        <p className="t1-erro" role="alert">
          {erro}
        </p>
      )}
      <h2>Tudo o que aconteceu</h2>
      <Tabela
        nomes={["Data e hora", "O que aconteceu", "Quem", "IP"]}
        linhas={r.linhas.map((l) => [
          dataHora(l.em),
          <span key="e">
            {l.evento}
            <br />
            <small>{l.detalhe}</small>
          </span>,
          <span key="q">
            {l.nome}
            <br />
            <small>{l.email}</small>
          </span>,
          <span key="i" className="t1-ip">{l.ip}</span>
        ])}
      />
    </div>
  );
}

// Resumo no topo: quantos já assinaram e quem falta.
function Situacao({ pessoas }) {
  const feitas = pessoas.filter((p) => p.assinado).length;
  const todas = pessoas.length;
  return (
    <div className={feitas === todas ? "t1-placar t1-placar-ok" : "t1-placar"}>
      <b>{feitas === todas ? "✅ Todos assinaram" : `${feitas} de ${todas} já assinaram`}</b>
      <div className="t1-chips">
        {pessoas.map((p) => (
          <span key={p.contato || p.nome} className={p.assinado ? "t1-chip t1-chip-ok" : "t1-chip t1-chip-falta"}>
            {p.assinado ? "✅" : "⏳"} {p.nome}
          </span>
        ))}
      </div>
    </div>
  );
}

// Depois do aceite do cliente: quem assina a rogo e as testemunhas, cada um com o seu link.
function ProximasAssinaturas({ docId, documento, rogo, pessoas }) {
  const papeis = [
    [rogo.rogado, "Assina a rogo (pelo cliente)"],
    [rogo.testemunhas?.[0], "Testemunha 1"],
    [rogo.testemunhas?.[1], "Testemunha 2"]
  ];
  const lista = papeis
    .map(([contato, papel]) => ({ papel, p: pessoas.find((x) => x.contato === contato) }))
    .filter((x) => x.p);
  if (!rogo.aceite) {
    return (
      <p className="t1-dica">
        Quando o cliente tocar em Concordo, aparecem aqui os links de quem assina a rogo e das duas testemunhas.
      </p>
    );
  }
  const faltam = lista.filter((x) => !x.p.assinado);
  if (!faltam.length) return <p>Todos já assinaram. O documento está concluído.</p>;
  return (
    <div className="t1-rogo-envio">
      <h3>Agora faltam estas assinaturas</h3>
      <p>
        Cada pessoa já recebeu o convite por e-mail. Se preferir, mande de novo do jeito que quiser: copiar o
        link, WhatsApp ou e-mail.
      </p>
      {lista.map((x) => (
        <div className="t1-envio" key={x.p.contato}>
          <span>
            <b>{x.papel}</b>
            <br />
            {x.p.nome} <small>{x.p.email}</small>
          </span>
          {x.p.assinado ? (
            <span>Já assinou</span>
          ) : (
            <EnviarLink docId={docId} documento={documento} pessoa={x.p} />
          )}
        </div>
      ))}
    </div>
  );
}

function Tabela({ nomes, linhas }) {
  return (
    <div className="t1-rolagem">
      <table className="t1-tabela">
        <thead>
          <tr>
            {nomes.map((n) => (
              <th key={n}>{n}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {linhas.map((l, i) => (
            <tr key={i}>
              {l.map((c, j) => (
                <td key={j} data-nome={nomes[j]}>
                  {c}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
