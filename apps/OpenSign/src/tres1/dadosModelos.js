// Dez modelos prontos para escritórios. Cada um tem os campos que o escritório preenche
// (o que ficar vazio sai como linha em branco no PDF), o texto e quem assina.
// Os textos são modelos de partida: o escritório deve revisar antes de usar.

const LINHA = "____________________";
const v = (f, k, tamanho = 1) => (f[k] || "").trim() || LINHA.repeat(tamanho);

const QUALIFICA = (f, p) =>
  `${v(f, `${p}nome`, 2)}, ${v(f, `${p}nacionalidade`)}, ${v(f, `${p}estadocivil`)}, ${v(f, `${p}profissao`)}, ` +
  `portador(a) do RG nº ${v(f, `${p}rg`)} e inscrito(a) no CPF sob o nº ${v(f, `${p}cpf`)}, residente e domiciliado(a) em ${v(f, `${p}endereco`, 3)}`;

const PESSOA = (p, quem) => [
  { k: `${p}nome`, rotulo: `Nome completo do ${quem}` },
  { k: `${p}cpf`, rotulo: "CPF" },
  { k: `${p}rg`, rotulo: "RG" },
  { k: `${p}nacionalidade`, rotulo: "Nacionalidade", padrao: "brasileiro(a)" },
  { k: `${p}estadocivil`, rotulo: "Estado civil" },
  { k: `${p}profissao`, rotulo: "Profissão" },
  { k: `${p}endereco`, rotulo: "Endereço completo" }
];
const ADVOGADO = [
  { k: "advnome", rotulo: "Nome do advogado" },
  { k: "advoab", rotulo: "Nº da OAB e estado (ex.: 12.345/PI)" },
  { k: "advendereco", rotulo: "Endereço do escritório" }
];
const LOCAL = [{ k: "cidade", rotulo: "Cidade onde assina" }];

