// Medição de visitas com o Umami (github.com/umami-software/umami, licença MIT), na nuvem grátis, sem cookie.
// Coloque abaixo o "Website ID" do painel do Umami. Vazio: nada é medido.
var UMAMI_ID = "";

(function () {
  if (!UMAMI_ID) return;
  // Só a primeira parte do endereço vai para o Umami: /login/<código> vira /login.
  // Assim não saem códigos de documento, e-mails nem nada depois do "?" ou do "#".
  // Vale também para o endereço de onde a pessoa veio; de outro site, fica só o domínio.
  // Só passam os campos da lista abaixo; o resto é descartado.
  var cortar = function (url) {
    var parte = String(url || "").split(/[?#]/)[0].split("/")[1];
    return parte ? "/" + parte : "/";
  };
  var origem = function (ref) {
    if (!ref) return "";
    try {
      var u = new URL(ref, location.href);
      return u.origin === location.origin ? cortar(u.pathname) : u.origin;
    } catch (e) {
      return "";
    }
  };
  var CAMPOS = ["website", "hostname", "screen", "language", "title", "url", "referrer", "name"];
  window.t1Medir = function (tipo, dados) {
    if (!dados) return dados;
    var limpo = {};
    CAMPOS.forEach(function (k) {
      if (dados[k] !== undefined) limpo[k] = dados[k];
    });
    limpo.url = cortar(limpo.url);
    limpo.referrer = origem(limpo.referrer);
    if (limpo.title) limpo.title = String(limpo.title).split(" - ").pop();
    return limpo;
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
