/* Entrar al panel y cambiar la contraseña con el código. El usuario se entiende aunque la persona escriba
   el nombre del negocio, pegue el enlace de su página o ponga su correo, y el aviso dice qué revisar.
   La base simulada tiene una sola cuenta: alele-makeup. */
"use strict";
const { contexto, supabase, errores, basePanel, afirmar, igual, sinErrores } = require("./lib/comun");

const DOMINIO = "@clientes.eudigital.invalid";
const CLAVE = "clave-buena-1", NUEVA = "clave-nueva-22", CODIGO = "K7QM3XHP9TAD";

function cuenta() {
  const S = { entradas: [], libres: [], recuperar: [], clave: CLAVE };
  S.manejar = (q) => {
    if (q.url.includes("/auth/v1/token?grant_type=password")) {
      S.entradas.push(q.cuerpo);
      return q.cuerpo.email === "alele-makeup" + DOMINIO && q.cuerpo.password === S.clave
        ? { body: { access_token: "t", refresh_token: "r", expires_in: 3600, user: { id: "u1", email: q.cuerpo.email } } }
        : { status: 400, body: { code: 400, error_code: "invalid_credentials", msg: "Invalid login credentials" } };
    }
    if (q.url.includes("/rpc/eu_usuario_libre")) {
      // Como la base: «libre» si está bien escrito y ninguna página lo tiene
      S.libres.push(q.cuerpo.p_usuario);
      return { body: /^[a-z0-9]([a-z0-9-]{1,38}[a-z0-9])$/.test(q.cuerpo.p_usuario) && q.cuerpo.p_usuario !== "alele-makeup" };
    }
    if (q.url.includes("/rpc/eu_recuperar_clave")) {
      S.recuperar.push(q.cuerpo);
      const ok = q.cuerpo.p_usuario === "alele-makeup" && String(q.cuerpo.p_codigo).replace(/[^A-Za-z0-9]/g, "").toUpperCase() === CODIGO;
      if (ok) S.clave = q.cuerpo.p_clave;
      return { body: ok };
    }
    return basePanel(q, "bodegon");
  };
  return S;
}

async function abrir(base, S, ruta) {
  const ctx = await contexto();
  await supabase(ctx, S.manejar);
  const p = await ctx.newPage(), errs = errores(p);
  await p.goto(base + (ruta || "/panel/"), { waitUntil: "networkidle" });
  await p.waitForSelector("#usuario");
  return { ctx, p, errs };
}
// Envía el formulario y espera el aviso rojo (con el botón ya libre otra vez)
async function enviar(p) {
  await p.locator("form button[type=submit]").click();
  await p.waitForFunction(() => {
    const b = document.querySelector("form button[type=submit]"), e = document.querySelector("p.banda.rojo");
    return b && !b.disabled && e && !e.hidden && e.textContent.trim();
  }, null, { timeout: 8000 });
  return (await p.locator("p.banda.rojo").innerText()).replace(/\s+/g, " ").trim();
}
// En otro idioma el traductor cambia el texto justo después: se espera a que llegue el esperado
async function avisoEs(p, texto) {
  try { await p.waitForFunction((t) => (document.querySelector("p.banda.rojo") || {}).textContent === t, texto, { timeout: 4000 }); }
  catch (_) { igual((await p.locator("p.banda.rojo").textContent()), texto, "aviso"); }
}

