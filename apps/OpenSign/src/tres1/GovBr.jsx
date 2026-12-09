import { useEffect, useState } from "react";
import Parse from "parse";
import { fetchUrl } from "../constant/Utils";
import "./tres1.css";

// "Assinar com gov.br": baixa o PDF, assina no site do governo e devolve o arquivo assinado.
// O servidor confere que é o mesmo documento e que a assinatura é do gov.br ou ICP-Brasil.
const ASSINADOR = "https://assinador.iti.br";
const lembrar = (docId) => `t1-govbr:${docId}`;
const lido = (docId) => {
  try {
    return sessionStorage.getItem(lembrar(docId)) === "1";
  } catch {
    return false;
  }
};
const guardar = (docId, sim) => {
  try {
    if (sim) sessionStorage.setItem(lembrar(docId), "1");
    else sessionStorage.removeItem(lembrar(docId));
  } catch {
    /* navegador em modo restrito */
  }
};
const emBase64 = (arquivo) =>
  new Promise((ok, falha) => {
    const r = new FileReader();
    r.onload = () => ok(String(r.result).split(",").pop());
    r.onerror = () => falha(new Error("Não conseguimos ler o arquivo."));
    r.readAsDataURL(arquivo);
  });

export default function GovBr({ docId, contactId, pdfUrl, nome, aoAssinar }) {
  // Voltou do site do governo e a página recarregou: o painel reabre onde estava.
  const [aberto, setAberto] = useState(() => lido(docId));
  const [baixou, setBaixou] = useState(() => lido(docId));
  const [arquivo, setArquivo] = useState(null);
  const [erro, setErro] = useState("");
  const [ocupado, setOcupado] = useState(false);

  useEffect(() => {
    if (!aberto) return;
    const fechar = (e) => e.key === "Escape" && !ocupado && setAberto(false);
    window.addEventListener("keydown", fechar);
    return () => window.removeEventListener("keydown", fechar);
  }, [aberto, ocupado]);

  const abrir = () => {
    setErro("");
    setAberto(true);
  };
  const fechar = () => {
    guardar(docId, false);
    setAberto(false);
  };
  const baixar = async () => {
    await fetchUrl(pdfUrl, `${(nome || "documento").slice(0, 80)}.pdf`);
    guardar(docId, true);
    setBaixou(true);
  };
  const enviar = async (e) => {
    e.preventDefault();
    if (!arquivo) return;
    setErro("");
    if (arquivo.size > 18 * 1024 * 1024) {
      setErro("O arquivo passa de 18 MB. Envie o PDF que o gov.br devolveu, sem outras mudanças.");
      return;
    }
    setOcupado(true);
    try {
      const r = await Parse.Cloud.run("assinargovbr", {
        docId,
        userId: contactId,
        arquivo: await emBase64(arquivo)
      });
      if (r?.status !== "success") throw new Error("Não conseguimos concluir. Tente de novo.");
      guardar(docId, false);
      await aoAssinar(r.data);
    } catch (falha) {
      setErro(falha.message || "Não conseguimos concluir. Tente de novo.");
      setOcupado(false);
    }
  };

  return (
    <>
      <button type="button" className="t1-link t1-govbr-abrir" onClick={abrir}>
        Assinar com gov.br
      </button>
      {aberto && (
        <div className="t1-ciencia" role="dialog" aria-modal="true" aria-labelledby="t1-govbr">
          <form className="t1-pagina t1-govbr" onSubmit={enviar}>
            <h1 id="t1-govbr">Assinar com gov.br</h1>
            <p>
              Você assina no site do governo com a sua conta gov.br (nível prata ou ouro) e
              envia o arquivo assinado aqui. Leva uns 2 minutos.
            </p>
            <ol>
              <li>
                <b>Baixe o documento.</b>
                <button type="button" className="t1-botao" onClick={baixar}>
                  {baixou ? "Baixar de novo" : "Baixar o documento"}
                </button>
              </li>
              <li>
                <b>Assine no site do governo.</b> Entre com sua conta gov.br, escolha o PDF que
                você baixou e confirme com o código que o gov.br mandar.
                <a className="t1-botao t1-botao-claro" href={ASSINADOR} target="_blank" rel="noopener noreferrer">
                  Abrir o assinador do gov.br
                </a>
              </li>
              <li>
                <b>Envie o PDF assinado.</b> Use o arquivo que o gov.br devolveu, sem abrir em
                outro programa. Ele tem seu nome e CPF e vai junto com o documento final para
                quem participa da assinatura.
                <label>
                  PDF assinado no gov.br
                  <input
                    type="file"
                    accept="application/pdf,.pdf"
                    onChange={(e) => {
                      setErro("");
                      setArquivo(e.target.files?.[0] || null);
                    }}
                  />
                </label>
              </li>
            </ol>
            {erro && (
              <p className="t1-erro" role="alert">
                {erro}
              </p>
            )}
            <div className="t1-acoes">
              <button className="t1-botao" disabled={!arquivo || ocupado}>
                {ocupado ? "Conferindo a assinatura" : "Enviar o PDF assinado"}
              </button>
              <button type="button" className="t1-link" onClick={fechar} disabled={ocupado}>
                Voltar
              </button>
            </div>
          </form>
        </div>
      )}
    </>
  );
}
