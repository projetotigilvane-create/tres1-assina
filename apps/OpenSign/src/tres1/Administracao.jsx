import confirmar from "./confirmar";
import { useCallback, useEffect, useState } from "react";
import { chamar, data, dataHora, diaBr, hoje, reais } from "./comum";
import "./tres1.css";

const ABAS = {
  resumo: "Resumo",
  atividade: "Atividade",
  contas: "Clientes",
  contratos: "Contratos",
  recebidos: "Recebidos",
  planos: "Planos",
  recusados: "Cadastros recusados"
};

function Porta({ aoAbrir }) {
  const [enviado, setEnviado] = useState(false);
  const [codigo, setCodigo] = useState("");
  const [erro, setErro] = useState("");
  const tentar = async (f) => {
    setErro("");
    try {
      await f();
    } catch (e) {
      setErro(e.message);
    }
  };
  return (
    <form
      className="t1-form"
      onSubmit={(e) => {
        e.preventDefault();
        tentar(async () => {
          if (!enviado) {
            await chamar("admcodigo");
            setEnviado(true);
          } else {
            await chamar("admconfirmar", { codigo });
            aoAbrir();
          }
        });
      }}
    >
      <p>
        Para abrir, confirme o código que enviamos ao seu e-mail. Ele vale até
        você sair ou por 12 horas.
      </p>
      {enviado && (
        <label>
          Código
          <input
            className="t1-codigo"
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="[0-9]{6}"
            maxLength={6}
            autoFocus
            required
            value={codigo}
            onChange={(e) => setCodigo(e.target.value.replace(/\D/g, ""))}
          />
        </label>
      )}
      {erro && <p className="t1-erro" role="alert">{erro}</p>}
      <button className="t1-botao">{enviado ? "Abrir" : "Enviar código"}</button>
    </form>
  );
}

function Barras({ titulo, dias, campo }) {
  const maior = Math.max(1, ...dias.map((d) => d[campo]));
  const total = dias.reduce((s, d) => s + d[campo], 0);
  return (
    <figure className="t1-barras">
      <figcaption>
        <b>{total}</b> {titulo} em 30 dias
      </figcaption>
      <div aria-hidden="true">
        {dias.map((d) => (
          <i
            key={d.dia}
            title={`${diaBr(d.dia)}: ${d[campo]}`}
            style={{ height: `${(d[campo] / maior) * 100}%` }}
          />
        ))}
      </div>
      <small>
        <span>{diaBr(dias[0].dia)}</span>
        <span>hoje: {dias.at(-1)[campo]}</span>
      </small>
    </figure>
  );
}

function Funil({ f }) {
  const [quando, setQuando] = useState("mes");
  const e = f[quando];
  const passos = [
    ["👀", "Visitaram a página", e.site.pessoas, `${e.site.vezes} visitas`],
    ["🖥️", "Abriram o sistema", e.sistema.pessoas, `${e.sistema.vezes} visitas`],
    ["📝", "Criaram conta", e.cadastros, `${e.entraram} entraram depois`],
    ["✍️", "Testaram", e.testaram, "mandaram 1 documento ou mais"],
    ["💰", "Contrataram", e.contrataram, `${e.cancelaram} cancelaram`]
  ];
  const pct = (a, b) => (b && a <= b ? `${Math.round((a / b) * 100)}%` : "");
  return (
    <section className="t1-funil" aria-label="Funil de vendas">
      <div className="t1-funil-topo">
        <h2>Do visitante ao cliente</h2>
        <div className="t1-abas t1-abas-mini">
          <button aria-current={quando === "mes" ? "page" : undefined} onClick={() => setQuando("mes")}>
            Últimos 30 dias
          </button>
          <button aria-current={quando === "sempre" ? "page" : undefined} onClick={() => setQuando("sempre")}>
            Desde o começo
          </button>
        </div>
      </div>
      <ol>
        {passos.map(([icone, nome, n, detalhe], i) => (
          <li key={nome}>
            <span className="t1-funil-icone" aria-hidden="true">{icone}</span>
            <b>{n}</b>
            <span>{nome}</span>
            <small>{detalhe}</small>
            {i > 0 && pct(n, passos[i - 1][2]) && <em title="em relação à etapa anterior">{pct(n, passos[i - 1][2])}</em>}
          </li>
        ))}
      </ol>
      <p className="t1-dica">
        Visitante não tem nome: é contado um por dia e por aparelho, sem guardar o endereço dele. Quem cria conta aparece com
        nome na aba Clientes e na Atividade.
      </p>
    </section>
  );
}

