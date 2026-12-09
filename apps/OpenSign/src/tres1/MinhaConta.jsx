import confirmar from "./confirmar";
import { useEffect, useState } from "react";
import { chamar, data, diaBr, reais } from "./comum";
import "./tres1.css";
import Raposinha from "./Raposinha";

export default function MinhaConta() {
  const [conta, setConta] = useState();
  const [motivo, setMotivo] = useState("");
  const [abrir, setAbrir] = useState(false);
  const [erro, setErro] = useState("");

  const carregar = () =>
    chamar("minhaconta")
      .then(setConta)
      .catch((e) => setErro(e.message));
  useEffect(() => {
    carregar();
  }, []);

  const cancelar = async (desistir) => {
    setErro("");
    try {
      await chamar("pedircancelamento", { motivo, desistir });
      setAbrir(false);
      await carregar();
    } catch (e) {
      setErro(e.message);
    }
  };

  if (!conta) return <div className="t1-pagina">{erro || "Carregando"}</div>;
  const pedido = conta.cancelamento?.situacao === "pedido";
  const usaFranquia = !["dono", "cancelado"].includes(conta.plano);
  const podeCancelar = conta.responsavel && usaFranquia;
  return (
    <div className="t1-pagina">
      <h1>Meu plano</h1>
      <Raposinha chave="meu-plano" pequena falar="Aqui você vê o seu plano e quantos documentos ainda pode mandar neste mês.">
        📊 Aqui você vê o seu <b>plano</b> e quantos documentos ainda pode mandar neste mês.
      </Raposinha>
      <dl className="t1-ficha">
        <div>
          <dt>Plano</dt>
          <dd>
            {{ dono: "Dono do sistema", cancelado: "Conta cancelada" }[
              conta.plano
            ] || conta.nomePlano}
          </dd>
        </div>
        {usaFranquia && (
          <>
            <div>
              <dt>{conta.total ? "Documento grátis usado" : "Documentos neste mês"}</dt>
              <dd>
                {conta.usados} de {conta.franquia}
              </dd>
            </div>
            <div>
              <dt>Documentos extras</dt>
              <dd>{conta.avulsos}</dd>
            </div>
          </>
        )}
        {conta.valor > 0 && (
          <div>
            <dt>Valor</dt>
            <dd>
              {reais(conta.valor)} por {conta.ciclo === "anual" ? "ano" : "mês"}
            </dd>
          </div>
        )}
        {conta.vencimento && (
          <div>
            <dt>Vencimento</dt>
            <dd>
              {diaBr(conta.vencimento)} {conta.atrasado && "(em atraso)"}
            </dd>
          </div>
        )}
      </dl>
      {usaFranquia && conta.usados >= conta.franquia * 0.8 && (
        <p className="t1-aviso" role="status">
          {conta.usados >= conta.franquia
            ? `${conta.total ? "Seu documento grátis já foi usado" : "Os documentos deste mês acabaram"}. O que já foi enviado continua podendo ser assinado.`
            : "Você já usou mais de 80% dos documentos deste mês."}
        </p>
      )}
      <p className="t1-nota">
        Cada envio conta como um documento, mesmo com várias pessoas assinando.
      </p>
      {erro && <p className="t1-erro" role="alert">{erro}</p>}
      {podeCancelar && pedido && (
        <p>
          Você pediu o cancelamento em {data(conta.cancelamento.em)}.{" "}
          <button className="t1-link" onClick={() => cancelar(true)}>
            Desistir do cancelamento
          </button>
        </p>
      )}
      {podeCancelar && !pedido && !abrir && (
        <button className="t1-link" onClick={() => setAbrir(true)}>
          {conta.plano === "gratis" ? "Encerrar minha conta" : "Cancelar meu plano"}
        </button>
      )}
      {podeCancelar && !pedido && abrir && (
        <form
          className="t1-form"
          onSubmit={async (e) => {
            e.preventDefault();
            if (
              await confirmar({
                titulo: "Tem certeza que deseja pedir o cancelamento?",
                sim: "Sim, pedir",
                perigo: true
              })
            )
              cancelar(false);
          }}
        >
          <label>
            O que faltou para você continuar? (opcional)
            <textarea
              rows={3}
              maxLength={500}
              value={motivo}
              onChange={(e) => setMotivo(e.target.value)}
            />
          </label>
          <div className="t1-acoes">
            <button className="t1-botao">Pedir cancelamento</button>
            <button type="button" className="t1-link" onClick={() => setAbrir(false)}>
              Voltar
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
