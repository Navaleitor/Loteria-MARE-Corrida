/* Loterías Mare · Cantor
   Canta la baraja de 54 cartas y avisa la bonita de cada jugador.
   Funciona sin internet. Canta con pistas grabadas (audio/edu, audio/marta), que suenan como cualquier música
   y por eso salen por la bocina Bluetooth. También se puede elegir la voz del teléfono (plugin TextToSpeech
   en la app, speechSynthesis en un navegador), que además dice los nombres de los jugadores. */
(function () {
  "use strict";

  var CARTAS = ["El Gallo", "El Diablito", "La Dama", "El Catrín", "El Paraguas", "La Sirena", "La Escalera", "La Botella", "El Barril", "El Árbol", "El Melón", "El Valiente", "El Gorrito", "La Muerte", "La Pera", "La Bandera", "El Bandolón", "El Violoncello", "La Garza", "El Pájaro", "La Mano", "La Bota", "La Luna", "El Cotorro", "El Borracho", "El Negrito", "El Corazón", "La Sandía", "El Tambor", "El Camarón", "Las Jaras", "El Músico", "La Araña", "El Soldado", "La Estrella", "El Cazo", "El Mundo", "El Apache", "El Nopal", "El Alacrán", "La Rosa", "La Calavera", "La Campana", "El Cantarito", "El Venado", "El Sol", "La Corona", "La Chalupa", "El Pino", "El Pescado", "La Palma", "La Maceta", "El Arpa", "La Rana"];
  var COLORES_PAPEL = ["#e4007c", "#f7941d", "#ffc20e", "#00a651", "#00a3ad", "#6b2c91", "#d7263d"];
  var TOTAL = CARTAS.length;

  function $(id) { return document.getElementById(id); }
  function img(i) { return "img/" + (i + 1) + ".jpg"; }
  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function lista(a) { return a.length < 2 ? (a[0] || "") : a.slice(0, -1).join(", ") + " y " + a[a.length - 1]; }

  var guardado = {
    get: function (k, d) { try { var v = localStorage.getItem("mare_" + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set: function (k, v) { try { localStorage.setItem("mare_" + k, JSON.stringify(v)); } catch (e) {} }
  };

  /* ------------------------------ estado ------------------------------ */
  var jugadores = guardado.get("jugadores", []);
  var conf = { vel: guardado.get("vel", 4), rate: guardado.get("rate", 1), auto: guardado.get("auto", true), dNum: guardado.get("dNum", false), grab: guardado.get("grab", "edu"), voz: guardado.get("voz", "") };
  var mazo = [], pos = -1, corriendo = false, pausa = false, bloqueado = false, timer = null, turno = 0;
  var bonitaPos = -1; // posición de la carta donde salió la primera bonita de la corrida (solo esa se anuncia)

  /* ------------------------------ plugins nativos ------------------------------ */
  var Cap = window.Capacitor;
  var nativo = !!(Cap && Cap.isNativePlatform && Cap.isNativePlatform());
  function plugin(nombre) {
    if (!nativo) return null;
    return (Cap.Plugins && Cap.Plugins[nombre]) || (Cap.registerPlugin ? Cap.registerPlugin(nombre) : null);
  }
  var TTS = plugin("TextToSpeech");
  var Despierto = plugin("KeepAwake");
  function mantenerDespierto(si) {
    try {
      if (Despierto) { si ? Despierto.keepAwake() : Despierto.allowSleep(); }
      else if (si && navigator.wakeLock) { navigator.wakeLock.request("screen").catch(function () {}); }
    } catch (e) {}
  }

  /* ------------------------------ voz ------------------------------ */
  var synth = !TTS && window.speechSynthesis ? window.speechSynthesis : null;
  var voces = []; // {nombre, lang, idx}
  var GRABADAS = [{ id: "edu", nombre: "Edu" }, { id: "marta", nombre: "Marta" }];
  function esGrabada(id) { return GRABADAS.some(function (g) { return g.id === id; }); }
  if (conf.grab && !esGrabada(conf.grab)) conf.grab = GRABADAS[0].id; // voces de versiones anteriores

  function ordenarVoces(v) {
    var pref = function (l) { l = (l || "").toLowerCase().replace("_", "-"); return l === "es-mx" ? 0 : l === "es-us" ? 1 : l.indexOf("es") === 0 ? 2 : 9; };
    return v.filter(function (x) { return pref(x.lang) < 9; }).sort(function (a, b) { return pref(a.lang) - pref(b.lang); });
  }
  function pintarVoces() {
    var hay = TTS || synth;
    $("voz").innerHTML = GRABADAS.map(function (g) { return "<option value='" + g.id + "'>" + g.nombre + "</option>"; }).join("") +
      (hay ? "<option value=''>Voz del teléfono</option>" : "");
    if (!hay && !conf.grab) conf.grab = GRABADAS[0].id;
    $("voz").value = conf.grab;
  }
  function cargarVoces() {
    if (TTS) {
      TTS.getSupportedVoices().then(function (r) {
        voces = ordenarVoces((r.voices || []).map(function (v, i) { return { nombre: v.name, lang: v.lang, idx: i }; }));
        pintarVoces();
      }).catch(pintarVoces);
    } else if (synth) {
      var todas = synth.getVoices();
      voces = ordenarVoces(todas.map(function (v, i) { return { nombre: v.name, lang: v.lang, idx: i, v: v }; }));
      pintarVoces();
    } else pintarVoces();
  }
  // La voz del teléfono: la que se haya elegido en una versión anterior o, si no, la primera en español (México va antes).
  function vozElegida() { return voces.find(function (v) { return v.nombre === conf.voz; }) || voces[0] || null; }

  /* Pistas grabadas. "fondo" es un ruido casi inaudible que suena entre carta y carta: mantiene abierto el canal
     de audio para que la bocina Bluetooth no se duerma y se coma el principio de la siguiente carta. */
  var pista = new Audio(), fondo = new Audio("audio/fondo.mp3"), tFondo = null, tArranque = null;
  fondo.loop = true; pista.preload = "auto";
  function tocar(a) { var p = a.play(); return p && p.catch ? p : Promise.resolve(); }
  function abrirCanal() { // devuelve cuántos ms esperar a que despierte la bocina
    var dormida = fondo.paused;
    clearTimeout(tFondo); tFondo = setTimeout(function () { fondo.pause(); }, 30000);
    if (dormida) tocar(fondo).catch(function () {});
    return dormida ? 600 : 0;
  }
  // Toca las pistas una tras otra. Llama a fin(true) al terminar, o a fin(false) si alguna no se pudo tocar.
  function tocarPistas(nombres, fin) {
    var k = 0, vigia = null;
    function cerrar(ok) { clearTimeout(vigia); pista.onended = pista.onerror = null; fin(ok); }
    function siguiente() {
      clearTimeout(vigia);
      if (k >= nombres.length) { cerrar(true); return; }
      vigia = setTimeout(function () { cerrar(true); }, 6000); // por si el sistema nunca avisa que terminó
      pista.src = "audio/" + conf.grab + "/" + nombres[k++] + ".mp3";
      pista.defaultPlaybackRate = pista.playbackRate = +conf.rate;
      tocar(pista).catch(function (e) { if (e && e.name === "NotAllowedError") cerrar(false); });
    }
    callarPista = function () { clearTimeout(vigia); pista.onended = pista.onerror = null; pista.pause(); };
    pista.onended = siguiente; pista.onerror = function () { cerrar(false); };
    tArranque = setTimeout(siguiente, abrirCanal());
  }
  var callarPista = function () {};

  function callar() {
    clearTimeout(tArranque); callarPista();
    try { if (TTS) TTS.stop(); else if (synth) synth.cancel(); } catch (e) {}
  }
  // Dice una frase con la voz elegida. "pistas" son sus grabaciones; "resto" (opcional) es lo que no está
  // grabado (nombres de jugadores fuera de la lista): lo dice la voz del teléfono después de las pistas.
  function decir(texto, pistas, fin, resto) {
    callar();
    if (!conf.grab) { hablar(texto, fin); return; }
    tocarPistas(pistas, function (ok) {
      if (!ok) hablar(texto, fin);
      else if (resto && (TTS || synth)) hablar(resto, fin);
      else if (fin) fin();
    });
  }
  // Voz del teléfono. Llama a fin() cuando termina (o si falla). El "turno" evita que una voz vieja dispare la siguiente carta.
  function hablar(texto, fin) {
    var hecho = false;
    var listo = function () { if (!hecho) { hecho = true; clearTimeout(red); if (fin) fin(); } };
    var red = setTimeout(listo, texto.length * 120 / conf.rate + 2500); // por si el sistema nunca avisa
    var v = vozElegida();
    if (TTS) {
      callar();
      var op = { text: texto, lang: v ? v.lang : "es-MX", rate: conf.rate, pitch: 1, volume: 1, category: "playback", queueStrategy: 0 };
      if (v) op.voice = v.idx;
      TTS.speak(op).then(listo, listo);
    } else if (synth) {
      synth.cancel();
      var u = new SpeechSynthesisUtterance(texto);
      u.lang = v ? v.lang : "es-MX"; u.rate = conf.rate;
      if (v && v.v) u.voice = v.v;
      u.onend = listo; u.onerror = listo;
      synth.speak(u);
    } else setTimeout(listo, 1200);
  }

  // Pistas que dicen un nombre ("Tía Lupita" -> x-tia, x-lupita; "Mesa 3" -> x-mesa, n3), o null si le falta alguna palabra.
  var CON_PISTA = {};
  NOMBRES_GRABADOS.forEach(function (n) { CON_PISTA[normal(n)] = true; });
  function pistasDeNombre(nombre) {
    var w = normal(nombre).split(" "), r = [], k = 0;
    while (k < w.length) {
      var dos = w.slice(k, k + 2).join(" ");
      if (k + 1 < w.length && CON_PISTA[dos] === true) { r.push("x-" + dos.replace(" ", "-")); k += 2; }
      else if (CON_PISTA[w[k]] === true) r.push("x-" + w[k++]);
      else if (/^[1-9]\d?$/.test(w[k]) && +w[k] <= CARTAS.length) r.push("n" + w[k++]);
      else return null;
    }
    return r;
  }
  // «Bonita de Ana y de Luis»: primero los nombres grabados; los demás quedan en "resto" para la voz del teléfono.
  function anunciarBonita(due) {
    var pistas = [], faltan = [];
    due.forEach(function (n) {
      var p = pistasDeNombre(n);
      if (p) pistas = pistas.concat(pistas.length ? "yde" : "bonitade", p); else faltan.push(n);
    });
    return { resto: faltan.length ? (pistas.length ? "Y de " : "De ") + lista(faltan) + "." : "", pistas: pistas.length ? pistas : ["bonita"] };
  }

  // Dueños de la bonita de la carta en la posición p, pero solo si es la primera bonita de la corrida.
  function duenos(p) {
    if (p < 0 || (bonitaPos >= 0 && bonitaPos !== p)) return [];
    var i = mazo[p];
    return jugadores.filter(function (j) { return j.b === i; }).map(function (j) { return j.n; });
  }
  function frase(i) {
    var due = duenos(pos);
    var t = (conf.dNum ? (i + 1) + ". " : "") + CARTAS[i] + ".";
    if (due.length) t += " ¡Bonita de " + lista(due) + "!";
    return t;
  }
  function decirCarta(i, fin) {
    var due = duenos(pos), b = due.length ? anunciarBonita(due) : { pistas: [], resto: "" };
    decir(frase(i), (conf.dNum ? ["n" + (i + 1)] : []).concat("c" + (i + 1), b.pistas), fin, b.resto);
  }

  /* ------------------------------ pantalla ------------------------------ */
  function mostrar(i, animar) {
    var c = $("carta");
    if (i == null) {
      $("cImg").hidden = true; $("dorso").hidden = false; $("nom").textContent = ""; $("bon").textContent = "";
    } else {
      $("cImg").src = img(i); $("cImg").alt = CARTAS[i]; $("cImg").hidden = false; $("dorso").hidden = true;
      $("nom").textContent = (i + 1) + " · " + CARTAS[i];
      var due = duenos(pos);
      $("bon").textContent = due.length ? "Bonita de " + lista(due) : "";
      if (animar) { c.classList.remove("pop"); void c.offsetWidth; c.classList.add("pop"); }
    }
    var lis = document.querySelectorAll(".jug li");
    for (var k = 0; k < lis.length; k++) lis[k].classList.toggle("hit", i != null && pos === bonitaPos && +lis[k].dataset.b === i);
  }
  function pintarTablero() {
    var salidas = {}, ult = pos >= 0 ? mazo[pos] : -1;
    for (var k = 0; k <= pos; k++) salidas[mazo[k]] = 1;
    $("tab").innerHTML = CARTAS.map(function (n, i) {
      return "<figure class='" + (salidas[i] ? "on" : "") + (i === ult ? " ult" : "") + "'><img src='" + img(i) + "' alt='" + esc(n) + "' loading='lazy'><figcaption>" + (i + 1) + "</figcaption></figure>";
    }).join("");
    $("cnt").textContent = (pos + 1) + " / " + TOTAL;
  }
  function botones() {
    $("bStart").textContent = corriendo ? "Barajar de nuevo" : "Comenzar corrida";
    $("bPause").disabled = !corriendo; $("bPause").textContent = pausa ? "Reanudar" : "Pausar";
    $("bNext").disabled = !corriendo; $("bRep").disabled = pos < 0;
    $("bUndo").disabled = !corriendo || pos < 1; $("bLot").disabled = !corriendo;
  }
  function estado(t) { $("est").textContent = t; }

  /* ------------------------------ juego ------------------------------ */
  function barajar() {
    var a = CARTAS.map(function (_, i) { return i; });
    for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)); var t = a[i]; a[i] = a[j]; a[j] = t; }
    return a;
  }
  function programarSiguiente(t) {
    if (t === turno && corriendo && !pausa && conf.auto) timer = setTimeout(cantar, conf.vel * 1000);
  }
  function cantar() {
    clearTimeout(timer);
    if (pos >= TOTAL - 1) { terminar("Se acabó la baraja. ¿Nadie hizo lotería?"); decir("Se acabó la baraja.", ["acabo"]); return; }
    pos++;
    var i = mazo[pos], t = ++turno;
    if (bonitaPos < 0 && jugadores.some(function (j) { return j.b === i; })) bonitaPos = pos;
    mostrar(i, true); pintarTablero(); botones();
    estado("Carta " + (pos + 1) + " de " + TOTAL);
    decirCarta(i, function () { programarSiguiente(t); });
  }
  function comenzar() {
    mazo = barajar(); pos = -1; bonitaPos = -1; corriendo = true; pausa = false;
    bloquear(true); mantenerDespierto(true); $("mLot").classList.remove("show");
    cantar();
  }
  function detener() { clearTimeout(timer); turno++; callar(); }
  function terminar(msg) {
    detener(); corriendo = false; pausa = false;
    estado(msg); bloquear(false); botones(); mantenerDespierto(false);
  }

  /* ------------------------------ jugadores ------------------------------ */
  function opciones(sel) {
    return CARTAS.map(function (n, i) { return "<option value='" + i + "'" + (i === sel ? " selected" : "") + ">" + (i + 1) + ". " + n + "</option>"; }).join("");
  }
  function bloquear(b) { bloqueado = b; $("candado").hidden = !b; pintarJugadores(); }
  function pintarJugadores() {
    var dis = bloqueado ? " disabled" : "";
    $("jug").innerHTML = jugadores.map(function (j, k) {
      return "<li data-b='" + j.b + "'><img src='" + img(j.b) + "' alt=''><span class='n'>" + esc(j.n) + "</span>" +
        "<select data-k='" + k + "' aria-label='Bonita de " + esc(j.n) + "'" + dis + ">" + opciones(j.b) + "</select>" +
        "<button class='boton x' data-del='" + k + "' aria-label='Quitar a " + esc(j.n) + "'" + dis + ">×</button></li>";
    }).join("");
    $("vacio").hidden = jugadores.length > 0;
    var campos = $("fAdd").querySelectorAll("input,select,button");
    for (var k = 0; k < campos.length; k++) campos[k].disabled = bloqueado;
    if (pos >= 0) mostrar(mazo[pos], false);
    guardado.set("jugadores", jugadores);
  }

  /* ------------------------------ eventos ------------------------------ */
  /* Buscar la bonita escribiendo: por nombre (sin acentos ni "el/la/las") o por número. */
  function normal(s) { return String(s).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim(); }
  var NOMBRES = CARTAS.map(function (n) { return normal(n).replace(/^(el|la|las|los) /, ""); });
  function buscarCartas(q) {
    q = normal(q).replace(/^(el|la|las|los) /, "");
    var todas = CARTAS.map(function (_, i) { return i; });
    if (!q) return todas;
    if (/^\d+$/.test(q)) { var n = +q; return n >= 1 && n <= TOTAL ? [n - 1] : []; }
    var empiezan = todas.filter(function (i) { return NOMBRES[i].indexOf(q) === 0; });
    var contienen = todas.filter(function (i) { return NOMBRES[i].indexOf(q) > 0; });
    return empiezan.concat(contienen);
  }
  function filtrarBonita() {
    var actual = +$("jBon").value, idx = buscarCartas($("jBus").value), sel = $("jBon");
    sel.innerHTML = idx.map(function (i) { return "<option value='" + i + "'>" + (i + 1) + ". " + CARTAS[i] + "</option>"; }).join("");
    if (idx.length) sel.value = $("jBus").value.trim() ? idx[0] : (idx.indexOf(actual) >= 0 ? actual : idx[0]);
    var nada = !idx.length;
    $("jSin").hidden = !nada; $("jAdd").disabled = nada || bloqueado; sel.disabled = nada || bloqueado;
    vistaBonita();
  }
  function vistaBonita() {
    var v = $("jBon").value;
    $("jPrev").hidden = v === ""; if (v !== "") $("jPrev").src = img(+v);
  }
  $("jBus").addEventListener("input", filtrarBonita);
  $("jBus").addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); $("jBus").blur(); } });
  $("jBon").addEventListener("change", vistaBonita);

  $("fAdd").addEventListener("submit", function (e) {
    e.preventDefault();
    var n = $("jNom").value.trim();
    if (!n) { $("jNom").focus(); return; }
    if (bloqueado || $("jBon").value === "") return;
    jugadores.push({ n: n, b: +$("jBon").value });
    $("jNom").value = ""; $("jBus").value = ""; filtrarBonita(); pintarJugadores(); $("jNom").focus();
  });
  $("jug").addEventListener("change", function (e) {
    var k = e.target.dataset.k;
    if (k != null && !bloqueado) { jugadores[+k].b = +e.target.value; pintarJugadores(); }
  });
  $("jug").addEventListener("click", function (e) {
    var k = e.target.dataset.del;
    if (k != null && !bloqueado) { jugadores.splice(+k, 1); pintarJugadores(); }
  });

  $("bStart").onclick = function () { detener(); if (corriendo) decir("Barajando de nuevo.", ["barajando"], comenzar); else decir("¡Corre y se va!", ["corre"], comenzar); };
  $("bPause").onclick = function () {
    pausa = !pausa;
    if (pausa) { detener(); estado("En pausa · carta " + (pos + 1) + " de " + TOTAL); }
    else cantar();
    botones();
  };
  $("bNext").onclick = function () { pausa = false; cantar(); };
  $("bRep").onclick = function () {
    if (pos < 0) return;
    clearTimeout(timer);
    var t = ++turno;
    decirCarta(mazo[pos], function () { programarSiguiente(t); });
  };
  $("bUndo").onclick = function () {
    if (pos < 1) return;
    detener(); pos--; pausa = true;
    if (pos < bonitaPos) bonitaPos = -1;
    mostrar(mazo[pos], true); pintarTablero(); botones();
    estado("En pausa · carta " + (pos + 1) + " de " + TOTAL);
  };
  $("bLot").onclick = function () {
    detener(); pausa = true; botones();
    decir("¡Lotería!", ["loteria"]); bloquear(false);
    estado("¡Lotería! Revisen la carta.");
    $("mLot").classList.add("show"); $("mNueva").focus();
  };
  $("mNueva").onclick = function () { $("mLot").classList.remove("show"); decir("¡Corre y se va!", ["corre"], comenzar); };
  $("mSeguir").onclick = function () { $("mLot").classList.remove("show"); bloquear(true); pausa = false; botones(); cantar(); };
  $("mVer").onclick = function () {
    $("mLot").classList.remove("show"); bloquear(false);
    estado("En pausa · cambien bonitas si quieren, luego «Reanudar» o «Barajar de nuevo».");
    $("tab").scrollIntoView({ behavior: "smooth" });
  };

  var vel = $("vel"), rate = $("rate");
  function textos() { $("velT").textContent = conf.vel + " s"; $("rateT").textContent = (+conf.rate).toFixed(1) + "×"; }
  vel.value = conf.vel; rate.value = conf.rate; $("auto").checked = conf.auto; $("dNum").checked = conf.dNum; textos();
  vel.oninput = function () { conf.vel = +vel.value; guardado.set("vel", conf.vel); textos(); };
  rate.oninput = function () { conf.rate = +rate.value; guardado.set("rate", conf.rate); textos(); };
  $("auto").onchange = function (e) {
    conf.auto = e.target.checked; guardado.set("auto", conf.auto);
    if (conf.auto && corriendo && !pausa) { clearTimeout(timer); timer = setTimeout(cantar, conf.vel * 1000); }
  };
  $("dNum").onchange = function (e) { conf.dNum = e.target.checked; guardado.set("dNum", conf.dNum); };
  $("voz").onchange = function () {
    conf.grab = $("voz").value; guardado.set("grab", conf.grab);
    if (corriendo && !pausa) return; // en plena corrida la voz nueva entra en la siguiente carta
    decir("La Estrella", ["c35"]);
  };
  document.addEventListener("visibilitychange", function () { if (!document.hidden && corriendo) mantenerDespierto(true); });

  /* ------------------------------ inicio ------------------------------ */
  (function papelPicado() {
    var cont = $("papel"), html = "";
    for (var i = 0; i < 30; i++) html += "<span class='bandera' style='color:" + COLORES_PAPEL[i % COLORES_PAPEL.length] + "'><svg viewBox='0 0 60 72' fill='currentColor'><use href='#bandera'></use></svg></span>";
    cont.innerHTML = html;
  })();
  $("jBon").innerHTML = opciones(34); vistaBonita();
  cargarVoces();
  if (synth && "onvoiceschanged" in synth) synth.onvoiceschanged = cargarVoces;
  mostrar(null); pintarTablero(); pintarJugadores(); botones();
})();
