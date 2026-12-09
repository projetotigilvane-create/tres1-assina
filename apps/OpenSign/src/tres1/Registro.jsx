import { useEffect, useState } from "react";
import { useParams } from "react-router";
import { chamar, dataHora, duracao } from "./comum";
import "./tres1.css";

// Tudo o que aconteceu com um documento, com o cronômetro de cada pessoa.
export default function Registro() {
  const { id } = useParams();
  const [r, setR] = useState();
  const [erro, setErro] = useState("");
  const [agora, setAgora] = useState(Date.now());
  const [foto, setFoto] = useState(null);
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
      <Tabela
        nomes={["Pessoa", "Enviado em", "Abriu", "Assinou"]}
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
          dataHora(p.enviado),
          tempo(p, p.aberto),
          tempo(p, p.assinado)
        ])}
      />
      {foto && (
        <figure className="t1-selfie">
          {foto.imagem ? (
            <img src={foto.imagem} alt={`Selfie de ${foto.nome}`} className="t1-selfie-foto" />
          ) : (
            <p>Selfie não encontrada.</p>
          )}
          <button type="button" className="t1-link" onClick={() => setFoto(null)}>
            Fechar a selfie de {foto.nome}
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
