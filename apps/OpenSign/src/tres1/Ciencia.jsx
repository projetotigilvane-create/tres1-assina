import { useEffect, useState } from "react";
import { chamar } from "./comum";
import Codigo from "./Codigo";
import "./tres1.css";

// Antes de assinar: código confirmado e termos aceitos. O servidor confere os dois de novo.
export default function Ciencia({ docId, aoAceitar }) {
  const [s, setS] = useState();
  const [li, setLi] = useState(false);
  const [enviado, setEnviado] = useState(false);
  const [codigo, setCodigo] = useState("");
  const [erro, setErro] = useState("");
  const [ocupado, setOcupado] = useState(false);

  useEffect(() => {
    chamar("situacaotermos", { docId })
      .then((r) => (r.aceito ? aoAceitar() : setS(r)))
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
      setEnviado(true);
    });
  const aceitar = (e) => {
    e.preventDefault();
    if (s.precisaCodigo && !enviado) return pedirCodigo();
    fazer(async () => {
      await chamar("aceitartermos", { docId, aceito: li, codigo });
      aoAceitar();
    });
  };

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
                <input
                  className="t1-codigo"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={4}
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
        <Codigo />
      </form>
    </div>
  );
}
