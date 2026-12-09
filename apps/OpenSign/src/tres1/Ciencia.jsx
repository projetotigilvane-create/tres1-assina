import { useEffect, useState } from "react";
import { chamar } from "./comum";
import { codigoRecente, marcarCodigo } from "./lembrarCodigo";
import Selfie from "./Selfie";
import "./tres1.css";

// Antes de assinar: código confirmado e termos aceitos. O servidor confere os dois de novo.
export default function Ciencia({ docId, aoAceitar }) {
  const [s, setS] = useState();
  const [li, setLi] = useState(false);
  // Se o código foi pedido há pouco (a página recarregou), já mostra o campo dele.
  const [enviado, setEnviado] = useState(() => codigoRecente(`termos:${docId}`));
  const [codigo, setCodigo] = useState("");
  const [erro, setErro] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [selfie, setSelfie] = useState(false);

  // Quem entrou pelo código do WhatsApp tira a selfie depois dos termos.
  const seguir = async () => {
    const r = await chamar("situacaoselfie", { docId });
    if (r.precisa && !r.feita) setSelfie(true);
    else aoAceitar();
  };

  useEffect(() => {
    chamar("situacaotermos", { docId })
      .then((r) => (r.aceito ? seguir().then(() => setS(r)) : setS(r)))
      .catch((e) => setErro(e.message));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [docId]);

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
  const pedirCodigo = () =>
    fazer(async () => {
      await chamar("codigotermos", { docId });
      marcarCodigo(`termos:${docId}`);
      setEnviado(true);
    });
  const aceitar = (e) => {
    e.preventDefault();
    if (s.precisaCodigo && !enviado) return pedirCodigo();
    fazer(async () => {
      await chamar("aceitartermos", { docId, aceito: li, codigo });
      await seguir();
    });
  };

  if (selfie) {
    return (
      <div className="t1-ciencia" role="dialog" aria-modal="true" aria-labelledby="t1-ciencia">
        <Selfie docId={docId} nome={s?.nome} aoTerminar={aoAceitar} />
      </div>
    );
  }
  return (
    <div className="t1-ciencia" role="dialog" aria-modal="true" aria-labelledby="t1-ciencia">
      <form className="t1-pagina" onSubmit={aceitar}>
        <h1 id="t1-ciencia">Antes de assinar</h1>
        {!s && !erro && <p>Carregando</p>}
        {s && (
          <>
            <p>
              {s.nome}, leia e aceite estes termos. Depois você lê o documento e
              assina.
            </p>
            <ol>
              {s.texto.map((x) => (
                <li key={x}>{x}</li>
              ))}
            </ol>
            <label className="t1-marcar">
              <input
                type="checkbox"
                checked={li}
                onChange={(e) => setLi(e.target.checked)}
                required
              />
              Li e aceito os termos
            </label>
            {s.precisaCodigo && enviado && (
              <label>
                Código enviado para {s.email}
                <small>Pode abrir o e-mail e voltar: o código vale por 10 minutos.</small>
                <input
                  className="t1-codigo"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  value={codigo}
                  onChange={(e) => setCodigo(e.target.value.replace(/\D/g, ""))}
                  autoFocus
                  required
                />
              </label>
            )}
          </>
        )}
        {erro && (
          <p className="t1-erro" role="alert">
            {erro}
          </p>
        )}
        {s && (
          <div className="t1-acoes">
            <button className="t1-botao" disabled={ocupado || !li}>
              {s.precisaCodigo && !enviado ? "Receber código" : "Continuar"}
            </button>
            {enviado && (
              <button type="button" className="t1-link" disabled={ocupado} onClick={pedirCodigo}>
                Enviar outro código
              </button>
            )}
          </div>
        )}
      </form>
    </div>
  );
}
