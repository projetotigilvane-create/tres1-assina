import { useEffect, useRef, useState } from "react";

const LARGURA = 104; // raposa
const ROTULOS = {
  signature: "Assine aqui",
  initials: "Rubrique aqui",
  checkbox: "Marque aqui",
  "radio button": "Escolha aqui",
  dropdown: "Escolha aqui"
};

export const campoNaTela = (lugar) =>
  lugar && document.querySelector(`[data-widget-key="${CSS.escape(String(lugar.key))}"]`);

// A raposa fica ao lado do próximo campo e aponta para ele. Um toque nela a tira da frente do texto.
export default function Apontador({ lugar, aoVer }) {
  const caixa = useRef(null);
  const [lado, setLado] = useState("esquerda"); // para onde ela aponta
  const [visivel, setVisivel] = useState(false);
  const [dispensada, setDispensada] = useState(null);
  useEffect(() => {
    let quadro;
    const seguir = () => {
      const c = campoNaTela(lugar)?.getBoundingClientRect();
      const meio = c && c.top + c.height / 2;
      const ve = Boolean(c?.width) && meio > 30 && meio < window.innerHeight - 110;
      setVisivel(ve);
      if (ve && caixa.current) {
        const largura = document.documentElement.clientWidth;
        const direita = largura - c.right >= Math.min(LARGURA + 8, c.left);
        setLado(direita ? "esquerda" : "direita");
        const x = direita ? c.right + 4 : c.left - LARGURA - 4;
        // a ponta do dedo fica a 60% da altura da raposa
        caixa.current.style.transform = `translate(${Math.max(0, Math.min(x, largura - LARGURA))}px, ${Math.max(0, meio - 54)}px)`;
      }
      quadro = requestAnimationFrame(seguir);
    };
    seguir();
    return () => cancelAnimationFrame(quadro);
  }, [lugar]);
  useEffect(() => {
    aoVer?.(visivel);
  }, [visivel]);
  return (
    <div
      ref={caixa}
      className={`t1-aponta ${lado}`}
      style={{ visibility: visivel && dispensada !== lugar.key ? "visible" : "hidden" }}
      aria-hidden="true"
      title="Toque para esconder"
      onClick={() => setDispensada(lugar.key)}
    >
      <div key={lugar.key}>
        <img src={`/marca/raposa-aponta-${lado}.webp`} alt="" width={LARGURA} />
        <b>{ROTULOS[lugar.type] || "Preencha aqui"}</b>
      </div>
    </div>
  );
}