function Resumo({ d, ir }) {
  return (
    <>
      {d.funil && <Funil f={d.funil} />}
      <div className="t1-duplo">
        <Barras titulo="visitantes" dias={d.dias} campo="visitas" />
        <Barras titulo="cadastros" dias={d.dias} campo="cadastros" />
      </div>
      <dl className="t1-ficha">
        <div>
          <dt>Recebido neste mês</dt>
          <dd>{reais(d.recebidoMes)}</dd>
        </div>
        <div>
          <dt>Contratos enviados</dt>
          <dd>{d.enviados}</dd>
        </div>
        <div>
          <dt>Contratos assinados</dt>
          <dd>{d.assinados}</dd>
        </div>
        <div>
          <dt>Pedidos de cancelamento</dt>
          <dd>
            {d.pedidos}{" "}
            {d.pedidos > 0 && (
              <button className="t1-link" onClick={() => ir("contas")}>
                Ver
              </button>
            )}
          </dd>
        </div>
      </dl>
    </>
  );
}

function Plano({ p, agir }) {
  const [f, setF] = useState({
    nome: p.nome,
    preco: p.preco / 100,
    documentos: p.documentos
  });
  const campo = (c, rotulo, extra) => (
    <label>
      {rotulo}
      <input
        value={f[c]}
        required
        onChange={(e) => setF({ ...f, [c]: e.target.value })}
        {...extra}
      />
    </label>
  );
  return (
    <form
      className="t1-plano"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!(await confirmar({ titulo: `Salvar o plano ${f.nome}?` }))) return;
        agir("salvarPlano", { id: p._id, ...f });
      }}
    >
      {campo("nome", "Nome")}
      {campo("preco", "Preço por mês (R$)", { type: "number", min: 0, step: "0.01" })}
      {campo("documentos", p.total ? "Documentos no total" : "Documentos por mês", { type: "number", min: 0, step: 1 })}
      <button className="t1-link">Salvar</button>
    </form>
  );
}

