import { useEffect, useRef, useState } from "react";
import { useParams } from "react-router";
import { Document, Page, pdfjs } from "react-pdf";
import { appInfo } from "../constant/appinfo";
import { reduzir } from "./Selfie";
import logo from "../assets/images/logo.png";
import "./tres1.css";

// Cliente que não sabe assinar: tudo por toque e por voz. Cada passo fala o que fazer.
// As fotos e o vídeo vão só para o nosso servidor e não entram no PDF.
const publico = async (nome, dados) => {
  const r = await fetch(`${appInfo.baseUrl}/functions/${nome}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Parse-Application-Id": appInfo.appId
    },
    body: JSON.stringify(dados)
  });
  const j = await r.json().catch(() => ({}));
  if (j.error) throw new Error(j.error);
  return j.result;
};

const temVoz = typeof window !== "undefined" && "speechSynthesis" in window;
function falar(texto, aoTerminar) {
  if (!temVoz) return aoTerminar?.();
  window.speechSynthesis.cancel();
  // Textos longos travam em alguns celulares: vai em pedaços.
  const partes = texto.match(/[^.!?;:\n]{1,220}[.!?;:\n]?/g) || [texto];
  partes.forEach((p, i) => {
    const u = new SpeechSynthesisUtterance(p);
    u.lang = "pt-BR";
    u.rate = 0.95;
    if (i === partes.length - 1 && aoTerminar) u.onend = aoTerminar;
    window.speechSynthesis.speak(u);
  });
}

const PASSOS = {
  ouvir:
    "Toque no botão laranja, Ouvir o documento. Ouça até o fim. Quando acabar, a próxima tela abre sozinha.",
  selfie: "Agora tire uma foto do seu rosto. Toque no botão da câmera.",
  docfrente:
    "Agora tire uma foto da frente do seu documento, o RG ou a carteira de motorista.",
  docverso:
    "Agora tire uma foto do verso do documento. Se não tiver verso, toque em Pular.",
  video:
    "Agora grave um vídeo curto. Toque em Gravar e diga a frase que você vai ouvir. Depois toque em Parar.",
  concordo: "Se você concorda com o documento, toque no botão verde Concordo."
};

function Ouvir({ texto }) {
  return (
    <div className="t1-aceite-raposa">
      <img src="/marca/raposa-ajuda.webp" alt="" width={72} height={53} />
      <button
        type="button"
        className="t1-aceite-ouvir"
        onClick={() => falar(texto)}
        aria-label="Ouvir a instrução"
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M4 9v6h4l5 4V5L8 9H4zm12.5 3a4.5 4.5 0 0 0-2.5-4v8a4.5 4.5 0 0 0 2.5-4zM14 3.2v2.1a7 7 0 0 1 0 13.4v2.1a9 9 0 0 0 0-17.6z" />
        </svg>
        Ouvir o que fazer
      </button>
    </div>
  );
}

function Foto({ tipo, titulo, aoEnviar, ocupado, pular }) {
  const [foto, setFoto] = useState("");
  const [erro, setErro] = useState("");
  const escolher = async (e) => {
    const arquivo = e.target.files?.[0];
    e.target.value = "";
    if (!arquivo) return;
    try {
      setErro("");
      setFoto(await reduzir(arquivo));
    } catch (x) {
      setErro(x.message);
    }
  };
  return (
    <>
      <h1>{titulo}</h1>
      <Ouvir texto={PASSOS[tipo]} />
      {foto && <img src={foto} alt={titulo} className="t1-selfie-foto" />}
      <label className="t1-botao t1-aceite-grande t1-selfie-camera">
        {foto ? "Tirar outra foto" : "Abrir a câmera"}
        <input
          type="file"
          accept="image/*"
          capture={tipo === "selfie" ? "user" : "environment"}
          onChange={escolher}
          className="t1-escondido"
        />
      </label>
      {erro && (
        <p className="t1-erro" role="alert">
          {erro}
        </p>
      )}
      {foto && (
        <button
          type="button"
          className="t1-botao t1-aceite-grande t1-aceite-sim"
          disabled={ocupado}
          onClick={() => aoEnviar(foto)}
        >
          Usar esta foto
        </button>
      )}
      {pular && (
        <button type="button" className="t1-link" onClick={pular}>
          Pular
        </button>
      )}
    </>
  );
}

function Video({ frase, aoEnviar, ocupado }) {
  const ao = useRef(null);
  const gravador = useRef(null);
  const [gravando, setGravando] = useState(false);
  const [pronto, setPronto] = useState("");
  const [erro, setErro] = useState("");
  const pedacos = useRef([]);
  const parar = () =>
    gravador.current?.state === "recording" && gravador.current.stop();
  useEffect(
    () => () => {
      parar();
      ao.current?.srcObject?.getTracks().forEach((t) => t.stop());
    },
    []
  );
  const gravar = async () => {
    setErro("");
    setPronto("");
    try {
      const fluxo = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: "user",
          width: { ideal: 640 },
          height: { ideal: 480 }
        },
        audio: true
      });
      ao.current.srcObject = fluxo;
      ao.current.muted = true;
      await ao.current.play().catch(() => {});
      const mime = ["video/webm", "video/mp4"].find((m) =>
        window.MediaRecorder?.isTypeSupported?.(m)
      );
      if (!mime)
        throw new Error(
          "Este celular não grava vídeo aqui. Peça ajuda a quem enviou."
        );
      const g = new MediaRecorder(fluxo, {
        mimeType: mime,
        videoBitsPerSecond: 400000,
        audioBitsPerSecond: 48000
      });
      pedacos.current = [];
      g.ondataavailable = (e) => e.data.size && pedacos.current.push(e.data);
      g.onstop = () => {
        fluxo.getTracks().forEach((t) => t.stop());
        ao.current.srcObject = null;
        setGravando(false);
        const blob = new Blob(pedacos.current, { type: mime });
        const leitor = new FileReader();
        leitor.onload = () => setPronto(leitor.result);
        leitor.readAsDataURL(blob);
      };
      gravador.current = g;
      g.start();
      setGravando(true);
      setTimeout(parar, 30000);
    } catch (e) {
      setErro(
        e.name === "NotAllowedError"
          ? "Permita o uso da câmera e do microfone e tente de novo."
          : e.message
      );
    }
  };
  return (
    <>
      <h1>Grave um vídeo dizendo que concorda</h1>
      <Ouvir texto={`${PASSOS.video} A frase é: ${frase}`} />
      <p className="t1-aceite-frase">“{frase}”</p>
      <video
        ref={ao}
        playsInline
        className="t1-aceite-video"
        hidden={!gravando}
      />
      {pronto && (
        <video src={pronto} controls playsInline className="t1-aceite-video" />
      )}
      {!gravando ? (
        <button
          type="button"
          className="t1-botao t1-aceite-grande"
          onClick={gravar}
        >
          {pronto ? "Gravar de novo" : "Gravar"}
        </button>
      ) : (
        <button
          type="button"
          className="t1-botao t1-aceite-grande perigo"
          onClick={parar}
        >
          Parar
        </button>
      )}
      {erro && (
        <p className="t1-erro" role="alert">
          {erro}
        </p>
      )}
      {pronto && !gravando && (
        <button
          type="button"
          className="t1-botao t1-aceite-grande t1-aceite-sim"
          disabled={ocupado}
          onClick={() =>
            aoEnviar(pronto.replace(/^data:([^;,]+)[^,]*,/, "data:$1;base64,"))
          }
        >
          Usar este vídeo
        </button>
      )}
    </>
  );
}

export default function Aceite() {
  const { docId } = useParams();
  const guardada = `t1-aceite:${docId}`;
  const [chave, setChave] = useState(
    () => sessionStorage.getItem(guardada) || ""
  );
  const [codigo, setCodigo] = useState("");
  const [s, setS] = useState(null);
  const [pdf, setPdf] = useState(null);
  const [texto, setTexto] = useState("");
  const [lendo, setLendo] = useState(false);
  const [pulouVerso, setPulouVerso] = useState(false);
  const [erro, setErro] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [paginas, setPaginas] = useState(0);
  const [largura, setLargura] = useState(Math.min(window.innerWidth - 48, 560));

  useEffect(() => {
    const medir = () => setLargura(Math.min(window.innerWidth - 48, 560));
    window.addEventListener("resize", medir);
    return () => window.removeEventListener("resize", medir);
  }, []);

  const fazer = async (acao) => {
    setErro("");
    setOcupado(true);
    try {
      await acao();
    } catch (e) {
      if (/venceu/.test(e.message)) {
        sessionStorage.removeItem(guardada);
        setChave("");
      }
      setErro(e.message);
    }
    setOcupado(false);
  };
  const atualizar = (k = chave) =>
    publico("rogosituacao", { docId, chave: k }).then(setS);

  useEffect(() => {
    if (!chave) return;
    fazer(async () => {
      await atualizar();
      const { pdf: b64 } = await publico("rogopdf", { docId, chave });
      const dados = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      setPdf({ data: dados.slice() });
      const doc = await pdfjs.getDocument({ data: dados }).promise;
      let t = "";
      for (let i = 1; i <= doc.numPages; i++) {
        const c = await (await doc.getPage(i)).getTextContent();
        t +=
          c.items.map((x) => x.str + (x.hasEOL ? "\n" : " ")).join("") + "\n";
      }
      setTexto(t.replace(/[ \t]+/g, " ").trim());
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chave]);

  const entrar = (e) => {
    e.preventDefault();
    fazer(async () => {
      const r = await publico("rogoentrar", { docId, codigo });
      sessionStorage.setItem(guardada, r.chave);
      setChave(r.chave);
    });
  };
  const enviar = (tipo, dados) =>
    fazer(async () => {
      await publico("rogoprova", { docId, chave, tipo, dados });
      await atualizar();
    });
  const ouvir = () => {
    setLendo(true);
    falar(`Documento: ${s.documento}. ${texto}`, () => {
      setLendo(false);
      fazer(async () => {
        await publico("rogoouviu", { docId, chave, como: "voz" });
        await atualizar();
      });
    });
  };

  let passo = "codigo";
  if (s?.aceite) passo = "fim";
  else if (s) {
    if (!s.ouviu) passo = "ouvir";
    else if (!s.provas.selfie) passo = "selfie";
    else if (!s.provas.docfrente) passo = "docfrente";
    else if (!s.provas.docverso && !pulouVerso) passo = "docverso";
    else if (!s.provas.video) passo = "video";
    else passo = "concordo";
  }
  const frase = s
    ? `Eu, ${s.nome}, não sei assinar e concordo com este documento.`
    : "";

  return (
    <main className="t1-cadastro t1-aceite">
      <div className="t1-cartao">
        <img src={logo} className="t1-logo" alt="Tres1 Assina" />
        {passo === "codigo" && (
          <form onSubmit={entrar}>
            <h1>Digite o código</h1>
            <Ouvir texto="Digite os seis números do código que chegou na outra mensagem do WhatsApp. Se precisar, peça ajuda a alguém de confiança." />
            <label>
              Os 6 números que chegaram na outra mensagem do WhatsApp
              <input
                className="t1-codigo"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                value={codigo}
                onChange={(e) => setCodigo(e.target.value.replace(/\D/g, ""))}
                required
              />
            </label>
            <button
              className="t1-botao t1-aceite-grande"
              disabled={ocupado || codigo.length !== 6}
            >
              Entrar
            </button>
          </form>
        )}
        {passo === "ouvir" && (
          <>
            <h1>Ouça o documento</h1>
            <Ouvir texto={PASSOS.ouvir} />
            <p>{s.documento}</p>
            {temVoz ? (
              <button
                type="button"
                className="t1-botao t1-aceite-grande"
                disabled={!texto || lendo}
                onClick={ouvir}
              >
                {lendo
                  ? "Lendo o documento…"
                  : texto
                    ? "Ouvir o documento"
                    : "Preparando a leitura"}
              </button>
            ) : (
              <p className="t1-aviso">
                Este celular não lê em voz alta. Peça a alguém de confiança para
                ler o documento para você.
              </p>
            )}
            {lendo && (
              <>
                <p className="t1-aviso">
                  Ouça até o fim. Quando a leitura acabar, a próxima tela abre
                  sozinha.
                </p>
                <button
                  type="button"
                  className="t1-link"
                  onClick={() => {
                    window.speechSynthesis.cancel();
                    setLendo(false);
                  }}
                >
                  Parar a leitura
                </button>
              </>
            )}
            <button
              type="button"
              className={temVoz ? "t1-link" : "t1-botao t1-aceite-grande"}
              disabled={ocupado || lendo}
              onClick={() =>
                fazer(async () => {
                  await publico("rogoouviu", { docId, chave, como: "pessoa" });
                  await atualizar();
                })
              }
            >
              Alguém leu o documento para mim
            </button>
            <div className="t1-aceite-pdf">
              {pdf && (
                <Document
                  file={pdf}
                  onLoadSuccess={(d) => setPaginas(d.numPages)}
                  loading="Abrindo o documento"
                >
                  {Array.from({ length: paginas }, (_, i) => (
                    <Page
                      key={i}
                      pageNumber={i + 1}
                      width={largura}
                      renderTextLayer={false}
                      renderAnnotationLayer={false}
                    />
                  ))}
                </Document>
              )}
            </div>
          </>
        )}
        {passo === "selfie" && (
          <Foto
            tipo="selfie"
            titulo="Foto do seu rosto"
            ocupado={ocupado}
            aoEnviar={(d) => enviar("selfie", d)}
          />
        )}
        {passo === "docfrente" && (
          <Foto
            tipo="docfrente"
            titulo="Frente do documento"
            ocupado={ocupado}
            aoEnviar={(d) => enviar("docfrente", d)}
          />
        )}
        {passo === "docverso" && (
          <Foto
            tipo="docverso"
            titulo="Verso do documento"
            ocupado={ocupado}
            aoEnviar={(d) => enviar("docverso", d)}
            pular={() => setPulouVerso(true)}
          />
        )}
        {passo === "video" && (
          <Video
            frase={frase}
            ocupado={ocupado}
            aoEnviar={(d) => enviar("video", d)}
          />
        )}
        {passo === "concordo" && (
          <>
            <h1>Você concorda?</h1>
            <Ouvir
              texto={`${PASSOS.concordo} Depois, a pessoa que assina por você e as duas testemunhas vão assinar.`}
            />
            <p>
              {s.nome}, ao tocar em <b>Concordo</b>, você confirma que ouviu o
              documento “{s.documento}”, que não sabe assinar e que concorda com
              ele.
            </p>
            <button
              type="button"
              className="t1-botao t1-aceite-grande t1-aceite-sim"
              disabled={ocupado}
              onClick={() =>
                fazer(async () => {
                  await publico("rogoaceitar", {
                    docId,
                    chave,
                    concordo: true
                  });
                  await atualizar();
                  falar("Pronto. Obrigado. Seu aceite foi registrado.");
                })
              }
            >
              Concordo
            </button>
          </>
        )}
        {passo === "fim" && (
          <>
            <h1>Pronto, obrigado!</h1>
            <Ouvir texto="Pronto. Obrigado. Seu aceite foi registrado. Agora a pessoa que assina por você e as duas testemunhas vão assinar." />
            <p>
              Seu aceite foi registrado. Agora a pessoa que assina por você e as
              duas testemunhas vão assinar.
            </p>
          </>
        )}
        {erro && (
          <p className="t1-erro" role="alert">
            {erro}
          </p>
        )}
      </div>
    </main>
  );
}
