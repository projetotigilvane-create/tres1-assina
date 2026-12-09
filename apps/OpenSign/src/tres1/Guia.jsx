import { useEffect, useState } from "react";
import Apontador, { campoNaTela } from "./Apontador";
import "./tres1.css";

const preenchido = ({ type, options = {} }) => {
  const valor = options.response || options.defaultValue;
  if (type === "checkbox")
    return (valor?.length || 0) >= (Number(options.validation?.minRequiredCount) || 0);
  return Boolean(valor) || (options.status || "required") !== "required";
};

const lista = (lugares) =>
  (lugares || [])
    .flatMap((p) => p.pos.map((w) => ({ ...w, pageNumber: p.pageNumber })))
    .filter((w) => !w.options?.isReadOnly)
    .sort((a, b) => a.pageNumber - b.pageNumber || a.yPosition - b.yPosition);

export const faltam = (lugares) => lista(lugares).filter((w) => !preenchido(w));

// Leva a pessoa a cada lugar marcado por quem enviou, na ordem das páginas.
export default function Guia({ lugares, irPagina, abrir, concluir, children }) {
  const campos = lista(lugares);
  const vazios = faltam(lugares);
  const feitos = campos.length - vazios.length;
  const proximo = vazios[0];
  const [naTela, setNaTela] = useState(false);

  const levar = () => {
    irPagina(proximo.pageNumber);
    let tentativas = 40; // a página pode demorar a desenhar
    const rolar = () => {
      const campo = campoNaTela(proximo);
      if (campo) {
        const calmo = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        campo.scrollIntoView({ block: "center", inline: "nearest", behavior: calmo ? "auto" : "smooth" });
      } else if (tentativas--) setTimeout(rolar, 100);
    };
    setTimeout(rolar, 50);
  };
  // Depois do primeiro, já mostra o seguinte sem precisar pedir.
  useEffect(() => {
    if (feitos && proximo) levar();
  }, [proximo?.key]);

  const rotulo = !proximo
    ? "Concluir e assinar"
    : !naTela
      ? feitos ? "Ir para o próximo" : "Mostrar onde assinar"
      : proximo.type === "signature" ? "Assinar aqui" : "Preencher aqui";
  return (
    <>
      {proximo && <Apontador lugar={proximo} aoVer={setNaTela} />}
      <div className="t1-guia" role="region" aria-label="Guia da assinatura">
        <p aria-live="polite">
          {proximo
            ? `${feitos} de ${campos.length} ${campos.length === 1 ? "lugar preenchido" : "lugares preenchidos"}. Próximo: página ${proximo.pageNumber}`
            : "Tudo preenchido"}
        </p>
        <button
          type="button"
          className="t1-botao"
          onClick={() => (!proximo ? concluir() : naTela ? abrir(proximo) : levar())}
        >
          {rotulo}
        </button>
        {children}
      </div>
    </>
  );
}
