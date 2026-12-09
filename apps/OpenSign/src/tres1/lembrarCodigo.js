// Lembra, por alguns minutos, que um código já foi enviado para este documento.
// No celular a pessoa sai para ler o e-mail e o navegador pode recarregar a página:
// na volta mostramos direto o campo do código, sem pedir outro. Não guarda o código.
const CHAVE = "t1-codigo-enviado";
const VALE = 8 * 60 * 1000;
const lojas = () => {
  try {
    return [sessionStorage, localStorage];
  } catch {
    return [];
  }
};

export function marcarCodigo(id) {
  const v = JSON.stringify({ id, em: Date.now() });
  for (const l of lojas()) {
    try {
      l.setItem(CHAVE, v);
    } catch {
      /* navegador sem espaço ou em modo restrito */
    }
  }
}

export function codigoRecente(id) {
  for (const l of lojas()) {
    try {
      const v = JSON.parse(l.getItem(CHAVE) || "null");
      if (v?.id === id && Date.now() - v.em < VALE) return true;
    } catch {
      /* valor estragado: ignora */
    }
  }
  return false;
}
