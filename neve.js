// Neve leve no fundo da página "Em breve". Fica num arquivo porque a CSP bloqueia script inline.
(() => {
  const tela = document.getElementById("neve");
  if (!tela || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const ctx = tela.getContext("2d");
  let w = 0, h = 0, flocos = [];
  const criar = () => ({ x: Math.random() * w, y: Math.random() * h, r: 1 + Math.random() * 2.6, v: .3 + Math.random() * .9, d: Math.random() * Math.PI * 2 });
  const ajustar = () => {
    const dpr = Math.min(devicePixelRatio || 1, 2);
    w = innerWidth; h = innerHeight;
    tela.width = w * dpr; tela.height = h * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const total = Math.round(Math.min(140, w * h / 9000));
    flocos = Array.from({ length: total }, criar);
  };
  const passo = () => {
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = "rgba(238,243,239,.85)";
    for (const f of flocos) {
      f.d += .01; f.y += f.v; f.x += Math.sin(f.d) * .4;
      if (f.y > h + 4) { f.y = -4; f.x = Math.random() * w; }
      ctx.beginPath(); ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2); ctx.fill();
    }
    requestAnimationFrame(passo);
  };
  addEventListener("resize", ajustar);
  ajustar(); passo();
})();
