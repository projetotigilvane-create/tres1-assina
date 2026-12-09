import { useState } from "react";
import { chamar } from "./comum";
import "./tres1.css";

// Selfie de quem entrou pelo link do WhatsApp. A foto vai só para o nosso servidor,
// não entra no PDF e não é enviada para nenhum outro serviço.
export const reduzir = (arquivo) =>
  new Promise((ok, falha) => {
    const img = new Image();
    const url = URL.createObjectURL(arquivo);
    img.onload = () => {
      const escala = Math.min(1, 800 / Math.max(img.width, img.height));
      const c = document.createElement("canvas");
      c.width = Math.round(img.width * escala);
      c.height = Math.round(img.height * escala);
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      ok(c.toDataURL("image/jpeg", 0.8));
    };
    img.onerror = () => falha(new Error("Não conseguimos abrir a foto. Tire de novo."));
    img.src = url;
  });

export default function Selfie({ docId, nome, aoTerminar }) {
  const [foto, setFoto] = useState("");
  const [autorizo, setAutorizo] = useState(false);
  const [erro, setErro] = useState("");
  const [ocupado, setOcupado] = useState(false);

  const escolher = async (e) => {
    setErro("");
    const arquivo = e.target.files?.[0];
    e.target.value = "";
    if (!arquivo) return;
    try {
      setFoto(await reduzir(arquivo));
    } catch (x) {
      setErro(x.message);
    }
  };
  const enviar = async (e) => {
    e.preventDefault();
    setErro("");
    setOcupado(true);
    try {
      await chamar("selfie", { docId, imagem: foto, autorizo });
      aoTerminar();
    } catch (x) {
      setErro(x.message);
      setOcupado(false);
    }
  };

  return (
    <form className="t1-pagina t1-selfie" onSubmit={enviar}>
      <h1 id="t1-ciencia">Tire uma selfie</h1>
      <p>
        {nome ? `${nome}, a` : "A"}ntes de assinar, tire uma foto do seu rosto. Ela mostra que
        foi você quem assinou.
      </p>
      {foto ? (
        <img src={foto} alt="Sua selfie" className="t1-selfie-foto" />
      ) : (
        <p className="t1-aviso">Fique num lugar claro, olhe para a câmera e tire sem óculos escuros.</p>
      )}
      <label className="t1-botao t1-selfie-camera">
        {foto ? "Tirar outra foto" : "Abrir a câmera"}
        <input type="file" accept="image/*" capture="user" onChange={escolher} className="t1-escondido" />
      </label>
      {foto && (
        <label className="t1-marcar">
          <input type="checkbox" checked={autorizo} onChange={(e) => setAutorizo(e.target.checked)} required />
          Autorizo guardar esta foto como prova da minha assinatura. Ela fica só no sistema, não aparece
          no documento e só quem me enviou pode ver.
        </label>
      )}
      {erro && (
        <p className="t1-erro" role="alert">
          {erro}
        </p>
      )}
      {foto && (
        <div className="t1-acoes">
          <button className="t1-botao" disabled={ocupado || !autorizo}>
            {ocupado ? "Enviando" : "Usar esta foto e continuar"}
          </button>
        </div>
      )}
    </form>
  );
}