function Ficha({ c, planos, agir, fechar }) {
  const [f, setF] = useState({
    nome: c.nome,
    empresa: c.empresa,
    telefone: c.telefone,
    plano: c.plano,
    valor: (c.valor || 0) / 100,
    ciclo: c.ciclo || "mensal",
    franquia: c.franquia || 0,
    vencimento: c.vencimento || ""
  });
  const [pg, setPg] = useState({ valor: "", dia: hoje(), forma: "Pix", avulsos: 0 });
  const entrada = (o, set) =>
    function Campo(campo, rotulo, tipo = "text", extra = {}) {
      return (
        <label key={campo}>
          {rotulo}
          <input
            type={tipo}
            value={o[campo]}
            onChange={(e) => set({ ...o, [campo]: e.target.value })}
            {...extra}
          />
        </label>
      );
    };
  const ed = entrada(f, setF);
  const pa = entrada(pg, setPg);
  const dinheiro = { min: 0, step: "0.01", required: true };
  const pergunta = (titulo, acao) => async () =>
    (await confirmar({ titulo })) && agir(acao, { id: c.id });
  const pediu = c.cancelamento?.situacao === "pedido";

  return (
    <section className="t1-detalhe">
      <header>
        <h2>{c.empresa}</h2>
        <button className="t1-link" onClick={fechar}>
          Voltar à lista
        </button>
      </header>
      <p>
        {c.email} {c.bloqueada && <b className="t1-selo ruim">Bloqueada</b>}
      </p>
      <p className="t1-nota">
        Cadastro em {data(c.criadaEm)}. Último acesso:{" "}
        {data(c.ultimoAcesso) || "nunca"}. Vezes que entrou: {c.acessos || 0}.
      </p>
      {pediu && (
        <div className="t1-aviso">
          <p>
            Pediu cancelamento em {data(c.cancelamento.em)}.{" "}
            {c.cancelamento.motivo && `Motivo: ${c.cancelamento.motivo}`}
          </p>
          <button
            className="t1-link"
            onClick={pergunta(
              `Concluir o cancelamento de ${c.empresa}? O cliente será avisado por e-mail.`,
              "concluirCancelamento"
            )}
          >
            Concluir cancelamento
          </button>
        </div>
      )}
      <div className="t1-acoes">
        {c.bloqueada ? (
          <button className="t1-link" onClick={pergunta(`Desbloquear ${c.empresa}?`, "desbloquear")}>
            Desbloquear
          </button>
        ) : (
          <button
            className="t1-link"
            onClick={pergunta(
              `Bloquear ${c.empresa}? Todos saem do sistema na hora.`,
              "bloquear"
            )}
          >
            Bloquear
          </button>
        )}
        <button
          className="t1-link"
          onClick={pergunta(
            `Enviar link de nova senha para ${c.email}? A pessoa sai do sistema agora.`,
            "resetarSenha"
          )}
        >
          Resetar senha
        </button>
        <button
          className="t1-link"
          onClick={pergunta(`Dar 5 documentos extras para ${c.empresa}?`, "cortesia")}
        >
          Dar 5 documentos
        </button>
      </div>
      <div className="t1-duplo">
        <form
          className="t1-form"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!(await confirmar({ titulo: `Salvar as mudanças em ${c.empresa}?` }))) return;
            agir("editar", { id: c.id, ...f, franquia: Number(f.franquia) });
          }}
        >
          <h3>Dados e plano</h3>
          {ed("nome", "Nome", "text", { required: true })}
          {ed("empresa", "Cliente", "text", { required: true })}
          {ed("telefone", "Celular com DDD", "tel", { required: true })}
          <label>
            Plano
            <select
              value={f.plano}
              onChange={(e) => {
                const p = planos.find((x) => x._id === e.target.value);
                const meses = f.ciclo === "anual" ? 10 : 1;
                setF({
                  ...f,
                  plano: e.target.value,
                  valor: ((p?.preco || 0) * meses) / 100,
                  franquia: 0
                });
              }}
            >
              {[...planos, { _id: "cancelado", nome: "Cancelado" }].map((p) => (
                <option key={p._id} value={p._id}>
                  {p.nome}
                </option>
              ))}
            </select>
          </label>
          <label>
            Pagamento
            <select
              value={f.ciclo}
              onChange={(e) => {
                const preco = planos.find((x) => x._id === f.plano)?.preco || 0;
                const meses = e.target.value === "anual" ? 10 : 1;
                setF({ ...f, ciclo: e.target.value, valor: (preco * meses) / 100 });
              }}
            >
              <option value="mensal">Mensal</option>
              <option value="anual">Anual (12 meses pelo preço de 10)</option>
            </select>
          </label>
          {ed("franquia", "Documentos por mês (0 = o do plano)", "number", { min: 0, step: 1 })}
          {ed("valor", "Valor do plano (R$)", "number", dinheiro)}
          {ed("vencimento", "Vencimento", "date")}
          <button className="t1-botao">Salvar</button>
        </form>
        <form
          className="t1-form"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!(await confirmar({ titulo: `Anotar este pagamento de ${c.empresa}?` }))) return;
            agir("pagamento", { id: c.id, ...pg, avulsos: Number(pg.avulsos) });
          }}
        >
          <h3>Anotar pagamento</h3>
          {pa("valor", "Valor recebido (R$)", "number", { ...dinheiro, min: 0.01 })}
          {pa("dia", "Data", "date", { required: true })}
          {pa("forma", "Forma")}
          {pa("avulsos", "Documentos extras comprados", "number", { min: 0, step: 1 })}
          <button className="t1-botao">Anotar</button>
        </form>
      </div>
    </section>
  );
}

