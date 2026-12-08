import Parse from "parse";

export const reais = (centavos) =>
  ((centavos || 0) / 100).toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL"
  });
export const data = (d) =>
  d ? new Date(d).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" }) : "";
// Datas sem hora (AAAA-MM-DD) não passam por fuso, senão voltariam um dia.
export const diaBr = (d) => (d ? d.split("-").reverse().join("/") : "");
export const hoje = () =>
  new Date().toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });

export const chamar = async (nome, dados) =>
  JSON.parse(JSON.stringify((await Parse.Cloud.run(nome, dados)) ?? null));

// Número do aparelho, guardado em dois lugares porque sair da conta limpa um deles.
export function maquina() {
  const salvo =
    document.cookie.match(/(?:^|; )tres1_aparelho=([\w-]{36})/)?.[1] ||
    localStorage.getItem("tres1_aparelho") ||
    crypto.randomUUID();
  document.cookie = `tres1_aparelho=${salvo}; max-age=63072000; path=/; samesite=lax`;
  localStorage.setItem("tres1_aparelho", salvo);
  return salvo;
}

export const dataHora = (d) =>
  d
    ? new Date(d).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" }).replace(",", " às")
    : "";
export function duracao(de, ate) {
  let s = Math.max(0, Math.round((new Date(ate) - new Date(de)) / 1000));
  const partes = [["dia", 86400], ["h", 3600], ["min", 60], ["s", 1]].map(([nome, vale]) => {
    const n = Math.floor(s / vale);
    s -= n * vale;
    return n ? `${n} ${nome === "dia" && n > 1 ? "dias" : nome}` : "";
  });
  return partes.filter(Boolean).join(" ") || "0 s";
}
export const nomeCampo = (t, tipo) =>
  t(`widgets-name.${tipo}`).replace(/^./, (l) => l.toUpperCase());
