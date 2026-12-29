// Ligação com o Firebase: contas, compras, poltronas ocupadas e números de WhatsApp.
// Quem pode ler e gravar cada coisa está em firestore.rules.
window.iniciaNuvem = async (cfg) => {
  const base = "https://www.gstatic.com/firebasejs/13.5.1/firebase-";
  const [A, U, F] = await Promise.all(["app", "auth", "firestore"].map((m) => import(base + m + ".js")));
  const app = A.initializeApp(cfg),
    auth = U.getAuth(app),
    db = F.getFirestore(app);
  auth.languageCode = "pt-BR";
  await auth.authStateReady();
  const zap = F.doc(db, "config", "whatsapp"),
    adm = F.doc(db, "config", "admin"),
    equipe = F.doc(db, "config", "equipe"),
    compras = F.collection(db, "compras"),
    lugares = F.collection(db, "lugares"),
    lista = (s) =>
      s.docs.map((d) => {
        const v = d.data({ serverTimestamps: "estimate" });
        return { ...v, id: d.id, em: v.em?.toMillis?.() };
      });

  return {
    usuario: (fn) => U.onAuthStateChanged(auth, fn),
    entrar: (email, senha) => U.signInWithEmailAndPassword(auth, email, senha),
    entrarGoogle() {
      const g = new U.GoogleAuthProvider();
      g.setCustomParameters({ prompt: "select_account" });
      return U.signInWithPopup(auth, g);
    },
    sair: () => U.signOut(auth),
    // Lista de administradores. Sem internet não responde "não existe".
    ouveAdmin: (fn, erro) =>
      F.onSnapshot(
        adm,
        (s) => (s.exists() || !s.metadata.fromCache) && fn(s.data()?.uids || [], s.data()?.master || []),
        erro,
      ),
    // Cria a conta (ou usa a que já existe com essa senha) e a registra como administradora.
    async cadastrar(email, senha) {
      let r;
      try {
        r = await U.createUserWithEmailAndPassword(auth, email, senha);
      } catch (e) {
        if (e.code !== "auth/email-already-in-use") throw e;
        r = await U.signInWithEmailAndPassword(auth, email, senha);
      }
      await F.setDoc(adm, { uids: [r.user.uid] });
    },
    // Nome e e-mail de cada administrador: { uid: { nome, email } }
    ouveEquipe: (fn, erro) => F.onSnapshot(equipe, (s) => fn(s.data() || {}), erro),
    // Cria a conta de um novo administrador e manda o e-mail para ele escolher a senha.
    // uid vem preenchido quando a pessoa já foi administradora antes.
    async novoAdmin({ nome, email, uid, master }) {
      const inclui = (id) => {
        const b = F.writeBatch(db),
          eu = auth.currentUser;
        b.set(equipe, { [eu.uid]: { email: eu.email }, [id]: { nome, email } }, { merge: true });
        b.update(adm, { uids: F.arrayUnion(id), ...(master && { master: F.arrayUnion(id) }) });
        return b.commit();
      };
      if (uid) await inclui(uid);
      else {
        // Uma segunda conexão cria a conta sem tirar você da sua.
        const app2 = A.initializeApp(cfg, "novo-admin"),
          auth2 = U.initializeAuth(app2, { persistence: U.inMemoryPersistence });
        try {
          const senha = Array.from(crypto.getRandomValues(new Uint32Array(6)), (n) => n.toString(36)).join("-") + "Aa1!",
            r = await U.createUserWithEmailAndPassword(auth2, email, senha);
          try {
            await inclui(r.user.uid);
          } catch (e) {
            await r.user.delete().catch(() => {});
            throw e;
          }
        } finally {
          await A.deleteApp(app2).catch(() => {});
        }
      }
      return U.sendPasswordResetEmail(auth, email).then(
        () => true,
        (e) => (console.error(e), false),
      );
    },
    mandaSenha: (email) => U.sendPasswordResetEmail(auth, email),
    tiraAdmin: (uid) => F.updateDoc(adm, { uids: F.arrayRemove(uid), master: F.arrayRemove(uid) }),
    mudaMaster: (uid, sim) => F.updateDoc(adm, { master: sim ? F.arrayUnion(uid) : F.arrayRemove(uid) }),
    ouveZaps: (fn, erro) => F.onSnapshot(zap, (s) => fn(s.data()?.lista || []), erro),
    salvaZaps: (lista) => F.setDoc(zap, { lista }),

    // Dados do cliente
    perfil: async (uid) => (await F.getDoc(F.doc(db, "usuarios", uid))).data() || {},
    salvaPerfil: (uid, p) => F.setDoc(F.doc(db, "usuarios", uid), p),

    // Compras
    ouveMinhas: (uid, fn, erro) =>
      F.onSnapshot(F.query(compras, F.where("uid", "==", uid)), (s) => fn(lista(s)), erro),
    ouveTodas: (max, fn, erro) =>
      F.onSnapshot(F.query(compras, F.orderBy("em", "desc"), F.limit(max)), (s) => fn(lista(s)), erro),
    // Grava a compra e reserva as poltronas juntas: ou tudo dá certo, ou nada é gravado.
    // Cada conta tem 3 vagas para compras sem pagamento.
    async compra(dados, vagas) {
      const nova = F.doc(compras);
      await F.runTransaction(db, async (tx) => {
        const refs = vagas.map((v) => F.doc(lugares, v.viagem + "_" + v.n));
        for (const s of await Promise.all(refs.map((r) => tx.get(r))))
          if (s.exists()) throw Object.assign(new Error("Poltrona ocupada"), { code: "poltrona-ocupada" });
        let vaga = 0;
        for (const n of [1, 2, 3]) {
          const r = await tx.get(F.doc(db, "reservas", dados.uid + "_" + n));
          const c = r.exists() ? (await tx.get(F.doc(compras, r.data().c))).data() : null;
          if (!c || c.sit !== "aguardando" || c.ini < Date.now() - 6e4) {
            vaga = n;
            break;
          }
        }
        if (!vaga) throw Object.assign(new Error("Muitas reservas"), { code: "limite" });
        tx.set(nova, { ...dados, vaga, lugares: refs.map((r) => r.id), sit: "aguardando", em: F.serverTimestamp() });
        tx.set(F.doc(db, "reservas", dados.uid + "_" + vaga), { c: nova.id });
        refs.forEach((r, i) => tx.set(r, { ...vagas[i], c: nova.id }));
      });
      return nova.id;
    },
    // Cancela e libera as poltronas.
    cancela(t) {
      const b = F.writeBatch(db);
      b.update(F.doc(compras, t.id), { sit: "cancelada", pagoAntes: t.sit === "pago" });
      for (const l of t.lugares) b.delete(F.doc(lugares, l));
      return b.commit();
    },
    situacao: (id, sit) => F.updateDoc(F.doc(compras, id), { sit }),

    // Poltronas ocupadas das viagens de um dia
    ouveLugares: (viagens, fn, erro) =>
      F.onSnapshot(F.query(lugares, F.where("viagem", "in", viagens)), (s) => fn(s.docs.map((d) => d.data())), erro),
    bloqueia: (viagem, n, sim) => {
      const r = F.doc(lugares, viagem + "_" + n);
      return sim ? F.setDoc(r, { viagem, n, bloq: true }) : F.deleteDoc(r);
    },
  };
};