function Tabela({ colunas, linhas, vazio }) {
  if (!linhas.length) return <p className="t1-nota">{vazio}</p>;
  return (
    <div className="t1-rolagem">
      <table className="t1-tabela">
        <thead>
          <tr>
            {colunas.map((c) => (
              <th key={c}>{c}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {linhas.map(([chave, ...celulas]) => (
            <tr key={chave}>
              {celulas.map((c, i) => (
                <td key={colunas[i]} data-nome={colunas[i]}>
                  {c}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function situacaoConta(c, planos) {
  if (c.bloqueada) return <b className="t1-selo ruim">Bloqueada</b>;
  if (c.cancelamento?.situacao === "pedido")
    return <b className="t1-selo atento">Pediu cancelamento</b>;
  return (
    <span className={`t1-selo ${["gratis", "cancelado"].includes(c.plano) ? "" : "bom"}`}>
      {planos.find((p) => p._id === c.plano)?.nome || "Cancelado"}
    </span>
  );
}

export default function Administracao() {
  const [porta, setPorta] = useState("carregando");
  const [aba, setAba] = useState("resumo");
  const [dados, setDados] = useState({});
  const [aberta, setAberta] = useState();
  const [busca, setBusca] = useState("");
  const [erro, setErro] = useState("");
  const [aviso, setAviso] = useState("");

  const verPorta = () =>
    chamar("admsituacao")
      .then((s) => setPorta(s.confirmado ? "aberta" : "fechada"))
      .catch((e) => {
        setErro(e.message);
        setPorta("negada");
      });
  useEffect(() => {
    verPorta();
  }, []);

  const carregar = useCallback(async () => {
    setErro("");
    try {
      const [r, planos] = await Promise.all([
        chamar("adm", { acao: aba }),
        chamar("adm", { acao: "planos" })
      ]);
      setDados((d) => ({ ...d, planos, [aba]: r }));
    } catch (e) {
      setErro(e.message);
    }
  }, [aba]);
  useEffect(() => {
    if (porta === "aberta") carregar();
  }, [porta, carregar]);

  const agir = async (acao, p) => {
    setErro("");
    setAviso("");
    try {
      await chamar("adm", { acao, ...p });
      await carregar();
      setAviso("Pronto, está feito.");
    } catch (e) {
      setErro(e.message);
    }
  };
  const ir = (a) => {
    setAba(a);
    setAberta(undefined);
    setAviso("");
    setBusca("");
  };

  const verMais = async () => {
    setErro("");
    try {
      const r = await chamar("adm", {
        acao: "atividade",
        antes: dados.atividade.linhas.at(-1).em
      });
      setDados((d) => ({
        ...d,
        atividade: { ...r, linhas: [...d.atividade.linhas, ...r.linhas] }
      }));
    } catch (e) {
      setErro(e.message);
    }
  };

  const lista = dados[aba];
  const termo = busca.toLowerCase();
  const filtrar = (l) =>
    l.filter((x) => JSON.stringify(x).toLowerCase().includes(termo));
  const conta = aba === "contas" && lista?.find((c) => c.id === aberta);

  return (
    <div className="t1-pagina">
      <h1>Administração</h1>
      {porta === "carregando" && <p>Carregando</p>}
      {porta === "fechada" && <Porta aoAbrir={verPorta} />}
      {porta === "aberta" && (
        <nav className="t1-abas" aria-label="Administração">
          {Object.entries(ABAS).map(([v, n]) => (
            <button
              key={v}
              aria-current={aba === v ? "page" : undefined}
              onClick={() => ir(v)}
            >
              {n}
            </button>
          ))}
        </nav>
      )}
      {erro && <p className="t1-erro" role="alert">{erro}</p>}
      {aviso && <p className="t1-ok" role="status">{aviso}</p>}
      {porta === "aberta" && !lista && !erro && <p>Carregando</p>}
      {aba === "resumo" && lista && <Resumo d={lista} ir={ir} />}
      {!["resumo", "planos"].includes(aba) && lista && !conta && (
        <label className="t1-busca">
          Procurar
          <input
            type="search"
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
          />
        </label>
      )}
      {conta && (
        <Ficha
          key={conta.id}
          c={conta}
          planos={dados.planos}
          agir={agir}
          fechar={() => setAberta(undefined)}
        />
      )}
      {aba === "contas" && lista && !conta && (
        <Tabela
          vazio="Nenhum cliente ainda."
          colunas={["Cliente", "Contato", "Situação", "Testou?", "Enviados", "Entradas", "Recebido", "Último acesso", "Ação"]}
          linhas={filtrar(lista).map((c) => [
            c.id,
            c.empresa,
            <span key="contato">
              {c.nome}
              <br />
              <small>{c.email}</small>
            </span>,
            situacaoConta(c, dados.planos),
            c.enviados ? "✅ Sim" : "⏳ Ainda não",
            c.enviados || 0,
            c.acessos || 0,
            reais(c.recebido),
            data(c.ultimoAcesso) || "nunca",
            <button key="abrir" className="t1-link" onClick={() => setAberta(c.id)}>
              Abrir
            </button>
          ])}
        />
      )}
      {aba === "atividade" && lista && (
        <>
          <Tabela
            vazio="Nada aconteceu ainda."
            colunas={["Quando", "O que aconteceu", "Quem", "Documento", "Cliente"]}
            linhas={filtrar(lista.linhas).map((l) => [
              l.id,
              dataHora(l.em),
              l.oque,
              <span key="quem">
                {l.nome}
                <br />
                <small>{l.email}</small>
              </span>,
              l.documento,
              l.cliente
            ])}
          />
          {lista.mais && (
            <button className="t1-link" onClick={verMais}>
              Ver mais antigos
            </button>
          )}
        </>
      )}
      {aba === "contratos" && lista && (
        <Tabela
          vazio="Nenhum contrato ainda."
          colunas={["Documento", "Cliente", "Criado em", "Quem assina", "Situação"]}
          linhas={filtrar(lista).map((d) => [
            d.id,
            d.nome,
            d.escritorio,
            data(d.criado),
            <span key="assinam">
              {d.assinam.map((p) => (
                <span key={p.email} style={{ display: "block" }}>
                  {p.nome} <small>{p.email}</small>:{" "}
                  {p.assinou ? <b>assinou</b> : "não assinou"}
                </span>
              ))}
            </span>,
            <span
              key="s"
              className={`t1-selo ${{ Assinado: "bom", Recusado: "ruim", Vencido: "ruim" }[d.situacao] || ""}`}
            >
              {d.situacao}
            </span>
          ])}
        />
      )}
      {aba === "recebidos" && lista && (
        <Tabela
          vazio="Nenhum pagamento anotado. Abra um cliente para anotar."
          colunas={["Data", "Cliente", "Valor", "Forma", "Extras"]}
          linhas={filtrar(lista).map((p) => [
            p._id,
            diaBr(p.dia),
            p.escritorio,
            reais(p.centavos),
            p.forma,
            p.avulsos || ""
          ])}
        />
      )}
      {aba === "planos" &&
        lista?.map((p) => <Plano key={p._id} p={p} agir={agir} />)}
      {aba === "recusados" && lista && (
        <Tabela
          vazio="Ninguém foi recusado."
          colunas={["Pessoa", "E-mail", "Celular", "Última tentativa", "Ação"]}
          linhas={filtrar(lista).map((r) => [
            r._id,
            r.nome,
            r._id,
            r.telefone,
            data(r.em),
            <button
              key="l"
              className="t1-link"
              onClick={async () =>
                (await confirmar({ titulo: `Liberar uma conta grátis para ${r.nome}?` })) &&
                agir("liberarRecusado", { id: r._id })
              }
            >
              Liberar
            </button>
          ])}
        />
      )}
    </div>
  );
}
