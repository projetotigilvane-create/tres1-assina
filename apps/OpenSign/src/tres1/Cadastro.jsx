import { useEffect, useState } from "react";
import { Link } from "react-router";
import Parse from "parse";
import { chamar, maquina } from "./comum";
import "./tres1.css";

const VAZIO = { nome: "", empresa: "", email: "", telefone: "", senha: "" };
const CAMPOS = [
  ["nome", "Seu nome", "text", "name"],
  ["empresa", "Empresa (se tiver)", "text", "organization"],
  ["email", "E-mail", "email", "email"],
  ["telefone", "Celular com DDD", "tel", "tel-national"],
  ["senha", "Crie uma senha (8 caracteres ou mais)", "password", "new-password"]
];

export default function Cadastro() {
  const [dados, setDados] = useState(VAZIO);
  const [canal, setCanal] = useState("email");
  const [whatsapp, setWhatsapp] = useState(false);
  const [codigo, setCodigo] = useState("");
  const [etapa, setEtapa] = useState("dados");
  const [erro, setErro] = useState("");
  const [aviso, setAviso] = useState("");
  const [ocupado, setOcupado] = useState(false);

  useEffect(() => {
    chamar("configpublica")
      .then((c) => setWhatsapp(c.whatsapp))
      .catch(() => {});
    chamar("visita", { pagina: "sistema" }).catch(() => {});
  }, []);

  const fazer = (acao) => async (e) => {
    e?.preventDefault();
    setErro("");
    setAviso("");
    setOcupado(true);
    try {
      await acao();
    } catch (x) {
      setErro(x.message);
    }
    setOcupado(false);
  };
  const pedido = () => ({ ...dados, canal, maquina: maquina() });
  const pedirCodigo = async () => {
    const { senha: _, ...semSenha } = pedido();
    await chamar("cadastrocodigo", semSenha);
    setEtapa("codigo");
  };
  const criar = async () => {
    await chamar("cadastrocriar", { ...pedido(), codigo });
    const u = await chamar("loginuser", {
      email: dados.email,
      password: dados.senha
    });
    await Parse.User.become(u.sessionToken);
    localStorage.setItem("accesstoken", u.sessionToken);
    window.location.assign("/");
  };

  return (
    <main className="t1-cadastro">
      <section className="t1-cartao">
        <a href="/site/index.html">
          <img src="/marca/logo.png" alt="Tres1 Assina" className="t1-logo" />
        </a>
        {etapa === "dados" ? (
          <form onSubmit={fazer(pedirCodigo)}>
            <h1>Criar conta grátis</h1>
            <p>Comece a enviar hoje, sem cartão.</p>
            {CAMPOS.map(([campo, rotulo, tipo, auto]) => (
              <label key={campo}>
                {rotulo}
                <input
                  type={tipo}
                  autoComplete={auto}
                  value={dados[campo]}
                  minLength={campo === "senha" ? 8 : undefined}
                  maxLength={120}
                  required={campo !== "empresa"}
                  onChange={(e) =>
                    setDados({ ...dados, [campo]: e.target.value })
                  }
                />
              </label>
            ))}
            {whatsapp && (
              <fieldset className="t1-canal">
                <legend>Receber o código por</legend>
                {[
                  ["email", "E-mail"],
                  ["whatsapp", "WhatsApp"]
                ].map(([v, nome]) => (
                  <label key={v}>
                    <input
                      type="radio"
                      name="canal"
                      checked={canal === v}
                      onChange={() => setCanal(v)}
                    />
                    {nome}
                  </label>
                ))}
              </fieldset>
            )}
            {erro && <p className="t1-erro" role="alert">{erro}</p>}
            <button className="t1-botao" disabled={ocupado}>
              {ocupado ? "Enviando" : "Receber código"}
            </button>
            <p className="t1-nota">
              Já tem conta? <Link to="/">Entrar</Link>
            </p>
          </form>
        ) : (
          <form onSubmit={fazer(criar)}>
            <h1>Digite o código</h1>
            <p>
              Enviamos 6 números para{" "}
              <b>{canal === "email" ? dados.email : dados.telefone}</b>. Se não
              achar, olhe o spam.
            </p>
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
            {erro && <p className="t1-erro" role="alert">{erro}</p>}
            {aviso && <p role="status">{aviso}</p>}
            <button className="t1-botao" disabled={ocupado}>
              {ocupado ? "Criando a conta" : "Criar conta"}
            </button>
            <p className="t1-nota">
              <button
                type="button"
                disabled={ocupado}
                onClick={fazer(async () => {
                  await pedirCodigo();
                  setAviso("Enviamos outro código.");
                })}
              >
                Enviar outro código
              </button>
              <button type="button" onClick={() => setEtapa("dados")}>
                Corrigir os dados
              </button>
            </p>
          </form>
        )}
      </section>
      <img src="/marca/contrato.svg" alt="" className="t1-desenho" />
    </main>
  );
}