module.exports = [
  {
    nombre: "Entrar: entiende el nombre del negocio, el enlace pegado y el correo, y dice qué revisar",
    fn: async (base) => {
      const S = cuenta();
      const { ctx, p, errs } = await abrir(base, S);
      try {
        igual(await p.locator("#usuario-ayuda").innerText(), "Es el que sale en el enlace de tu página: tiendo.store/?n=tu-usuario", "la ayuda dice dónde está el usuario");
        igual(await p.locator("#usuario").getAttribute("aria-describedby"), "usuario-ayuda", "el campo apunta a su ayuda");

        igual(await enviar(p), "Escribe tu usuario y tu contraseña.", "vacío");
        igual(S.entradas.length, 0, "vacío no le pregunta a la base");

        await p.fill("#usuario", "Maria@Gmail.com"); await p.fill("#clave", "lo-que-sea");
        igual(await enviar(p), "Tu usuario no es tu correo: es el que sale en el enlace de tu página.", "el correo personal");
        igual(S.entradas[0].email, "maria@gmail.com", "un correo va tal cual");

        await p.fill("#usuario", "Alele Makup");
        igual(await enviar(p), "No hay ninguna página con el usuario «alele-makup». Revísalo en el enlace de tu página.", "un usuario que no existe");
        igual(S.entradas[1].email, "alele-makup" + DOMINIO, "el nombre del negocio se vuelve usuario");
        igual(S.libres, ["alele-makup"], "pregunta si alguna página tiene ese usuario");

        await p.fill("#usuario", "alele-makeup"); await p.fill("#clave", "mala");
        igual(await enviar(p), "El usuario o la contraseña no son correctos.", "la contraseña mala con un usuario que existe");

        await p.fill("#usuario", "https://tiendo.store/?n=alele-makeup&cupon=AMIGO10"); await p.fill("#clave", CLAVE);
        await p.locator("form button[type=submit]").click();
        await p.waitForSelector(".pnl-nav-in", { timeout: 8000 });
        igual(S.entradas[S.entradas.length - 1].email, "alele-makeup" + DOMINIO, "el enlace pegado se vuelve usuario");
        const guardada = await p.evaluate(() => JSON.parse(localStorage.getItem("eu:panel") || "null"));
        afirmar(guardada && guardada.token === "t" && guardada.uid === "u1", "la sesión queda guardada en el teléfono");
        sinErrores(errs, "la entrada");
      } finally { await ctx.close(); }
    },
  },
  {
    nombre: "Recuperar la contraseña: usa el usuario limpio, avisa si no hay página y entra con la nueva",
    fn: async (base) => {
      const S = cuenta();
      const { ctx, p, errs } = await abrir(base, S);
      try {
        await p.fill("#usuario", "Alele Makeup");
        await p.getByRole("button", { name: "Cámbiala con tu código" }).click();
        await p.waitForSelector("#r-usuario");
        igual(await p.inputValue("#r-usuario"), "alele-makeup", "llega el usuario ya limpio");
        igual(await p.locator("#r-usuario-ayuda").innerText(), "Es el que sale en el enlace de tu página: tiendo.store/?n=tu-usuario", "la ayuda");
        const llenar = async (u, cod) => { await p.fill("#r-usuario", u); await p.fill("#r-codigo", cod); await p.fill("#r-clave", NUEVA); await p.fill("#r-repite", NUEVA); };

        await llenar("maria@gmail.com", "K7QM-3XHP-9TAD");
        igual(await enviar(p), "Tu usuario no es tu correo: es el que sale en el enlace de tu página.", "el correo personal");
        igual(S.recuperar.length, 0, "el correo no gasta uno de los intentos");

        await llenar("   ", "K7QM-3XHP-9TAD");
        igual(await enviar(p), "Escribe tu usuario.", "vacío");

        await llenar("Alele Makup", "K7QM-3XHP-9TAD");
        igual(await enviar(p), "No hay ninguna página con el usuario «alele-makup». Revísalo en el enlace de tu página.", "un usuario que no existe");
        igual(S.recuperar[0].p_usuario, "alele-makup", "manda el usuario limpio");

        await llenar("alele-makeup", "AAAA-BBBB-CCCC");
        igual(await enviar(p), "El usuario o el código no son correctos.", "el código malo");

        await llenar("https://alele-makeup.tiendo.store/", "k7qm-3xhp-9tad");
        await p.locator("form button[type=submit]").click();
        await p.waitForSelector(".pnl-nav-in", { timeout: 8000 });
        igual(S.recuperar[S.recuperar.length - 1].p_usuario, "alele-makeup", "el enlace de la página se vuelve usuario");
        const ultima = S.entradas[S.entradas.length - 1];
        igual([ultima.email, ultima.password], ["alele-makeup" + DOMINIO, NUEVA], "entra con la contraseña nueva");
        sinErrores(errs, "recuperar la contraseña");
      } finally { await ctx.close(); }
    },
  },
  {
    nombre: "Entrar en inglés: la ayuda del usuario y los avisos nuevos salen traducidos",
    fn: async (base) => {
      const S = cuenta();
      const { ctx, p, errs } = await abrir(base, S, "/panel/?lang=en");
      try {
        igual(await p.locator("#usuario-ayuda").innerText(), "It's the one in your page's link: tiendo.store/?n=your-username", "la ayuda");
        await p.fill("#usuario", "Alele Makup"); await p.fill("#clave", "x");
        await enviar(p);
        await avisoEs(p, "There's no page with the username “alele-makup”. Check it in your page's link.");
        await p.fill("#usuario", "maria@gmail.com");
        await enviar(p);
        await avisoEs(p, "Your username isn't your email: it's the one in your page's link.");
        sinErrores(errs, "la entrada en inglés");
      } finally { await ctx.close(); }
    },
  },
];
