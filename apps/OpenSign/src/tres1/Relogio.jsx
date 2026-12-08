import { useEffect, useState } from "react";
import "./tres1.css";

// Data e hora do aparelho da pessoa. A hora que vale na assinatura é a do servidor.
export default function Relogio() {
  const [agora, setAgora] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setAgora(new Date()), 1000);
    return () => clearInterval(id);
  }, []);
  return (
    <time className="t1-relogio" dateTime={agora.toISOString()}>
      <span>{agora.toLocaleDateString("pt-BR")}</span>
      <b>{agora.toLocaleTimeString("pt-BR")}</b>
    </time>
  );
}
