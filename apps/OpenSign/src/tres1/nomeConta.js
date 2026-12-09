// Nome mostrado no topo e no menu: a conta do dono do sistema aparece como MASTER;
// as demais, com o nome informado no cadastro. Só muda o que aparece na tela: quem é dono
// continua decidido pelo servidor (a pergunta "admsituacao" só responde para o dono).
import { useEffect, useState } from "react";

const CHAVE = "t1-dono";

export function marcarDono(sim) {
  if (sim) localStorage.setItem(CHAVE, "1");
  else localStorage.removeItem(CHAVE);
  window.dispatchEvent(new Event(CHAVE));
}

export function useNomeConta() {
  const [, atualizar] = useState(0);
  useEffect(() => {
    const aoMudar = () => atualizar(x => x + 1);
    window.addEventListener(CHAVE, aoMudar);
    return () => window.removeEventListener(CHAVE, aoMudar);
  }, []);
  return localStorage.getItem(CHAVE) ? "MASTER" : localStorage.getItem("username") || "";
}
