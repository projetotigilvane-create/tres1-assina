// Tira o papel branco de uma foto de assinatura ou carimbo, sem enviar a imagem a ninguém.
export async function removeBackground(endereco) {
  const foto = new Image();
  foto.src = endereco;
  await foto.decode();
  const tela = document.createElement("canvas");
  tela.width = foto.naturalWidth;
  tela.height = foto.naturalHeight;
  const c = tela.getContext("2d");
  c.drawImage(foto, 0, 0);
  const pontos = c.getImageData(0, 0, tela.width, tela.height);
  const p = pontos.data;
  for (let i = 0; i < p.length; i += 4) {
    // O canal mais escuro separa a tinta, mesmo colorida, do papel.
    const claro = Math.min(p[i], p[i + 1], p[i + 2]);
    p[i + 3] *= Math.min(1, Math.max(0, (215 - claro) / 60));
  }
  c.putImageData(pontos, 0, 0);
  return new Promise((ok, falha) =>
    tela.toBlob((b) => (b ? ok(b) : falha(new Error("imagem inválida"))), "image/png")
  );
}
