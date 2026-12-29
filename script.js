{
  const $ = (i) => document.getElementById(i),
    esc = (s) => String(s).replace(/[&<>"']/g, (c) => "&#" + c.charCodeAt(0) + ";");
  const C = {
    "São Paulo": [-23.55, -46.63, "SP"],
    "Rio de Janeiro": [-22.91, -43.2, "RJ"],
    "Belo Horizonte": [-19.92, -43.94, "MG"],
    Curitiba: [-25.43, -49.27, "PR"],
    Florianópolis: [-27.6, -48.55, "SC"],
    Goiânia: [-16.68, -49.25, "GO"],
    Brasília: [-15.79, -47.88, "DF"],
    Vitória: [-20.32, -40.34, "ES"],
  };
  const K = {
    Convencional: { m: 1, l: 11, c: 4, t: "Ar-condicionado e banheiro" },
    Executivo: { m: 1.28, l: 11, c: 4, t: "Mais reclinação e tomada" },
    Leito: { m: 1.95, l: 9, c: 3, t: "Poltrona larga e manta" },
  };
  const TAXA = 890,
    MAX = 4,
    R = (n) => (n / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  const iso = (d) =>
    [d.getFullYear(), String(d.getMonth() + 1).padStart(2, "0"), String(d.getDate()).padStart(2, "0")].join(
      "-",
    );
  const mais = (n) => {
    const d = new Date();
    d.setDate(d.getDate() + n);
    return iso(d);
  };
  // Horários sempre em Brasília, mesmo que o aparelho esteja em outro fuso.
  const timeZone = "America/Sao_Paulo";
  const hm = (t) => new Date(t).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone }),
    dia = (t) => new Date(t).toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long", timeZone });
  const rnd = (s) => {
    let h = 2166136261;
    for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
    return () => {
      h = (Math.imul(h ^ (h >>> 15), 2246822519) + 0x6d2b79f5) | 0;
      return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
    };
  };
  let mem = [];
  const KEY = "rotaserena.v1";
  // Com o firebase-config.js preenchido, contas, compras e poltronas ficam no Firebase.
  const temFb = !!window.FIREBASE_CONFIG?.apiKey;
  if (!temFb)
    try {
      const a = JSON.parse(localStorage.getItem(KEY));
      if (Array.isArray(a)) mem = a;
    } catch {}
  const salva = () => {
    if (temFb) return;
    try {
      localStorage.setItem(KEY, JSON.stringify(mem));
    } catch {}
  };
  // ---------- Firebase ----------
  // mem guarda as compras do cliente que entrou; todas, as que o administrador vê.
  let nuvem = null, // API do nuvem.js, depois de carregada
    admOk = !temFb, // o painel está liberado?
    admins = null, // lista de administradores; null = ainda não se sabe
    usuario = null,
    cadastrando = false,
    todas = [],
    sabeUsuario = false, // o Firebase já disse se há alguém conectado?
    entrando = false, // o cliente acabou de clicar em Entrar com o Google
    perfil = {}, // nome e WhatsApp salvos na conta do cliente
    ocup = {}; // poltronas ocupadas no Firebase: { viagem: { número: bloqueada? } }
  const MAXC = 500; // compras mais recentes carregadas no painel
  const vendas = () => (temFb ? todas : mem);
  const SIT = { aguardando: "Aguardando pagamento", pago: "Pago", cancelada: "Cancelada" };
  const nuvemP = temFb ? window.iniciaNuvem(window.FIREBASE_CONFIG) : Promise.resolve(null);
  nuvemP.catch((e) => console.error("Firebase:", e));

  // Poltronas bloqueadas pela administração: { idDaViagem: [números] }
  let bloq = {};
  const KEYB = "rotaserena.bloqueios.v1";
  const leBloq = () => {
    try {
      const b = JSON.parse(localStorage.getItem(KEYB));
      bloq = b && typeof b === "object" && !Array.isArray(b) ? b : {};
    } catch {}
  };
  leBloq();
  if (temFb) document.body.classList.add("nuvem");
  else $("nav-reservas").hidden = false;
  const salvaBloq = () => {
    try {
      localStorage.setItem(KEYB, JSON.stringify(bloq));
    } catch {}
  };
  // WhatsApp da empresa: a lista salva neste navegador vale mais que a do config.js.
  const KEYW = "rotaserena.whatsapp.v1";
  const zapNum = (s) => {
    const txt = String(s).trim(),
      n = txt.replace(/\D/g, "");
    if (txt.startsWith("+") && !n.startsWith("55")) return n.length >= 8 && n.length <= 15 ? n : "";
    const br = n.replace(/^0+/, ""),
      loc = br.length >= 12 && br.startsWith("55") ? br.slice(2) : br;
    return /^[1-9][1-9]\d{8,9}$/.test(loc) ? "55" + loc : "";
  };
  const zapTxt = (n) => {
    const m = /^55(\d\d)(\d{4,5})(\d{4})$/.exec(n);
    return m ? `(${m[1]}) ${m[2]}-${m[3]}` : "+" + n;
  };
  const limpaZaps = (a) =>
    (Array.isArray(a) ? a : [])
      .map((z) => ({ nome: String(z?.nome || "").slice(0, 40), num: zapNum("+" + String(z?.num || "").replace(/\D/g, "")) }))
      .filter((z) => z.num);
  const zapsSite = limpaZaps(window.ROTA_CONFIG?.whatsapp);
  let zaps = zapsSite;
  const leZaps = () => {
    if (temFb) return;
    try {
      const a = JSON.parse(localStorage.getItem(KEYW));
      zaps = Array.isArray(a) ? limpaZaps(a) : zapsSite;
    } catch {}
  };
  leZaps();

  // Código da viagem usado no Firebase, sem acentos: "sao-paulo_curitiba_2026-12-30_6"
  const slug = (id) =>
    id
      .split("|")
      .map((x) => chao(x).replace(/[^a-z0-9]+/g, "-"))
      .join("_");
  const vagasDe = (legs) => legs.flatMap((l) => l.seats.map((n) => ({ viagem: slug(l.id), n })));
  // O que vem do banco foi escrito pelo navegador de alguém: confere tudo antes de mostrar.
  function arruma(t) {
    const txt = (v) => String(v ?? ""),
      num = (v) => (Number.isFinite(v) ? v : 0);
    return {
      ...t,
      cod: txt(t.cod),
      zap: txt(t.zap).replace(/\D/g, ""),
      total: num(t.total),
      nomes: (Array.isArray(t.nomes) ? t.nomes : []).map(txt),
      lugares: (Array.isArray(t.lugares) ? t.lugares : []).map(txt),
      sit: SIT[t.sit] ? t.sit : "aguardando",
      canc: t.sit === "cancelada",
      legs: (Array.isArray(t.legs) ? t.legs : []).map((l) => {
        const [de, para, data] = txt(l?.id).split("|");
        return {
          id: C[de] && C[para] && /^\d{4}-\d\d-\d\d$/.test(data) ? l.id : "",
          de: txt(l?.de),
          para: txt(l?.para),
          cl: txt(l?.cl),
          ini: num(l?.ini),
          fim: num(l?.fim),
          tar: num(l?.tar),
          seats: (Array.isArray(l?.seats) ? l.seats : []).map(Number),
        };
      }),
    };
  }
  // A compra bate com a tabela de viagens e com as poltronas reservadas?
  const confere = (t) =>
    t.legs.every((l) => {
      if (!l.id) return false;
      const [de, pa, dt] = l.id.split("|"),
        v = viagens(de, pa, dt, true).find((x) => x.id === l.id);
      return v && ["de", "para", "cl", "tar"].every((k) => v[k] === l[k]);
    }) &&
    t.total === total(t.legs) &&
    vagasDe(t.legs)
      .map((v) => v.viagem + "_" + v.n)
      .sort()
      .join() === [...t.lugares].sort().join();

  // Acompanha ao vivo as poltronas das viagens que estão na tela.
  const HORAS = [6, 8, 12, 15, 20, 22, 23];
  const olhos = {};
  function observa(quem, de, para, data, fn) {
    if (!nuvem || !data || de === para) return;
    const o = (olhos[quem] ??= {}),
      ids = HORAS.map((h) => slug([de, para, data, h].join("|"))),
      chave = ids[0];
    if (o.chave === chave) return;
    o.para?.();
    o.chave = chave;
    o.para = nuvem.ouveLugares(
      ids,
      (ls) => {
        for (const i of ids) ocup[i] = {};
        for (const l of ls) ocup[l.viagem][l.n] = !!l.bloq;
        fn();
      },
      (e) => {
        console.error(e);
        o.chave = "";
      },
    );
  }
  const zapLink = (num, msg) => `https://wa.me/${num}?text=${encodeURIComponent(msg)}`;
  const PAG = { pix: "Pix", cartao: "Cartão de crédito", boleto: "Boleto" };
  const trechoMsg = (t) =>
    t.legs
      .map(
        (l) =>
          `*${l.de} → ${l.para}*\n${new Date(l.ini).toLocaleDateString("pt-BR", { timeZone })}, saída ${hm(l.ini)}, ${l.cl}\n` +
          l.seats.map((n, i) => `Poltrona ${n}: ${t.nomes[i] || ""}`).join("\n"),
      )
      .join("\n\n");
  const msgEmpresa = (t) =>
    `Olá! Concluí uma compra no site da Viação Rota Serena.\n\nCódigo: *${t.cod}*\n\n${trechoMsg(t)}\n\nPagamento: ${PAG[t.pag] || ""}\nTotal: ${R(t.total)}\nMeu WhatsApp: ${zapTxt(t.zap)}`;
  const msgCliente = (t) =>
    `Olá, ${(t.nomes[0] || "").split(" ")[0]}! Aqui é da Viação Rota Serena, sobre a sua compra *${t.cod}*.\n\n${trechoMsg(t)}\n\nTotal: ${R(t.total)}`;
  const chama = (t) =>
    t.zap
      ? `<a class="btn zap" href="${esc(zapLink(t.zap, msgCliente(t)))}" target="_blank" rel="noopener">Chamar no WhatsApp</a>`
      : "";
  // Envio automático: só existe quando o site roda com o server.js configurado.
  let auto = false;
  const envio = {}; // código da compra: "enviando", "ok" ou "falha"
  async function enviaCompra(t) {
    const pinte = (e) => {
      envio[t.cod] = e;
      if (S.v === "bilhete" && S.cod === t.cod) pinta();
    };
    envio[t.cod] = "enviando";
    try {
      const r = await fetch("api/compras", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        keepalive: true,
        signal: AbortSignal.timeout(20000),
        body: JSON.stringify({
          cod: t.cod,
          passageiros: t.nomes
            .map((n, i) => `${n} (${t.legs.map((l, j) => (j ? "volta " : "ida ") + l.seats[i]).join(", ")})`)
            .join("; "),
          viagem: t.legs
            .map((l) => `${l.de} → ${l.para}, ${new Date(l.ini).toLocaleDateString("pt-BR", { timeZone })} ${hm(l.ini)}, ${l.cl}`)
            .join("; "),
          pagamento: PAG[t.pag],
          total: R(t.total),
          zap: t.zap,
        }),
      });
      pinte(r.ok && (await r.json()).ok ? "ok" : "falha");
    } catch {
      pinte("falha");
    }
  }
  function avisoEnvio(t) {
    const e = envio[t.cod];
    if (e === "enviando")
      return '<div class="envio" role="status"><b>Enviando os dados para a empresa…</b></div>';
    if (e === "ok")
      return `<div class="envio" role="status"><h3>Dados enviados para a empresa</h3><p>A empresa vai falar com você pelo WhatsApp ${zapTxt(t.zap)}.</p></div>`;
    if (!zaps.length || !t.zap)
      return e ? '<div class="envio" role="status"><b>Não foi possível enviar os dados para a empresa.</b></div>' : "";
    return `<div class="envio" role="status"><h3>${e ? "O envio automático falhou" : "Envie os dados para a empresa"}</h3><p>Toque no botão para enviar a compra pelo seu WhatsApp.</p><div class="acts">${zaps.map((z) => `<a class="btn zap" href="${esc(zapLink(z.num, msgEmpresa(t)))}" target="_blank" rel="noopener">Enviar para ${esc(z.nome || zapTxt(z.num))}</a>`).join("")}</div></div>`;
  }
  const novo = () => ({
    v: "lista",
    q: { de: "São Paulo", para: "Rio de Janeiro", ida: mais(1), volta: "" },
    legs: [],
    trip: null,
    seats: [],
    nomes: [],
    zap: "",
    pag: "pix",
    f: "",
    o: "hora",
    cod: "",
  });
  let S = novo(),
    conf = "";

  function viagens(de, para, data, passadas) {
    const a = C[de],
      b = C[para],
      x = (a[0] - b[0]) * 111,
      y = (a[1] - b[1]) * 103,
      km = Math.sqrt(x * x + y * y),
      r = rnd(de + para + data),
      ks = Object.keys(K);
    return [
      [6, 15],
      [8, 30],
      [12, 0],
      [15, 45],
      [20, 30],
      [22, 10],
      [23, 30],
    ]
      .map(([h, m], i) => {
        const [y, mo, d] = data.split("-").map(Number),
          ini = Date.UTC(y, mo - 1, d, h + 3, m),
          cl = ks[[0, 1, 0, 1, 2, 0, 2][i]],
          k = K[cl],
          id = [de, para, data, h].join("|");
        r();
        // Mesma conta das regras do Firestore: se mudar aqui, mude lá, ou as compras serão recusadas.
        const tar = Math.round((km * 0.3294 + 18) * k.m) * 100 - 10,
          dur = Math.round((km * 1.22 / 66 + r() * 0.5) * 12) * 5,
          oc = [];
        const cheio = 0.25 + r() * 0.6;
        for (let n = 1; n <= k.l * k.c; n++) if (r() < cheio) oc.push(n);
        const ex = [...oc];
        if (temFb) oc.push(...Object.keys(ocup[slug(id)] || {}).map(Number));
        else oc.push(...(bloq[id] || []));
        for (const t of vendas()) if (!t.canc) for (const l of t.legs) if (l.id === id) oc.push(...l.seats);
        return {
          id,
          de,
          para,
          ini,
          fim: ini + dur * 6e4,
          dur,
          cl,
          tar,
          oc,
          ex,
          livres: k.l * k.c - new Set(oc).size,
        };
      })
      .filter((t) => passadas || t.ini > Date.now() + 18e5);
  }
  const durTxt = (m) => (Math.floor(m / 60) + " h" + (m % 60 ? " " + (m % 60) + " min" : "")).replace(/ /g, "\u00a0");
  const cheg = (t) => {
    const n = Math.round(
      Math.floor((t.fim - 108e5) / 864e5) - Math.floor((t.ini - 108e5) / 864e5),
    );
    return hm(t.fim) + (n ? ` <small>+${n} dia${n > 1 ? "s" : ""}</small>` : "");
  };
  const total = (ls) => ls.reduce((s, l) => s + l.seats.length * (l.tar + TAXA), 0);
  const voltaLeg = () => S.legs.length === 1;

  function resumo(ls, botao) {
    const n = ls.reduce((s, l) => s + l.seats.length, 0),
      t = ls.reduce((s, l) => s + l.seats.length * l.tar, 0);
    return `<aside class="resumo"><h3>Resumo da compra</h3>${ls.map((l) => `<p><b>${l.de} → ${l.para}</b><br>${dia(l.ini)}, ${hm(l.ini)}<br>${l.cl}, ${l.seats.length ? "poltrona" + (l.seats.length > 1 ? "s " : " ") + l.seats.join(", ") : "escolha a poltrona"}</p>`).join("")}<dl><div><dt>Tarifa</dt><dd>${R(t)}</dd></div><div><dt>Taxa de embarque</dt><dd>${R(n * TAXA)}</dd></div><div><dt>Taxa de serviço</dt><dd>${R(0)}</dd></div><div class="tot"><dt>Total</dt><dd>${R(t + n * TAXA)}</dd></div></dl>${botao}</aside>`;
  }

  function mapa(k, poltrona) {
    let h = "";
    for (let l = 0; l < k.l; l++) {
      h += `<div class="fila" style="grid-template-columns:${k.c === 4 ? "1fr 1fr 24px 1fr 1fr" : "1fr 34px 1fr 1fr"}">`;
      for (let c = 0; c < k.c; c++) {
        if (c === (k.c === 4 ? 2 : 1)) h += "<span></span>";
        h += poltrona(l * k.c + c + 1);
      }
      h += "</div>";
    }
    return h;
  }

  const V = {
    lista() {
      const q = S.q,
        vb = voltaLeg(),
        de = vb ? q.para : q.de,
        pa = vb ? q.de : q.para,
        dt = vb ? q.volta : q.ida;
      let ts = viagens(de, pa, dt);
      if (vb) ts = ts.filter((t) => t.ini > S.legs[0].fim);
      const havia = ts.length;
      if (S.f) ts = ts.filter((t) => t.cl === S.f);
      if (S.o === "preco") ts.sort((a, b) => a.tar - b.tar);
      if (S.o === "dur") ts.sort((a, b) => a.dur - b.dur);
      return (
        `<div class="linha"><div><h2 tabindex="-1">${vb ? "Volta: " : ""}${de} → ${pa}</h2><p>${dia(new Date(dt + "T12:00-03:00").getTime())}</p></div><div><label>Classe<select id="f-classe"><option value="">Todas</option>${Object.keys(
          K,
        )
          .map((k) => `<option ${S.f === k ? "selected" : ""}>${k}</option>`)
          .join("")}</select></label><label>Ordenar<select id="f-ordem">${[
          ["hora", "Horário"],
          ["preco", "Menor preço"],
          ["dur", "Mais rápida"],
        ]
          .map(([v, t]) => `<option value="${v}" ${S.o === v ? "selected" : ""}>${t}</option>`)
          .join("")}</select></label></div></div>` +
        (ts.length
          ? ts
              .map(
                (t) =>
                  `<div class="trip"><div class="hora">${hm(t.ini)}<i></i><span>${cheg(t)}</span></div><div class="cl"><b>${t.cl}</b>, ${durTxt(t.dur)}<br><small>${K[t.cl].t}</small></div><div class="preco">${R(t.tar + TAXA)}<small>${t.livres ? t.livres + (t.livres > 1 ? " lugares livres" : " lugar livre") : "esgotado"}</small></div><button class="go" data-trip="${t.id}" ${t.livres ? "" : "disabled"}>Escolher</button></div>`,
              )
              .join("")
          : `<p>${havia ? "Nenhuma viagem nesta classe. Escolha outra classe." : "Não há mais saídas nesta data. Busque outro dia."}</p>`) +
        (vb ? '<button data-a="refazer">Trocar a viagem de ida</button>' : "")
      );
    },
    poltrona() {
      const t = S.trip,
        k = K[t.cl],
        alvo = voltaLeg() ? S.legs[0].seats.length : 0;
      const h = mapa(k, (n) => {
        const o = t.oc.includes(n);
        return `<button class="p" id="p${n}" data-p="${n}" ${o ? "disabled" : ""} aria-pressed="${S.seats.includes(n)}" aria-label="Poltrona ${n}${o ? ", ocupada" : ""}">${n}</button>`;
      });
      const ok = alvo ? S.seats.length === alvo : S.seats.length > 0;
      return `<div class="duas"><div><h2 tabindex="-1">Escolha a poltrona</h2><p>${alvo ? `Escolha ${alvo} para a volta, como na ida.` : `Você pode levar até ${MAX} pessoas.`} Os números riscados já estão ocupados.</p><div class="bus"><div class="frente s">Frente do ônibus</div>${h}</div></div>${resumo([...S.legs, { ...t, seats: S.seats }], `<button class="go" data-a="seguir" ${ok ? "" : "disabled"}>${S.q.volta && !S.legs.length ? "Escolher a volta" : "Continuar"}</button><button data-a="lista">Trocar horário</button>`)}</div>`;
    },
    dados() {
      if (temFb && !usuario)
        return `<div class="duas"><div><h2 tabindex="-1">Falta entrar na sua conta</h2><p>Suas poltronas estão escolhidas. Entre para concluir a compra.</p><div class="acts"><a class="btn vai" href="#entrar">Entrar</a></div></div>${resumo(S.legs, '<button type="button" data-a="refazer">Recomeçar escolha</button>')}</div>`;
      return `<form id="fecha" novalidate><div class="duas"><div><h2 tabindex="-1">Quem vai viajar?</h2><p>Escreva o nome como está no documento.</p><div class="campos">${S.legs[0].seats.map((n, i) => `<label>Passageiro da poltrona ${n}<input id="nome${i}" data-n="${i}" autocomplete="${i ? "off" : "name"}" maxlength="80" value="${esc(S.nomes[i] || "")}"></label>`).join("")}<label>Seu WhatsApp com DDD<input id="zap" type="tel" autocomplete="tel" maxlength="24" placeholder="(11) 91234-5678" value="${esc(S.zap || "")}"></label><span class="s">A empresa usa este número para falar com você sobre a viagem.${temFb ? " Ele fica salvo na sua conta para a próxima compra." : ""}${auto ? " Ao concluir, os dados da compra são enviados para a empresa." : ""}</span></div>
 <h3>Como prefere pagar?</h3><div class="campos">${[
   ["pix", "Pix"],
   ["cartao", "Cartão de crédito"],
   ["boleto", "Boleto"],
 ]
   .map(
     ([v, t]) =>
       `<label class="op"><input type="radio" name="pag" id="pg-${v}" value="${v}" ${S.pag === v ? "checked" : ""}>${t}</label>`,
   )
   .join(
     "",
   )}<span class="s">O pagamento é simulado. Nada será cobrado e nenhum dado de cartão é pedido.${temFb ? " A empresa marca a situação do pagamento e você acompanha em Minhas compras." : ""}</span></div><p id="erro2" role="alert" style="color:var(--link);font-weight:600"></p></div>${resumo(S.legs, '<button class="go">Concluir demonstração</button><button type="button" data-a="refazer">Recomeçar escolha</button>')}</div></form>`;
    },
    bilhete() {
      const t = mem.find((x) => x.cod === S.cod);
      return t
        ? `<h2 tabindex="-1">Compra de demonstração concluída</h2><p>Guarde o código. Ele também está em Minhas compras.</p>${avisoEnvio(t)}${bilhete(t, 0)}<button class="go" data-a="nova">Comprar outra passagem</button>`
        : ((S.v = "lista"), V.lista());
    },
  };

  const botaoGoogle = () =>
    `<div class="acts"><button type="button" class="google" data-google="1" ${nuvem ? "" : "disabled"}><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><circle cx="12" cy="8" r="4.2" fill="currentColor"/><path d="M3.5 21a8.5 8.5 0 0 1 17 0z" fill="currentColor"/></svg>${nuvem ? "Entrar com o Google" : "Conectando…"}</button></div><p class="aviso" role="alert" data-erro-login></p>`;
  const selo = (t) => (temFb ? `<span class="sit s-${t.sit}">${SIT[t.sit]}</span>` : "");
  // O QR Code abre o painel na compra. Só o administrador consegue ver os dados.
  function qr(t) {
    if (!temFb || t.canc || !window.qrcode) return "";
    const q = window.qrcode(0, "M");
    q.addData(
      location.protocol.startsWith("http") ? `${location.origin}${location.pathname}#conferir-${t.cod}` : t.cod,
    );
    q.make();
    return `<div class="qr" role="img" aria-label="QR Code da passagem ${esc(t.cod)}">${q.createSvgTag({ cellSize: 4, margin: 0, scalable: true })}</div>`;
  }
  // Frase sobre o dinheiro de uma compra cancelada ou a cancelar.
  function devolve(t, dev, feito) {
    if (temFb && !(feito ? t.pagoAntes : t.sit === "pago"))
      return feito ? "Cancelada antes do pagamento." : "Cancelar esta passagem? Ainda não há pagamento a devolver.";
    return feito
      ? `Cancelada. Reembolso simulado de ${R(dev)}.`
      : `Devolver ${R(dev)}, com desconto de 5% (${R(t.total - dev)})?`;
  }
  function bilhete(t, acoes) {
    const fut = t.legs[0]?.ini - Date.now() > 108e5,
      dev = Math.round(t.total * 0.95);
    return `<div class="bil ${t.canc ? "off" : ""}"><div>${selo(t)}${t.legs.map((l) => `<h3>${esc(l.de)} → ${esc(l.para)}</h3><p>${dia(l.ini)}, saída ${hm(l.ini)}, chegada ${cheg(l)}<br>${esc(l.cl)}</p><p>${l.seats.map((n, i) => `Poltrona <b>${esc(n)}</b>: ${esc(t.nomes[i] || "")}`).join("<br>")}</p>`).join("")}
 ${acoes ? `<div class="acts">${t.canc ? `<span>${devolve(t, dev, 1)}</span>${temFb ? "" : `<button data-del="${esc(t.cod)}">Apagar do navegador</button>`}` : conf === t.cod ? `<span>${devolve(t, dev)}</span><button class="go" data-sim="${esc(t.cod)}">Confirmar cancelamento</button><button data-nao="1">Manter passagem</button>` : fut ? `<button data-can="${esc(t.cod)}">Cancelar</button>` : `<span class="s">O prazo de ${temFb ? "cancelamento" : "reembolso"} terminou.</span>${temFb ? "" : `<button data-del="${esc(t.cod)}">Apagar do navegador</button>`}`}</div>` : ""}</div>
 <div class="can">${qr(t)}<small>Código</small><b>${esc(t.cod)}</b><small>${R(t.total)}</small><small>Demonstração: não vale para embarque</small><button data-copia="${esc(t.cod)}" style="margin-top:12px">Copiar código</button></div></div>`;
  }
  // Compras do cliente que entrou, separadas em próximas, anteriores e canceladas.
  const ABAS = { prox: "Próximas", ant: "Anteriores", canc: "Canceladas" };
  const VAZIO = {
    prox: "Você não tem viagens marcadas.",
    ant: "As viagens que você já fez aparecem aqui.",
    canc: "Nenhuma compra cancelada.",
  };
  let aba = "prox",
    carregou = false, // a lista já chegou do Firebase?
    recado = null; // { txt, erro }
  const grupo = (t) => (t.canc ? "canc" : Math.max(...t.legs.map((l) => l.fim)) < Date.now() ? "ant" : "prox");
  function lista(erro) {
    conta();
    if (erro) recado = { txt: erro, erro: 1 };
    if (!temFb) {
      $("lista").innerHTML = mem.length
        ? mem.map((t) => bilhete(t, 1)).join("")
        : "<p><b>Nenhuma passagem ainda.</b> Quando você concluir uma compra, ela aparece aqui.</p>";
      return;
    }
    $("nav-reservas").hidden = !usuario;
    if (!usuario) return void ($("lista").innerHTML = $("res-abas").innerHTML = "");
    $("res-texto").innerHTML =
      `Conta de <b>${esc(usuario.displayName || usuario.email || "cliente")}</b>. Só você e a empresa veem estas compras.`;
    if (!carregou && !recado) return void ($("lista").innerHTML = "<p>Carregando suas compras…</p>");
    const ls = mem.filter((t) => grupo(t) === aba);
    if (aba !== "canc") ls.sort((a, b) => (aba === "prox" ? 1 : -1) * (a.legs[0]?.ini - b.legs[0]?.ini));
    $("res-abas").innerHTML = `<div class="abas" role="group" aria-label="Filtrar compras">${Object.entries(ABAS)
      .map(
        ([k, n]) =>
          `<button id="aba-${k}" data-aba="${k}" aria-pressed="${aba === k}">${n} (${mem.filter((t) => grupo(t) === k).length})</button>`,
      )
      .join("")}</div>`;
    $("lista").innerHTML =
      (recado ? `<p class="${recado.erro ? "aviso" : "recado"}" role="status">${esc(recado.txt)}</p>` : "") +
      (ls.map((t) => bilhete(t, 1)).join("") ||
        `<p>${VAZIO[aba]}</p>${aba === "prox" ? '<div class="acts"><a class="btn vai" href="#compra">Comprar passagem</a></div>' : ""}`);
  }
  // Entrada, dados e saída da conta do cliente, em Minha conta.
  let contaFeita = "";
  function conta() {
    if (!temFb) return;
    const u = usuario,
      compra = S.legs.length && S.v === "dados";
    $("entrar-topo").hidden = false;
    $("entrar-topo").textContent = u ? (u.displayName || u.email || "Minha conta").split(/[ @]/)[0] : "Entrar";
    $("entrar-topo").setAttribute("aria-label", u ? "Minha conta" : "Entrar como cliente");
    // Só redesenha quando algo mudou, para não apagar o que o cliente está digitando.
    const chave = JSON.stringify([u?.uid, compra, perfil, !!nuvem]);
    if (chave === contaFeita) return;
    contaFeita = chave;
    $("conta").innerHTML = u
      ? `<h2 tabindex="-1">Minha conta</h2><p>Você entrou como <b>${esc(u.displayName || u.email || "cliente")}</b>${u.displayName && u.email ? `<br><small>${esc(u.email)}</small>` : ""}</p>
        <div class="acts"><a class="btn vai" href="#${compra ? "compra" : "reservas"}">${compra ? "Continuar a compra" : "Ver minhas compras"}</a><button data-csair="1">Sair da conta</button></div>
        <h3 class="sep">Meus dados para a compra</h3><p>Eles já aparecem preenchidos quando você compra.</p><form id="conta-form" class="zapform" novalidate><label>Nome completo<input id="conta-nome" autocomplete="name" maxlength="80" value="${esc(perfil.nome || u.displayName || "")}"></label><label>WhatsApp com DDD<input id="conta-zap" type="tel" autocomplete="tel" maxlength="24" placeholder="(11) 91234-5678" value="${perfil.zap ? esc(zapTxt(perfil.zap)) : ""}"></label><button class="go">Salvar</button></form><p id="conta-msg" role="status"></p>`
      : `<div class="cartao"><h2 tabindex="-1">Entre para comprar</h2><p>${compra ? "Suas poltronas estão escolhidas. Entre para concluir a compra." : "Use sua conta Google para comprar e acompanhar suas compras."}</p>${botaoGoogle()}<p class="s">É seu primeiro acesso? A conta é criada na hora. O Google nos informa só seu nome e e-mail, nunca sua senha.</p><a class="volta" href="#${compra ? "compra" : "inicio"}">${compra ? "Voltar para a compra" : "Voltar para as viagens"}</a></div>`;
  }
  // Preenche a compra com o que já está na conta.
  function preenche() {
    if (!usuario) return;
    S.nomes[0] ||= perfil.nome || usuario.displayName || "";
    S.zap ||= perfil.zap ? zapTxt(perfil.zap) : "";
  }
  async function entraGoogle(b) {
    const fala = (m) =>
      document.querySelectorAll("[data-erro-login]").forEach((p) => (p.textContent = m));
    fala("");
    if (location.protocol === "file:")
      return fala("O login do Google não funciona abrindo o arquivo direto. Use o link do site ou rode npm start e abra http://localhost:3000.");
    b.disabled = true;
    try {
      entrando = true;
      await nuvem.entrarGoogle();
    } catch (e) {
      entrando = false;
      console.error(e);
      const c = e.code || "";
      fala(
        /popup-closed|cancelled-popup/.test(c)
          ? "A janela do Google foi fechada antes de terminar. Tente de novo."
          : /popup-blocked/.test(c)
            ? "O navegador bloqueou a janela do Google. Permita pop-ups neste site e tente de novo."
            : /unauthorized-domain/.test(c)
              ? "Este endereço ainda não foi autorizado no Firebase, em Authentication > Configurações > Domínios autorizados."
              : /operation-not-allowed|configuration-not-found/.test(c)
                ? "O login com Google ainda não foi ativado no Firebase."
                : "Não foi possível entrar. Confira a internet e tente de novo.",
      );
    }
    b.disabled = false;
  }
  function pinta(foco) {
    if (S.v === "dados") preenche();
    if (S.v === "lista" || S.v === "poltrona") {
      const vb = voltaLeg();
      observa("compra", vb ? S.q.para : S.q.de, vb ? S.q.de : S.q.para, vb ? S.q.volta : S.q.ida, () =>
        atualizaCompra(),
      );
    }
    $("palco").innerHTML = V[S.v]();
    const at = ["lista", "poltrona", "dados", "bilhete"].indexOf(S.v);
    $("passos").innerHTML = ["Viagem", "Poltrona", "Passageiros e pagamento", "Bilhete"]
      .map((x, i) => `<li ${i === at ? 'aria-current="step"' : ""}>${x}</li>`)
      .join("");
    if (foco) {
      $("compra").scrollIntoView();
      $("palco").querySelector("h2").focus({ preventScroll: true });
    }
  }
  const vai = (v) => {
    S.v = v;
    pinta(1);
  };
  function refaz() {
    S.legs = [];
    S.trip = null;
    S.seats = [];
    S.nomes = [];
  }
  function campos() {
    $("origem").value = S.q.de;
    $("destino").value = S.q.para;
    $("ida").value = S.q.ida;
    $("volta").value = S.q.volta;
    $("ida").min = mais(0);
    $("ida").max = $("volta").max = mais(330);
    $("volta").min = S.q.ida;
  }

  // ---------- Administração ----------
  const A = { de: "São Paulo", para: "Rio de Janeiro", data: mais(1), id: "", n: 0, busca: "", conf: "" };
  const vendidas = (id) => {
    const m = new Map();
    for (const t of vendas())
      if (!t.canc)
        for (const l of t.legs)
          if (l.id === id) l.seats.forEach((n, i) => m.set(n, { t, nome: t.nomes[i] || "Sem nome" }));
    return m;
  };
  function abreViagem(id, n) {
    const [de, para, data] = id.split("|");
    Object.assign(A, { de, para, data, id, n: n || 0 });
  }
  function admTotais() {
    const at = vendas().filter((t) => !t.canc),
      pg = at.filter((t) => t.sit === "pago"),
      lug = at.reduce((s, t) => s + t.legs.reduce((x, l) => x + l.seats.length, 0), 0);
    $("adm-totais").innerHTML = [
      ["Compras ativas", at.length],
      ["Poltronas vendidas", lug],
      temFb
        ? ["Valor pago", R(pg.reduce((s, t) => s + t.total, 0))]
        : ["Valor das compras ativas", R(at.reduce((s, t) => s + t.total, 0))],
      temFb
        ? ["Aguardando pagamento", at.length - pg.length]
        : ["Compras canceladas", vendas().length - at.length],
    ]
      .map(([a, b]) => `<div><dt>${a}</dt><dd>${b}</dd></div>`)
      .join("");
  }
  function admMapa() {
    $("adm-de").value = A.de;
    $("adm-para").value = A.para;
    $("adm-data").value = A.data;
    observa("painel", A.de, A.para, A.data, () => admOk && admMapa());
    const ts = A.de !== A.para && A.data ? viagens(A.de, A.para, A.data, true) : [],
      t = ts.find((x) => x.id === A.id) || ts[0];
    $("adm-id").disabled = !t;
    $("adm-id").innerHTML = ts
      .map((x) => {
        const q = vendidas(x.id).size;
        return `<option value="${esc(x.id)}" ${x === t ? "selected" : ""}>${hm(x.ini)}, ${x.cl}${q ? ` (${q} vendida${q > 1 ? "s" : ""})` : ""}</option>`;
      })
      .join("");
    if (!t) {
      $("adm-mapa").innerHTML =
        `<p>${A.data ? "Escolha um destino diferente da origem." : "Escolha a data da viagem."}</p>`;
      return;
    }
    A.id = t.id;
    const k = K[t.cl],
      vend = vendidas(t.id),
      bl = temFb
        ? Object.entries(ocup[slug(t.id)] || {}).flatMap(([n, b]) => (b ? [+n] : []))
        : bloq[t.id] || [];
    const est = (n) =>
      vend.has(n) ? "vendida" : bl.includes(n) ? "bloqueada" : t.ex.includes(n) ? "exemplo" : "livre";
    const rot = { vendida: "vendida", bloqueada: "bloqueada", exemplo: "ocupada, exemplo", livre: "livre" };
    const qt = { vendida: 0, bloqueada: 0, exemplo: 0, livre: 0 };
    for (let n = 1; n <= k.l * k.c; n++) qt[est(n)]++;
    const h = mapa(k, (n) => {
      const e = est(n),
        v = vend.get(n);
      return `<button class="p a-${e}" id="as${n}" data-as="${n}" aria-pressed="${A.n === n}" aria-label="Poltrona ${n}, ${rot[e]}${v ? " para " + esc(v.nome) : ""}">${n}</button>`;
    });
    let det = "<p>Toque em uma poltrona para ver quem comprou, bloquear ou liberar.</p>";
    if (A.n) {
      const e = est(A.n),
        v = vend.get(A.n);
      det =
        `<h3>Poltrona ${A.n}</h3>` +
        (v
          ? `<p><b>${esc(v.nome)}</b><br>Código ${esc(v.t.cod)}<br>${selo(v.t)}${temFb ? "<br>" : ""}${PAG[v.t.pag] || "Pagamento não informado"}, compra de ${R(v.t.total)}</p>${chama(v.t)}<button data-acod="${esc(v.t.cod)}">Ver a compra</button>`
          : e === "bloqueada"
            ? '<p>Bloqueada. Não aparece para venda.</p><button class="go" data-ablo="1">Liberar poltrona</button>'
            : e === "exemplo"
              ? "<p>Ocupada pelos dados de exemplo do site. Não há comprador registrado.</p>"
              : '<p>Livre para venda.</p><button data-ablo="1">Bloquear poltrona</button>');
    }
    $("adm-mapa").innerHTML =
      `<div class="duas"><div><p><b>${esc(t.de)} → ${esc(t.para)}</b><br>${dia(t.ini)}, ${hm(t.ini)}, ${t.cl}</p><ul class="legenda">${[
        ["vendida", "Vendidas"],
        ["livre", "Livres"],
        ["bloqueada", "Bloqueadas"],
        ["exemplo", "Ocupadas (exemplo)"],
      ]
        .map(([e, x]) => `<li><i class="a-${e}"></i>${x}: <b>${qt[e]}</b></li>`)
        .join("")}</ul><div class="bus"><div class="frente s">Frente do ônibus</div>${h}</div></div>
      <aside class="resumo"><div aria-live="polite">${det}</div><h3 class="sep">Passageiros desta viagem</h3>${
        vend.size
          ? `<ul class="pass">${[...vend]
              .sort((a, b) => a[0] - b[0])
              .map(([n, v]) => `<li><b>${n}</b><span>${esc(v.nome)}</span><small>${esc(v.t.cod)}</small></li>`)
              .join("")}</ul>`
          : "<p>Nenhuma poltrona vendida nesta viagem.</p>"
      }</aside></div>`;
  }
  const chao = (s) =>
    String(s)
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase();
  const vencidas = () => vendas().filter((t) => t.sit === "aguardando" && t.em && t.em < Date.now() - 864e5);
  function admCompras() {
    const b = chao(A.busca.trim()),
      ls = vendas().filter((t) => !b || chao(t.cod + " " + t.nomes.join(" ") + " " + (t.zap ? t.zap + " " + zapTxt(t.zap) : "")).includes(b));
    // Reservas antigas sem pagamento seguram poltronas à toa.
    const velhas = temFb ? vencidas() : [];
    $("adm-velhas").innerHTML = velhas.length
      ? `<div class="envio"><b>${velhas.length === 1 ? "1 compra está" : velhas.length + " compras estão"} há mais de 24 horas sem pagamento</b><p>${A.velhas ? "Cancelar todas e liberar as poltronas? Não dá para desfazer." : "Elas seguram poltronas que poderiam ser vendidas."}</p><div class="acts">${A.velhas ? '<button class="go" data-velhas="sim">Confirmar cancelamento</button><button data-velhas="nao">Manter</button>' : '<button data-velhas="ver">Cancelar e liberar poltronas</button>'}</div></div>`
      : "";
    $("adm-compras").innerHTML = ls.length
      ? `<div class="rola"><table><thead><tr><th>Código</th><th>Passageiros</th><th>Viagem e poltronas</th><th>Pagamento</th><th>Situação</th></tr></thead><tbody>${ls
          .map((t) => {
            const dev = Math.round(t.total * 0.95),
              cod = esc(t.cod);
            return `<tr class="${t.canc ? "cancelada" : ""}"><td><b>${cod}</b><br><small>${t.em ? new Date(t.em).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }) : "Data não registrada"}</small></td><td data-t="Passageiros">${t.nomes.map(esc).join("<br>")}<br>${t.zap ? `<small>${zapTxt(t.zap)}</small><br>${chama(t)}` : "<small>WhatsApp não informado</small>"}</td><td data-t="Viagem e poltronas">${t.legs
              .map(
                (l) =>
                  `<div class="trecho">${esc(l.de)} → ${esc(l.para)}<br><small>${new Date(l.ini).toLocaleDateString("pt-BR", { timeZone })}, ${hm(l.ini)}, ${esc(l.cl)}, poltrona${l.seats.length > 1 ? "s" : ""} ${l.seats.map(esc).join(", ")}</small>${l.id ? `<br><button class="mini" data-aver="${esc(l.id)}" data-n="${t.canc ? 0 : +l.seats[0]}">Ver no ônibus</button>` : ""}</div>`,
              )
              .join("")}</td><td data-t="Pagamento">${R(t.total)}<br><small>${PAG[t.pag] || ""}</small>${temFb && t.sit === "aguardando" && !confere(t) ? '<br><b class="alerta">Valor ou viagem diferente da tabela atual. Confira antes de aceitar.</b>' : ""}</td><td data-t="Situação">${
              t.canc
                ? `${selo(t) || "Cancelada"}<br><small>${temFb ? (t.pagoAntes ? `Já estava paga. Devolver ${R(dev)}` : "Sem pagamento a devolver") : `Reembolso simulado de ${R(dev)}`}</small>`
                : A.conf === t.cod
                  ? `${temFb && t.sit !== "pago" ? "Cancelar" : `Devolver ${R(dev)}`} e liberar as poltronas?<br><button class="mini go" data-asim="${cod}">Confirmar cancelamento</button> <button class="mini" data-anao="1">Manter</button>`
                  : `${temFb ? `${selo(t)}<br><button class="mini${t.sit === "pago" ? "" : " go"}" data-asit="${esc(t.id)}" data-v="${t.sit === "pago" ? "aguardando" : "pago"}">${t.sit === "pago" ? "Desfazer pagamento" : "Marcar como pago"}</button> ` : "Ativa<br>"}<button class="mini" data-acan="${cod}">Cancelar compra</button>`
            }</td></tr>`;
          })
          .join("")}</tbody></table></div>`
      : `<p>${vendas().length ? "Nenhuma compra encontrada com essa busca." : `Nenhuma compra ainda. Quando alguém concluir uma compra${temFb ? "" : " neste navegador"}, ela aparece aqui.`}</p>`;
  }
  // Mostra o erro se a gravação na nuvem falhar. A tela se atualiza sozinha quando dá certo.
  function grava(p) {
    $("adm-erro").textContent = "";
    p.catch((e) => {
      console.error(e);
      $("adm-erro").textContent = "Não foi possível salvar. Confira a internet e tente de novo.";
      $("adm-erro").scrollIntoView({ block: "center" });
    });
  }
  function admAcesso(erro) {
    const novoAdm = admins?.length === 0;
    $("adm-login").hidden = admOk;
    $("adm-so").hidden = admOk || !temFb;
    $("adm-titulo").textContent = novoAdm ? "Cadastro do administrador" : "Entrar";
    $("adm-ajuda").textContent = novoAdm
      ? "Primeiro acesso: crie a conta que vai administrar o site. Só é possível fazer isso uma vez."
      : "Use o e-mail e a senha do administrador.";
    $("adm-conf").hidden = !novoAdm;
    $("adm-esqueci").hidden = novoAdm;
    $("adm-senha").autocomplete = novoAdm ? "new-password" : "current-password";
    if (!cadastrando) $("adm-login").querySelector("button").textContent = novoAdm ? "Criar conta" : "Entrar";
    $("adm-painel").hidden = !admOk;
    $("adm-sair").hidden = !temFb;
    $("adm-origem").textContent =
      "Veja os lugares de cada ônibus e quem comprou. " +
      (temFb
        ? `Aparecem as compras de todos os clientes${todas.length >= MAXC ? `, só as ${MAXC} mais recentes` : ""}.`
        : "Aparecem as compras feitas neste navegador.");
    if (erro !== undefined) $("adm-erro").textContent = erro;
  }
  let paraTodas = null, // desliga a escuta de todas as compras
    paraMinhas = null,
    paraEquipe = null,
    masters = [], // administradores que podem cadastrar outros, além do principal
    equipe = {}, // nome e e-mail dos administradores
    eqConf = ""; // administrador que está para ser retirado
  // O principal é o primeiro da lista. Só ele escolhe quem é master.
  const ehPrincipal = (id) => !!id && id === admins?.[0];
  const ehMaster = (id) => ehPrincipal(id) || masters.includes(id);
  function admEquipe() {
    $("eq").hidden = !temFb;
    if (!temFb || !admins) return;
    const meu = usuario?.uid,
      dono = ehPrincipal(meu),
      posso = ehMaster(meu);
    $("eq-novo").hidden = !posso;
    $("eq-op").hidden = !dono;
    $("eq-lista").innerHTML = `<ul class="zaps">${admins
      .map((id, i) => {
        const eu = id === meu,
          p = equipe[id] || {},
          m = ehMaster(id),
          email = String(p.email || (eu && usuario.email) || "");
        // Um master só mexe em administradores comuns; o principal mexe em todos.
        const acao =
          eu || i === 0 || !posso || (m && !dono)
            ? ""
            : eqConf === id
              ? `<button class="mini go" data-eqsim="${esc(id)}">Confirmar retirada</button> <button class="mini" data-eqnao="1">Manter</button>`
              : `${dono ? `<button class="mini" data-eqm="${esc(id)}" data-v="${m ? 0 : 1}">${m ? "Tirar master" : "Tornar master"}</button> ` : ""}${email ? `<button class="mini" data-eqsenha="${esc(email)}">Reenviar e-mail da senha</button> ` : ""}<button class="mini" data-eqtira="${esc(id)}">Retirar</button>`;
        return `<li><span><b>${esc(p.nome || email || "Administrador")}</b>${eu ? " (você)" : ""}${m ? ` <span class="selo">${i === 0 ? "Master principal" : "Master"}</span>` : ""}${p.nome && email ? `<br>${esc(email)}` : ""}</span><span>${acao}</span></li>`;
      })
      .join("")}</ul>`;
  }
  $("eq-form").onsubmit = async (e) => {
    e.preventDefault();
    const nome = $("eq-nome").value.trim(),
      email = $("eq-email").value.trim().toLowerCase(),
      b = e.target.querySelector("button"),
      antigo = Object.entries(equipe).find(([, p]) => String(p?.email || "").toLowerCase() === email)?.[0],
      fala = (m) => ($("eq-msg").textContent = m),
      er = !nome
        ? "Escreva o nome do novo administrador."
        : !/^\S+@\S+\.\S+$/.test(email)
          ? "Escreva um e-mail válido."
          : admins.includes(antigo) || email === usuario.email?.toLowerCase()
            ? "Esta pessoa já é administradora."
            : "";
    fala(er);
    if (er) return;
    b.disabled = true;
    b.textContent = "Criando…";
    try {
      const foi = await nuvem.novoAdmin({
        nome,
        email,
        uid: antigo,
        master: ehPrincipal(usuario.uid) && $("eq-master").checked,
      });
      $("eq-form").reset();
      fala(
        foi
          ? `${nome} agora é administrador. Mandamos um e-mail para ${email} criar a senha. Peça para olhar também o spam.`
          : `${nome} agora é administrador, mas o e-mail da senha não saiu. Toque em Reenviar e-mail da senha.`,
      );
    } catch (x) {
      console.error(x);
      const c = x.code || "";
      fala(
        /email-already-in-use/.test(c)
          ? "Este e-mail já tem conta de cliente no site. Use outro e-mail para a administração."
          : /invalid-email/.test(c)
            ? "Escreva um e-mail válido."
            : /permission-denied/.test(c)
              ? "O Firebase recusou. Só um administrador master pode cadastrar outros."
              : "Não foi possível criar. Confira a internet e tente de novo.",
      );
    }
    b.disabled = false;
    b.textContent = "Criar administrador";
  };
  // Libera o painel só para quem entrou e está na lista de administradores.
  function confereAcesso() {
    if (cadastrando) return;
    const antes = admOk;
    admOk = !!usuario && !!admins?.includes(usuario.uid);
    // O cliente continua na conta dele; só não vê o painel.
    admAcesso(
      usuario && admins?.length && !admOk
        ? "Você está na conta de cliente. Para abrir o painel, entre com o e-mail e a senha da administração."
        : "",
    );
    if (admOk && !paraTodas)
      paraTodas = nuvem.ouveTodas(
        MAXC,
        (l) => {
          const vazio = !todas.length;
          todas = l.map(arruma);
          if (document.body.classList.contains("adm")) {
            admin();
            if (vazio && A.busca) $("adm-topo").scrollIntoView();
          }
        },
        (e) => {
          console.error(e);
          paraTodas = null;
          $("adm-erro").textContent = "Não foi possível carregar as compras. Confira se as regras novas do Firestore foram publicadas.";
        },
      );
    if (admOk && !paraEquipe)
      paraEquipe = nuvem.ouveEquipe(
        (e) => {
          equipe = e;
          admEquipe();
        },
        (e) => {
          console.error(e);
          paraEquipe = null;
        },
      );
    if (!admOk && paraEquipe) {
      paraEquipe();
      paraEquipe = null;
      equipe = {};
      eqConf = "";
      $("eq-msg").textContent = "";
    }
    if (admOk) {
      admEquipe();
      admZaps();
    }
    if (!admOk && paraTodas) {
      paraTodas();
      paraTodas = null;
      todas = [];
    }
    if (admOk && !antes && document.body.classList.contains("adm")) rota();
  }
  $("adm-login").onsubmit = async (e) => {
    e.preventDefault();
    const b = e.target.querySelector("button"),
      email = $("adm-email").value.trim(),
      senha = $("adm-senha").value,
      criar = admins?.length === 0,
      er = !/^\S+@\S+\.\S+$/.test(email)
        ? "Escreva um e-mail válido."
        : criar && senha.length < 10
          ? "Use uma senha com 10 caracteres ou mais."
          : criar && senha !== $("adm-senha2").value
            ? "As duas senhas estão diferentes."
            : !senha
              ? "Escreva a senha."
              : "";
    $("adm-erro").textContent = er;
    if (er) return;
    b.disabled = true;
    try {
      const n = await nuvemP;
      if (criar) {
        cadastrando = true;
        b.textContent = "Criando conta…";
        await n.cadastrar(email, senha);
        cadastrando = false;
        confereAcesso();
      } else await n.entrar(email, senha);
      $("adm-senha").value = $("adm-senha2").value = "";
    } catch (x) {
      console.error(x);
      if (cadastrando) {
        cadastrando = false;
        nuvem?.sair();
      }
      admAcesso();
      $("adm-erro").textContent = /permission-denied/.test(x.code || "")
        ? "O cadastro foi recusado. Já existe um administrador ou as regras do Firestore não foram publicadas."
        : /operation-not-allowed|configuration-not-found/.test(x.code || "")
          ? "Ative o login por E-mail/senha no Firebase, em Authentication."
          : /weak-password|password-does-not-meet/.test(x.code || "")
            ? "A senha precisa ter 10 caracteres ou mais. Se já tem conta, toque em Esqueci a senha para criar outra."
            : /credential|password|user-not-found|invalid-email/.test(x.code || "")
        ? "E-mail ou senha incorretos."
        : /too-many/.test(x.code || "")
          ? "Muitas tentativas. Espere alguns minutos."
          : "Não foi possível entrar. Confira a internet e a configuração do Firebase.";
    }
    b.disabled = false;
  };
  $("adm-esqueci").onclick = async () => {
    const email = $("adm-email").value.trim(),
      fala = (m) => ($("adm-erro").textContent = m);
    if (!/^\S+@\S+\.\S+$/.test(email)) {
      fala("Escreva seu e-mail acima e toque de novo em Esqueci a senha.");
      return $("adm-email").focus();
    }
    try {
      await (await nuvemP).mandaSenha(email);
      // Não diz se o e-mail tem conta, para não ajudar quem está tentando adivinhar.
      fala("Se este e-mail for de um administrador, ele vai receber uma mensagem para criar outra senha. Olhe também o spam.");
    } catch (x) {
      console.error(x);
      fala("Não foi possível enviar agora. Tente de novo em alguns minutos.");
    }
  };
  $("adm-sair").onclick = () => nuvem?.sair();
  function admZaps() {
    const igual = temFb || JSON.stringify(zaps) === JSON.stringify(zapsSite);
    $("zap-estado").innerHTML = auto
      ? "<b>Envio automático ligado.</b>"
      : "<b>Envio automático desligado.</b> Falta configurar o servidor. Enquanto isso, o cliente vê um botão para enviar pelo WhatsApp dele.";
    const mexe = !temFb || ehMaster(usuario?.uid);
    $("zap-form").hidden = !mexe;
    $("zap-lista").innerHTML =
      (zaps.length
        ? `<ul class="zaps">${zaps.map((z, i) => `<li><span><b>${esc(z.nome || "Atendente")}</b><br>${zapTxt(z.num)}</span><span>${mexe ? `<button class="mini" data-zdel="${i}">Remover</button>` : ""}</span></li>`).join("")}</ul>`
        : "<p>Nenhum número cadastrado. As compras não são enviadas por WhatsApp.</p>") +
      (igual
        ? ""
        : '<div class="envio"><b>Falta publicar esta lista</b><p>Por enquanto ela só vale neste navegador. Para valer para todos os clientes, baixe o config.js e coloque na pasta do site, no lugar do atual.</p><button class="go" data-zbaixa="1">Baixar config.js</button></div>');
  }
  function mudaZaps(l) {
    if (temFb) return grava(nuvem.salvaZaps(l));
    zaps = l;
    try {
      localStorage.setItem(KEYW, JSON.stringify(l));
    } catch {}
    admZaps();
  }
  $("zap-form").onsubmit = (e) => {
    e.preventDefault();
    const num = zapNum($("zap-num").value),
      er = !num
        ? "Escreva o número com DDD, por exemplo (11) 91234-5678."
        : zaps.some((z) => z.num === num)
          ? "Este número já está na lista."
          : "";
    $("zap-erro").textContent = er;
    if (er) return $("zap-num").focus();
    mudaZaps([...zaps, { nome: $("zap-nome").value.trim(), num }]);
    e.target.reset();
    $("zap-nome").focus();
  };
  function admin() {
    admAcesso();
    if (!admOk) return;
    admTotais();
    admZaps();
    admMapa();
    admCompras();
  }
  // Mantém a tela de compra em dia quando vendas ou bloqueios mudam.
  function atualizaCompra() {
    if (S.v === "poltrona" && S.trip) {
      const [de, pa, dt] = S.trip.id.split("|"),
        t = viagens(de, pa, dt).find((x) => x.id === S.trip.id);
      if (t) {
        S.trip = t;
        S.seats = S.seats.filter((n) => !t.oc.includes(n));
      } else {
        S.trip = null;
        S.seats = [];
        S.v = "lista";
      }
    }
    if (S.v === "lista" || S.v === "poltrona") pinta();
  }
  function rota(ev) {
    const conf = /^#conferir-([A-Z2-9]{6})$/.exec(location.hash),
      adm = location.hash === "#admin" || !!conf,
      ent = location.hash === "#entrar" && temFb,
      res = location.hash === "#reservas" && temFb,
      era = ["adm", "ent", "res"].some((c) => document.body.classList.contains(c));
    // Minhas compras só abre para quem entrou.
    if (res && !usuario && sabeUsuario) return void (location.hash = "entrar");
    document.body.classList.toggle("res", res);
    document.body.classList.toggle("adm", adm);
    document.body.classList.toggle("ent", ent);
    if (adm) {
      const u = vendas().find((t) => !t.canc && t.legs[0]?.id);
      if (conf) A.busca = $("adm-busca").value = conf[1];
      if (!A.id && u) abreViagem(u.legs[0].id);
      admin();
      scrollTo({ top: 0, behavior: "instant" });
      if (conf && admOk) $("adm-topo").scrollIntoView();
      else if (ev) $("admin").querySelector("h2").focus({ preventScroll: true });
    } else if (res) {
      recado = null;
      lista();
      scrollTo({ top: 0, behavior: "instant" });
      if (ev) $("reservas").querySelector("h2").focus({ preventScroll: true });
    } else if (ent) {
      conta();
      scrollTo({ top: 0, behavior: "instant" });
      if (ev) $("conta").querySelector("h2").focus({ preventScroll: true });
    } else if (era) {
      atualizaCompra();
      (document.getElementById(location.hash.slice(1)) || $("inicio")).scrollIntoView({ behavior: "instant" });
    }
  }
  $("adm-de").innerHTML = $("adm-para").innerHTML = Object.keys(C)
    .map((n) => `<option>${n}</option>`)
    .join("");
  for (const [i, c] of [
    ["adm-de", "de"],
    ["adm-para", "para"],
    ["adm-data", "data"],
    ["adm-id", "id"],
  ])
    $(i).onchange = (e) => {
      A[c] = e.target.value;
      if (c !== "id") A.id = "";
      A.n = 0;
      admMapa();
    };
  $("adm-busca").oninput = (e) => {
    A.busca = e.target.value;
    admCompras();
  };
  $("admin").addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    const d = b.dataset;
    if (d.zdel) mudaZaps(zaps.filter((_, i) => i !== +d.zdel));

    if (d.zbaixa) {
      const a = document.createElement("a");
      a.href = URL.createObjectURL(
        new Blob(
          [
            "// Números de WhatsApp que recebem as compras. Gerado na aba de administração.\nwindow.ROTA_CONFIG = " +
              JSON.stringify({ whatsapp: zaps }, null, 2) +
              ";\n",
          ],
          { type: "text/javascript" },
        ),
      );
      a.download = "config.js";
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1e4);
    }
    if (d.as) {
      A.n = A.n === +d.as ? 0 : +d.as;
      admMapa();
      $("as" + d.as).focus({ preventScroll: true });
      if (A.n && matchMedia("(max-width: 640px)").matches)
        $("adm-mapa").querySelector(".resumo").scrollIntoView({ block: "center" });
    }
    if (d.ablo && temFb)
      grava(nuvem.bloqueia(slug(A.id), A.n, !(A.n in (ocup[slug(A.id)] || {}))));
    else if (d.ablo) {
      const l = bloq[A.id] || [];
      bloq[A.id] = l.includes(A.n) ? l.filter((n) => n !== A.n) : [...l, A.n];
      if (!bloq[A.id].length) delete bloq[A.id];
      salvaBloq();
      admMapa();
      $("as" + A.n).focus({ preventScroll: true });
    }
    if (d.acod) {
      A.busca = $("adm-busca").value = d.acod;
      admCompras();
      $("adm-topo").scrollIntoView();
      $("adm-busca").focus({ preventScroll: true });
    }
    if (d.aver) {
      abreViagem(d.aver, +d.n);
      admMapa();
      $("adm-mapa").scrollIntoView();
    }
    if (d.acan || d.anao) {
      A.conf = d.acan || "";
      admCompras();
    }
    if (d.eqtira || d.eqnao) {
      eqConf = d.eqtira || "";
      admEquipe();
    }
    if (d.eqsim) {
      eqConf = "";
      grava(nuvem.tiraAdmin(d.eqsim));
      admEquipe();
    }
    if (d.eqm) grava(nuvem.mudaMaster(d.eqm, d.v === "1"));
    if (d.eqsenha)
      nuvem.mandaSenha(d.eqsenha).then(
        () => ($("eq-msg").textContent = `E-mail enviado para ${d.eqsenha}.`),
        (x) => {
          console.error(x);
          $("eq-msg").textContent = "Não foi possível enviar o e-mail. Tente de novo em alguns minutos.";
        },
      );
    if (d.velhas) {
      A.velhas = d.velhas === "ver";
      if (d.velhas === "sim") grava(Promise.all(vencidas().map((t) => nuvem.cancela(t))));
      admCompras();
    }
    if (d.asit) grava(nuvem.situacao(d.asit, d.v));
    if (d.asim) {
      const t = vendas().find((x) => x.cod === d.asim);
      A.conf = "";
      if (temFb) {
        admCompras();
        return t && grava(nuvem.cancela(t));
      }
      if (t) t.canc = true;
      salva();
      lista();
      admin();
    }
  });
  addEventListener("hashchange", rota);
  // Compras e bloqueios feitos em outra aba do mesmo navegador.
  addEventListener("storage", (e) => {
    if (temFb) return;
    if (e.key !== null && e.key !== KEY && e.key !== KEYB && e.key !== KEYW) return;
    try {
      const a = JSON.parse(localStorage.getItem(KEY));
      mem = Array.isArray(a) ? a : [];
    } catch {}
    leBloq();
    leZaps();
    lista();
    atualizaCompra();
    if (document.body.classList.contains("adm")) admin();
  });

  $("origem").innerHTML = $("destino").innerHTML = Object.entries(C)
    .map(([n, c]) => `<option value="${n}">${n}, ${c[2]}</option>`)
    .join("");
  $("rodas").innerHTML = [430, 725, 862]
    .map(
      (x) =>
        `<circle cx="${x}" cy="292" r="33" fill="#1b282b"/><circle cx="${x}" cy="292" r="18" fill="#c8d4d4"/><circle cx="${x}" cy="292" r="7" fill="#5d7073"/>`,
    )
    .join("");
  $("troca").onclick = () => {
    const a = $("origem").value;
    $("origem").value = $("destino").value;
    $("destino").value = a;
  };
  $("ida").onchange = () => {
    $("volta").min = $("ida").value;
  };
  $("busca").onsubmit = (e) => {
    e.preventDefault();
    const q = {
      de: $("origem").value,
      para: $("destino").value,
      ida: $("ida").value,
      volta: $("volta").value,
    };
    const er =
      q.de === q.para
        ? "Escolha um destino diferente da origem."
        : !q.ida || q.ida < mais(0)
          ? "Escolha uma data de ida a partir de hoje."
          : q.ida > mais(330) || q.volta > mais(330)
            ? "Escolha uma data nos próximos 11 meses."
          : q.volta && q.volta < q.ida
            ? "A volta precisa ser depois da ida."
            : "";
    $("erro").textContent = er;
    if (er) return;
    S.q = q;
    S.f = "";
    refaz();
    vai("lista");
  };
  $("palco").addEventListener("change", (e) => {
    const t = e.target;
    if (t.id === "f-classe" || t.id === "f-ordem") {
      S[t.id === "f-classe" ? "f" : "o"] = t.value;
      pinta();
      $(t.id).focus();
    }
    if (t.name === "pag") S.pag = t.value;
  });
  $("palco").addEventListener("input", (e) => {
    if (e.target.dataset.n) S.nomes[e.target.dataset.n] = e.target.value;
    if (e.target.id === "zap") S.zap = e.target.value;
  });
  $("palco").addEventListener("submit", async (e) => {
    e.preventDefault();
    const n = S.legs[0].seats.length;
    for (let i = 0; i < n; i++)
      if ((S.nomes[i] || "").trim().split(/\s+/).length < 2) {
        $("erro2").textContent = "Escreva nome e sobrenome de cada passageiro.";
        $("nome" + i).focus();
        return;
      }
    const zap = zapNum(S.zap || "");
    if (!zap) {
      $("erro2").textContent = "Escreva seu WhatsApp com DDD, por exemplo (11) 91234-5678.";
      $("zap").focus();
      return;
    }
    const tomada = S.legs.some((l) => {
      const [de, pa, dt] = l.id.split("|"),
        v = viagens(de, pa, dt).find((t) => t.id === l.id);
      return !v || l.seats.some((p) => v.oc.includes(p));
    });
    if (tomada) {
      $("erro2").textContent = "Uma das poltronas não está mais disponível. Toque em Recomeçar escolha.";
      return;
    }
    const L = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    do {
      S.cod = Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => L[b % L.length]).join("");
    } while (mem.some((t) => t.cod === S.cod));
    const nova = {
      cod: S.cod,
      em: Date.now(),
      zap,
      nomes: S.nomes.slice(0, n).map((x) => x.trim()),
      pag: S.pag,
      total: total(S.legs),
      legs: S.legs.map(({ oc, ex, livres, ...l }) => l),
    };
    if (temFb) {
      const b = $("fecha").querySelector(".resumo .go"),
        uid = usuario.uid;
      b.disabled = true;
      b.textContent = "Reservando…";
      try {
        const vagas = vagasDe(nova.legs),
          { em, ...dados } = nova;
        dados.legs = nova.legs.map((l) => ({ ...l, v: slug(l.id) }));
        const id = await nuvem.compra({ ...dados, uid, ini: nova.legs[0].ini }, vagas);
        Object.assign(nova, { id, uid, sit: "aguardando", lugares: vagas.map((v) => v.viagem + "_" + v.n) });
        perfil = { nome: perfil.nome || nova.nomes[0], zap };
        nuvem.salvaPerfil(uid, perfil).catch(console.error);
      } catch (x) {
        console.error(x);
        b.disabled = false;
        b.textContent = "Concluir demonstração";
        $("erro2").textContent =
          x.code === "poltrona-ocupada"
            ? "Uma das poltronas acabou de ser vendida. Toque em Recomeçar escolha."
            : x.code === "limite"
              ? "Você já tem 3 compras aguardando pagamento. Pague ou cancele uma delas para comprar de novo."
            : /permission-denied/.test(x.code || "")
              ? "A compra foi recusada. Atualize a página e escolha a viagem de novo. Se continuar, fale com a empresa."
              : "Não foi possível concluir. Confira a internet e tente de novo.";
        return;
      }
      mem = mem.filter((t) => t.id !== nova.id);
    }
    mem.unshift(nova);
    salva();
    lista();
    if (auto) enviaCompra(nova);
    vai("bilhete");

  });
  $("conta").addEventListener("submit", async (e) => {
    e.preventDefault();
    const nome = $("conta-nome").value.trim(),
      txt = $("conta-zap").value.trim(),
      zap = zapNum(txt),
      fala = (m) => ($("conta-msg").textContent = m);
    if (txt && !zap) return fala("Escreva o WhatsApp com DDD, por exemplo (11) 91234-5678.");
    try {
      await nuvem.salvaPerfil(usuario.uid, { nome, zap });
      perfil = { nome, zap };
      conta();
      fala("Dados salvos.");
    } catch (x) {
      console.error(x);
      fala("Não foi possível salvar. Confira a internet.");
    }
  });
  document.addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    const d = b.dataset;
    if (d.trip) {
      const [de, pa, dt] = d.trip.split("|");
      S.trip = viagens(de, pa, dt).find((t) => t.id === d.trip);
      S.seats = [];
      S.trip ? vai("poltrona") : pinta();
    }
    if (d.p) {
      const n = +d.p,
        lim = voltaLeg() ? S.legs[0].seats.length : MAX;
      if (S.seats.includes(n)) S.seats = S.seats.filter((x) => x !== n);
      else {
        if (S.seats.length >= lim) S.seats.shift();
        S.seats.push(n);
      }
      pinta();
      $("p" + n).focus({ preventScroll: true });
    }
    if (d.a === "lista") vai("lista");
    if (d.a === "refazer") {
      refaz();
      vai("lista");
    }
    if (d.a === "seguir") {
      S.legs.push({ ...S.trip, seats: [...S.seats].sort((x, y) => x - y) });
      S.trip = null;
      S.seats = [];
      vai(S.q.volta && S.legs.length === 1 ? "lista" : "dados");
      if (S.v === "dados" && temFb && !usuario) location.hash = "entrar";
    }
    if (d.a === "nova") {
      S = novo();
      campos();
      vai("lista");
    }
    if (d.can) {
      recado = null;
      conf = d.can;
      lista();
    }
    if (d.nao) {
      conf = "";
      lista();
    }
    if (d.aba) {
      aba = d.aba;
      conf = "";
      recado = null;
      lista();
      $("aba-" + aba).focus();
    }
    if (d.google) entraGoogle(b);
    if (d.csair) nuvem.sair();
    if (d.sim && temFb) {
      const t = mem.find((t) => t.cod === d.sim);
      conf = "";
      b.disabled = true;
      nuvem.cancela(t).then(() => {
        recado = { txt: `Compra ${t.cod} cancelada. As poltronas foram liberadas.` };
        lista();
      }, (x) => {
        console.error(x);
        lista("Não foi possível cancelar. Confira a internet e se ainda faltam mais de 3 horas para a saída.");
      });
    } else if (d.sim) {
      const t = mem.find((t) => t.cod === d.sim);
      t.canc = true;
      conf = "";
      salva();
      lista();
    }
    if (d.del) {
      mem = mem.filter((t) => t.cod !== d.del);
      salva();
      lista();
      if (S.cod === d.del) {
        S = novo();
        campos();
        pinta();
      }
    }
    if (d.copia)
      navigator.clipboard.writeText(d.copia).then(
        () => (b.textContent = "Copiado"),
        () => (b.textContent = "Selecione e copie"),
      );
  });
  if (location.protocol.startsWith("http"))
    fetch("api/status")
      .then((r) => (r.ok ? r.json() : {}))
      .then((s) => {
        auto = s.envio === true;
        if (document.body.classList.contains("adm")) admZaps();
      })
      .catch(() => {});
  nuvemP
    .then((n) => {
      if (!n) return;
      nuvem = n;
      n.ouveZaps((l) => {
        zaps = limpaZaps(l);
        if (S.v === "bilhete") pinta();
        if (admOk) admZaps();
      }, console.error);
      n.ouveAdmin((l, m) => {
        admins = l;
        masters = Array.isArray(m) ? m : [];
        confereAcesso();
      }, console.error);
      n.usuario(async (u) => {
        const troca = usuario?.uid !== u?.uid;
        usuario = u;
        sabeUsuario = true;
        confereAcesso();
        if (troca) {
          carregou = false;
          recado = null;
          aba = "prox";
          paraMinhas?.();
          paraMinhas = null;
          mem = [];
          perfil = {};
          conf = "";
          S.nomes = [];
          S.zap = "";
          if (S.v === "bilhete") S = novo();
        }
        if (u && troca) {
          try {
            perfil = await n.perfil(u.uid);
          } catch (e) {
            console.error(e);
          }
          if (usuario?.uid !== u.uid) return;
          paraMinhas = n.ouveMinhas(
            u.uid,
            (l) => {
              carregou = true;
              mem = l.map(arruma).sort((a, b) => (b.em || 0) - (a.em || 0));
              lista();
              if (S.v === "bilhete") pinta();
            },
            (e) => {
              console.error(e);
              lista("Não foi possível carregar suas compras. Atualize a página.");
            },
          );
        }
        lista();
        pinta();
        // Entrou pela tela de login: segue para a compra ou para as passagens.
        if (u && troca && entrando) location.hash = S.v === "dados" && S.legs.length ? "compra" : "reservas";
        entrando = false;
        if (!u && document.body.classList.contains("res")) rota();
      });
    })
    .catch(() => {
      document
        .querySelectorAll("[data-erro-login]")
        .forEach((p) => (p.textContent = "Não foi possível conectar. Confira a internet e atualize a página."));
      admAcesso("Não foi possível conectar ao Firebase. Confira a internet e o firebase-config.js.");
    });
  const inicia = (d) => {
      if (d && d.q && V[d.v]) S = d;
      campos();
      pinta();
      lista();
      rota();
    },
    hot = window.claude?.hot;
  hot?.snapshot?.(() => S);
  hot?.ready ? hot.ready(inicia) : inicia(hot?.data);
}