export const MODELOS = [
  {
    id: "procuracao-judicial",
    icone: "⚖️",
    titulo: "Procuração para processo (ad judicia)",
    descricao: "O cliente dá poderes ao advogado para atuar em processos.",
    campos: [...PESSOA("o", "cliente (outorgante)"), ...ADVOGADO, { k: "finalidade", rotulo: "Para qual causa (opcional)" }, ...LOCAL],
    texto: (f) => [
      "PROCURAÇÃO AD JUDICIA ET EXTRA",
      `OUTORGANTE: ${QUALIFICA(f, "o")}.`,
      `OUTORGADO: ${v(f, "advnome", 2)}, advogado(a) inscrito(a) na OAB sob o nº ${v(f, "advoab")}, com escritório em ${v(f, "advendereco", 3)}.`,
      "PODERES: pelo presente instrumento, o(a) outorgante nomeia e constitui o(a) outorgado(a) seu(sua) procurador(a), a quem confere os poderes da cláusula ad judicia et extra para o foro em geral, podendo propor ações, contestar, recorrer, acompanhar processos em qualquer juízo, instância ou tribunal, e praticar todos os atos necessários ao fiel cumprimento deste mandato, e ainda os poderes especiais para confessar, reconhecer a procedência do pedido, transigir, desistir, renunciar ao direito sobre o qual se funda a ação, receber, dar quitação, firmar compromisso e assinar declaração de hipossuficiência econômica (art. 105 do Código de Processo Civil), podendo substabelecer com ou sem reserva de poderes.",
      `FINALIDADE: ${(f.finalidade || "").trim() || "atuação em processos judiciais e administrativos de interesse do(a) outorgante."}`
    ],
    assinaturas: (f) => [{ papel: "Outorgante", nome: f.onome }]
  },
  {
    id: "procuracao-particular",
    icone: "📜",
    titulo: "Procuração particular",
    descricao: "Uma pessoa autoriza outra a resolver assuntos em seu nome.",
    campos: [
      ...PESSOA("o", "outorgante (quem dá os poderes)"),
      ...PESSOA("d", "outorgado (quem recebe os poderes)"),
      { k: "poderes", rotulo: "Quais poderes (ex.: representar perante o INSS)" },
      ...LOCAL
    ],
    texto: (f) => [
      "PROCURAÇÃO PARTICULAR",
      `OUTORGANTE: ${QUALIFICA(f, "o")}.`,
      `OUTORGADO(A): ${QUALIFICA(f, "d")}.`,
      `PODERES: pelo presente instrumento particular, o(a) outorgante nomeia e constitui o(a) outorgado(a) seu(sua) bastante procurador(a), com poderes para ${v(f, "poderes", 4)}, podendo para tanto assinar requerimentos, prestar declarações, apresentar e retirar documentos e praticar todos os atos necessários ao bom cumprimento deste mandato.`,
      "Esta procuração é válida até que seja revogada pelo(a) outorgante."
    ],
    assinaturas: (f) => [{ papel: "Outorgante", nome: f.onome }]
  },
  {
    id: "substabelecimento",
    icone: "🔁",
    titulo: "Substabelecimento",
    descricao: "O advogado passa os poderes da procuração para outro advogado.",
    campos: [
      { k: "advnome", rotulo: "Advogado que substabelece" },
      { k: "advoab", rotulo: "OAB de quem substabelece" },
      { k: "novonome", rotulo: "Advogado que recebe" },
      { k: "novooab", rotulo: "OAB de quem recebe" },
      { k: "cliente", rotulo: "Nome do cliente" },
      { k: "processo", rotulo: "Nº do processo (opcional)" },
      { k: "reserva", rotulo: "Com ou sem reserva de poderes", padrao: "com reserva" },
      ...LOCAL
    ],
    texto: (f) => [
      "SUBSTABELECIMENTO",
      `${v(f, "advnome", 2)}, advogado(a) inscrito(a) na OAB sob o nº ${v(f, "advoab")}, substabelece, ${v(f, "reserva")} de poderes, a(o) Dr(a). ${v(f, "novonome", 2)}, inscrito(a) na OAB sob o nº ${v(f, "novooab")}, os poderes que lhe foram conferidos por ${v(f, "cliente", 2)}${(f.processo || "").trim() ? `, nos autos do processo nº ${f.processo.trim()}` : ""}.`
    ],
    assinaturas: (f) => [{ papel: "Advogado(a) substabelecente", nome: f.advnome }]
  },
  {
    id: "honorarios",
    icone: "🤝",
    titulo: "Contrato de honorários advocatícios",
    descricao: "Combina o valor e a forma de pagamento do advogado.",
    campos: [
      ...PESSOA("o", "cliente (contratante)"),
      ...ADVOGADO,
      { k: "objeto", rotulo: "Serviço contratado (ex.: ação de aposentadoria)" },
      { k: "valor", rotulo: "Valor ou percentual dos honorários" },
      { k: "pagamento", rotulo: "Forma de pagamento" },
      ...LOCAL
    ],
    texto: (f) => [
      "CONTRATO DE PRESTAÇÃO DE SERVIÇOS ADVOCATÍCIOS E HONORÁRIOS",
      `CONTRATANTE: ${QUALIFICA(f, "o")}.`,
      `CONTRATADO(A): ${v(f, "advnome", 2)}, advogado(a) inscrito(a) na OAB sob o nº ${v(f, "advoab")}, com escritório em ${v(f, "advendereco", 3)}.`,
      `CLÁUSULA 1ª – DO OBJETO: o(a) contratado(a) prestará serviços advocatícios ao(à) contratante para ${v(f, "objeto", 3)}.`,
      `CLÁUSULA 2ª – DOS HONORÁRIOS: pelos serviços, o(a) contratante pagará ao(à) contratado(a) ${v(f, "valor", 2)}, da seguinte forma: ${v(f, "pagamento", 3)}.`,
      "CLÁUSULA 3ª – DOS HONORÁRIOS DE SUCUMBÊNCIA: os honorários de sucumbência pertencem ao(à) advogado(a), nos termos do art. 23 da Lei nº 8.906/1994, sem prejuízo dos honorários aqui contratados.",
      "CLÁUSULA 4ª – DAS DESPESAS: custas, taxas, perícias e demais despesas do processo correm por conta do(a) contratante.",
      "CLÁUSULA 5ª – DA RESCISÃO: em caso de revogação do mandato sem culpa do(a) contratado(a), serão devidos os honorários proporcionais ao trabalho realizado.",
      "CLÁUSULA 6ª – DO FORO: fica eleito o foro da comarca do domicílio do(a) contratante para dirimir dúvidas deste contrato.",
      "E, por estarem de acordo, as partes assinam este contrato."
    ],
    assinaturas: (f) => [
      { papel: "Contratante", nome: f.onome },
      { papel: "Contratado(a)", nome: f.advnome }
    ]
  },
  {
    id: "hipossuficiencia",
    icone: "🧾",
    titulo: "Declaração de hipossuficiência",
    descricao: "Pedido de justiça gratuita: declara não poder pagar o processo.",
    campos: [...PESSOA("o", "declarante"), ...LOCAL],
    texto: (f) => [
      "DECLARAÇÃO DE HIPOSSUFICIÊNCIA ECONÔMICA",
      `Eu, ${QUALIFICA(f, "o")}, DECLARO, para os fins dos arts. 98 e 99 do Código de Processo Civil, que não tenho condições de pagar as custas do processo e os honorários advocatícios sem prejuízo do meu próprio sustento e do sustento da minha família, razão pela qual requeiro os benefícios da gratuidade da justiça.`,
      "Declaro estar ciente de que a falsidade desta declaração pode me sujeitar às sanções civis, administrativas e penais previstas em lei."
    ],
    assinaturas: (f) => [{ papel: "Declarante", nome: f.onome }]
  },
  {
    id: "residencia",
    icone: "🏠",
    titulo: "Declaração de residência",
    descricao: "Declara o endereço de quem não tem comprovante no próprio nome.",
    campos: [...PESSOA("o", "declarante"), { k: "desde", rotulo: "Mora no endereço desde (opcional)" }, ...LOCAL],
    texto: (f) => [
      "DECLARAÇÃO DE RESIDÊNCIA",
      `Eu, ${v(f, "onome", 2)}, ${v(f, "onacionalidade")}, inscrito(a) no CPF sob o nº ${v(f, "ocpf")}, portador(a) do RG nº ${v(f, "org")}, DECLARO, para os devidos fins, que resido no endereço ${v(f, "oendereco", 3)}${(f.desde || "").trim() ? `, desde ${f.desde.trim()}` : ""}.`,
      "Declaro estar ciente de que a falsidade desta declaração configura crime previsto no art. 299 do Código Penal."
    ],
    assinaturas: (f) => [{ papel: "Declarante", nome: f.onome }]
  },
  {
    id: "oficio",
    icone: "📨",
    titulo: "Ofício",
    descricao: "Comunicação formal para órgão, empresa ou autoridade.",
    campos: [
      { k: "numero", rotulo: "Número do ofício (ex.: 001/2026)" },
      { k: "destinatario", rotulo: "Para quem (nome e cargo)" },
      { k: "orgao", rotulo: "Órgão ou empresa" },
      { k: "assunto", rotulo: "Assunto" },
      { k: "corpo", rotulo: "Texto do ofício", grande: true },
      { k: "remetente", rotulo: "Quem assina" },
      { k: "cargo", rotulo: "Cargo de quem assina" },
      ...LOCAL
    ],
    texto: (f) => [
      `OFÍCIO Nº ${v(f, "numero")}`,
      `A(o) Ilmo(a). Sr(a). ${v(f, "destinatario", 2)}`,
      `${v(f, "orgao", 2)}`,
      `Assunto: ${v(f, "assunto", 2)}`,
      "Prezado(a) Senhor(a),",
      `${v(f, "corpo", 6)}`,
      "Sem mais para o momento, renovamos nossos votos de estima e consideração."
    ],
    assinaturas: (f) => [{ papel: (f.cargo || "").trim() || "Remetente", nome: f.remetente }]
  },
  {
    id: "servicos",
    icone: "🛠️",
    titulo: "Contrato de prestação de serviços",
    descricao: "Contrato simples entre quem contrata e quem faz o serviço.",
    campos: [
      ...PESSOA("o", "contratante"),
      ...PESSOA("d", "contratado (prestador)"),
      { k: "objeto", rotulo: "Qual serviço" },
      { k: "valor", rotulo: "Valor" },
      { k: "prazo", rotulo: "Prazo" },
      ...LOCAL
    ],
    texto: (f) => [
      "CONTRATO DE PRESTAÇÃO DE SERVIÇOS",
      `CONTRATANTE: ${QUALIFICA(f, "o")}.`,
      `CONTRATADO(A): ${QUALIFICA(f, "d")}.`,
      `CLÁUSULA 1ª – DO OBJETO: o(a) contratado(a) prestará ao(à) contratante o seguinte serviço: ${v(f, "objeto", 3)}.`,
      `CLÁUSULA 2ª – DO PREÇO: pelo serviço, o(a) contratante pagará ${v(f, "valor", 2)}.`,
      `CLÁUSULA 3ª – DO PRAZO: o serviço será prestado no prazo de ${v(f, "prazo", 2)}.`,
      "CLÁUSULA 4ª – DAS OBRIGAÇÕES: o(a) contratado(a) executará o serviço com zelo e qualidade; o(a) contratante fornecerá as informações necessárias e pagará na data combinada.",
      "CLÁUSULA 5ª – DA RESCISÃO: qualquer das partes pode encerrar este contrato com aviso por escrito de 30 dias, pagando-se o serviço já realizado.",
      "CLÁUSULA 6ª – DO FORO: fica eleito o foro da comarca do domicílio do(a) contratante.",
      "E, por estarem de acordo, as partes assinam este contrato."
    ],
    assinaturas: (f) => [
      { papel: "Contratante", nome: f.onome },
      { papel: "Contratado(a)", nome: f.dnome }
    ]
  },
  {
    id: "recibo",
    icone: "💵",
    titulo: "Recibo",
    descricao: "Confirma que um valor foi recebido.",
    campos: [
      { k: "recebedor", rotulo: "Quem recebeu" },
      { k: "rcpf", rotulo: "CPF ou CNPJ de quem recebeu" },
      { k: "pagador", rotulo: "Quem pagou" },
      { k: "valor", rotulo: "Valor (ex.: R$ 500,00)" },
      { k: "extenso", rotulo: "Valor por extenso" },
      { k: "referente", rotulo: "Referente a" },
      ...LOCAL
    ],
    texto: (f) => [
      `RECIBO – ${v(f, "valor")}`,
      `Eu, ${v(f, "recebedor", 2)}, inscrito(a) no CPF/CNPJ sob o nº ${v(f, "rcpf")}, declaro que recebi de ${v(f, "pagador", 2)} a importância de ${v(f, "valor")} (${v(f, "extenso", 2)}), referente a ${v(f, "referente", 3)}, pelo que dou plena e geral quitação.`
    ],
    assinaturas: (f) => [{ papel: "Recebedor(a)", nome: f.recebedor }]
  },
  {
    id: "confidencialidade",
    icone: "🔒",
    titulo: "Termo de confidencialidade",
    descricao: "Compromisso de não divulgar informações sigilosas.",
    campos: [
      { k: "empresa", rotulo: "Empresa ou escritório (quem revela)" },
      { k: "ecnpj", rotulo: "CNPJ ou CPF" },
      ...PESSOA("o", "quem se compromete"),
      { k: "assunto", rotulo: "Sobre o que é o sigilo" },
      ...LOCAL
    ],
    texto: (f) => [
      "TERMO DE CONFIDENCIALIDADE E SIGILO",
      `PARTE REVELADORA: ${v(f, "empresa", 2)}, inscrita no CNPJ/CPF sob o nº ${v(f, "ecnpj")}.`,
      `PARTE RECEPTORA: ${QUALIFICA(f, "o")}.`,
      `1. A parte receptora compromete-se a manter em sigilo todas as informações a que tiver acesso relacionadas a ${v(f, "assunto", 3)}, não as divulgando a terceiros sem autorização por escrito.`,
      "2. As informações serão usadas apenas para a finalidade combinada entre as partes, com o cuidado exigido pela Lei Geral de Proteção de Dados (Lei nº 13.709/2018) quando envolverem dados pessoais.",
      "3. A obrigação de sigilo continua por 5 (cinco) anos após o fim da relação entre as partes.",
      "4. O descumprimento sujeita a parte receptora a responder pelas perdas e danos causados.",
      "E, por estarem de acordo, as partes assinam este termo."
    ],
    assinaturas: (f) => [
      { papel: "Parte reveladora", nome: f.empresa },
      { papel: "Parte receptora", nome: f.onome }
    ]
  }
];

export const DATA_EXTENSO = () => {
  const m = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
  const d = new Date();
  return `${d.getDate()} de ${m[d.getMonth()]} de ${d.getFullYear()}`;
};
