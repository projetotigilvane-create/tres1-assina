import "./tres1.css";

// Pergunta antes de toda ação importante. Responde true só se a pessoa confirmar.
export default function confirmar({ titulo, texto, sim = "Confirmar", nao = "Voltar", perigo }) {
  return new Promise((responder) => {
    const janela = document.createElement("dialog");
    janela.className = "t1-confirmar";
    janela.setAttribute("aria-labelledby", "t1-confirmar");
    const criar = (tag, texto, classe) => {
      const e = document.createElement(tag);
      e.textContent = texto;
      if (classe) e.className = classe;
      return e;
    };
    const h = criar("h2", titulo);
    h.id = "t1-confirmar";
    const botoes = criar("div", "", "t1-acoes");
    const voltar = criar("button", nao, "t1-link");
    const certo = criar("button", sim, perigo ? "t1-botao perigo" : "t1-botao");
    voltar.type = certo.type = "button";
    voltar.onclick = () => janela.close();
    certo.onclick = () => janela.close("sim");
    botoes.append(certo, voltar);
    janela.append(h);
    if (texto) janela.append(criar("p", texto));
    janela.append(botoes);
    janela.onclose = () => {
      janela.remove();
      responder(janela.returnValue === "sim");
    };
    document.body.append(janela);
    janela.showModal();
    voltar.focus();
  });
}
