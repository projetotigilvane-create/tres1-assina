// Medição de visitas com o Umami (github.com/umami-software/umami, licença MIT), na nuvem grátis, sem cookie.
// Coloque abaixo o "Website ID" do painel do Umami. Vazio: nada é medido.
var UMAMI_ID = "";

(function () {
  if (!UMAMI_ID) return;
  // Só a primeira parte do endereço vai para o Umami: /login/<código> vira /login.
  // Assim não saem códigos de documento, e-mails nem nada depois do "?" ou do "#".
  window.t1Medir = function (tipo, dados) {
    if (dados && dados.url) {
      var parte = dados.url.split(/[?#]/)[0].split("/")[1];
      dados.url = parte ? "/" + parte : "/";
    }
    if (dados && dados.title) dados.title = String(dados.title).split(" - ").pop();
    return dados;
  };
  var s = document.createElement("script");
  s.defer = true;
  s.src = "https://cloud.umami.is/script.js";
  s.setAttribute("data-website-id", UMAMI_ID);
  s.setAttribute("data-before-send", "t1Medir");
  s.setAttribute("data-exclude-search", "true");
  s.setAttribute("data-exclude-hash", "true");
  s.setAttribute("data-do-not-track", "true");
  document.head.appendChild(s);
})();
