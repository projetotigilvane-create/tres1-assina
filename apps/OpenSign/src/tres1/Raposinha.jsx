import { useState } from "react";
import "./tres1.css";

// A raposinha ensina o que fazer em cada tela, num balão de fala.
// "ouvir" lê a dica em voz alta (útil para quem não sabe ler).
// "chave": ao tocar em Entendi, a dica não volta mais naquele navegador.
export default function Raposinha({ children, falar, pequena, chave }) {
  const guardada = chave && `t1-raposinha:${chave}`;
  const [fechada, setFechada] = useState(() => Boolean(guardada && localStorage.getItem(guardada)));
  const fechar = () => {
    if (guardada) localStorage.setItem(guardada, "1");
    setFechada(true);
  };
  if (fechada) return null;
  const ler = () => {
    if (!falar || !("speechSynthesis" in window)) return;
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(falar);
    u.lang = "pt-BR";
    u.rate = 0.95;
    window.speechSynthesis.speak(u);
  };
  return (
    <aside className={pequena ? "t1-raposinha pequena" : "t1-raposinha"} aria-label="Dica da raposinha">
      <img src="/marca/raposa-ajuda.webp" alt="" width={pequena ? 64 : 92} height={pequena ? 47 : 68} />
      <div className="t1-balao">
        <div>{children}</div>
        <div className="t1-balao-acoes">
          {falar && (
            <button type="button" className="t1-link" onClick={ler}>
              🔊 Ouvir a dica
            </button>
          )}
          <button type="button" className="t1-link" onClick={fechar}>
            Entendi
          </button>
        </div>
      </div>
    </aside>
  );
}
