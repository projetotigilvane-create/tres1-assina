// Nenhuma função aceita operadores do banco no lugar de um texto: um pedido assim leria dados de outras contas.
import { erro } from './base.js';

export function semOperador(v, nivel = 0) {
  if (!v || typeof v !== 'object') return;
  if (nivel > 60) throw erro('Pedido inválido.');
  for (const [chave, valor] of Object.entries(v)) {
    if (chave.startsWith('$')) throw erro('Pedido inválido.');
    semOperador(valor, nivel + 1);
  }
}

const definir = Parse.Cloud.define;
Parse.Cloud.define = (nome, fazer, ...resto) =>
  definir.call(
    Parse.Cloud,
    nome,
    request => {
      if (!request.master) semOperador(request.params);
      return fazer(request);
    },
    ...resto
  );
