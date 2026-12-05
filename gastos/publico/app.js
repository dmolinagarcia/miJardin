// Cuentas Claras: interfaz sin compilar (módulos ES).
const $app = document.getElementById('app');
const $hoja = document.getElementById('hoja');
const estado = { yo: Number(localStorage.getItem('yo')) || null, personas: [], grupos: [], grupo: null, pestana: 'gastos', abierto: null };
const CATEGORIAS = ['🧾', '🍽️', '🛒', '🏠', '🚗', '✈️', '🎉', '💡', '🎬', '🎁'];

const esc = (t) => String(t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const euros = (c) => (c / 100).toLocaleString('es-ES', { style: 'currency', currency: 'EUR' });
const clase = (c) => (c > 0 ? 'positivo' : c < 0 ? 'negativo' : 'neutro');
const inicial = (p) => esc((p?.nombre || '?')[0].toUpperCase());
const avatar = (p, extra = '') => `<span class="avatar c${p?.color ?? 0} ${extra}" title="${esc(p?.nombre || '')}">${inicial(p)}</span>`;
const persona = (id) => estado.personas.find((p) => p.id === id) || estado.grupo?.miembros.find((p) => p.id === id);
const verbo = (id, tu, el) => (id === estado.yo ? tu : el);
const nombre = (id) => (id === estado.yo ? 'Tú' : persona(id)?.nombre ?? '?');

async function api(ruta, metodo = 'GET', cuerpo) {
  const r = await fetch('/api' + ruta, { method: metodo, headers: { 'Content-Type': 'application/json' }, body: cuerpo ? JSON.stringify(cuerpo) : undefined });
  const d = await r.json();
  if (!r.ok) throw new Error(d.error || 'Error');
  return d;
}

// ---------- Vistas ----------
function vistaEntrar() {
  $app.innerHTML = `<div class="entrar"><div style="font-size:56px">💸</div><h1>Cuentas Claras</h1>
    <p>Reparte gastos con amigos, pareja o compañeros de piso.<br>¿Quién eres?</p></div>
    <div class="lista">${estado.personas.map((p) => `<button class="fila" data-yo="${p.id}">${avatar(p)}<span class="cuerpo titulo">${esc(p.nombre)}</span></button>`).join('')}</div>
    <form class="entrar" data-nueva-persona><div class="campo"><label>O crea tu perfil</label><input name="nombre" placeholder="Tu nombre" required></div><button class="btn ancho">Entrar</button></form>`;
}

function vistaGrupos() {
  const deben = estado.grupos.reduce((a, g) => a + Math.max(0, g.saldo ?? 0), 0);
  const debo = estado.grupos.reduce((a, g) => a + Math.max(0, -(g.saldo ?? 0)), 0);
  const yo = persona(estado.yo);
  $app.innerHTML = `<div class="barra"><h1>Mis grupos</h1><button class="ico" data-accion="salir" title="Cambiar de usuario">${avatar(yo)}</button></div>
    <div class="resumen"><div><small>Te deben</small><b class="positivo">${euros(deben)}</b></div><div><small>Debes</small><b class="negativo">${euros(debo)}</b></div><div><small>Saldo total</small><b class="${clase(deben - debo)}">${euros(deben - debo)}</b></div></div>
    <div class="lista">${estado.grupos.length ? estado.grupos.map((g) => `<button class="fila" data-grupo="${g.id}"><span class="emoji">${esc(g.emoji)}</span>
      <span class="cuerpo"><span class="titulo">${esc(g.nombre)}</span><span class="sub">${g.miembros.length} personas</span><div class="caras">${g.miembros.slice(0, 5).map((m) => avatar(m, 'p')).join('')}</div></span>
      <span class="der">${g.saldo > 0 ? `<span class="positivo">te deben<b>${euros(g.saldo)}</b></span>` : g.saldo < 0 ? `<span class="negativo">debes<b>${euros(-g.saldo)}</b></span>` : '<span class="neutro">saldado</span>'}</span></button>`).join('')
      : '<div class="vacio"><div class="grande">🏝️</div><p>Aún no tienes grupos.<br>Crea uno para empezar a repartir gastos.</p></div>'}</div>
    <button class="fab" data-accion="nuevo-grupo">＋ Nuevo grupo</button>`;
}

function vistaGrupo() {
  const g = estado.grupo, miSaldo = g.saldos[estado.yo] ?? 0;
  const cabecera = `<div class="barra"><button class="ico" data-accion="volver">←</button><h1>${esc(g.nombre)}</h1><button class="ico" data-accion="anadir-miembro" title="Añadir persona">👤＋</button></div>
    <div class="cabecera-grupo"><span class="emoji">${esc(g.emoji)}</span><div style="flex:1"><b style="font-size:18px">${esc(g.nombre)}</b><br><small>${g.miembros.length} personas · gastado ${euros(g.total)}</small></div>
    <div style="text-align:right;font-size:13px"><span class="${clase(miSaldo)}">${miSaldo > 0 ? 'te deben' : miSaldo < 0 ? 'debes' : 'estás al día'}<b style="display:block;font-size:17px">${miSaldo ? euros(Math.abs(miSaldo)) : '✓'}</b></span></div></div>
    <div class="pestanas"><button data-pestana="gastos" class="${estado.pestana === 'gastos' ? 'on' : ''}">Gastos</button><button data-pestana="saldos" class="${estado.pestana === 'saldos' ? 'on' : ''}">Saldos</button></div>`;
  $app.innerHTML = cabecera + (estado.pestana === 'gastos' ? listaGastos(g) : listaSaldos(g)) + `<div class="pie"></div><button class="fab" data-accion="nuevo-gasto">＋ Añadir gasto</button>`;
}

function listaGastos(g) {
  const clave = (x) => x.fecha + String(x.id).padStart(6, '0');
  const eventos = [...g.gastos.map((x) => ({ ...x, tipo: 'gasto' })), ...g.pagos.map((x) => ({ ...x, tipo: 'pago' }))].sort((a, b) => clave(b).localeCompare(clave(a)));
  if (!eventos.length) return '<div class="lista"><div class="vacio"><div class="grande">🧾</div><p>Todavía no hay gastos.<br>Pulsa «Añadir gasto» para el primero.</p></div></div>';
  let mes = '', html = '<div class="lista">';
  for (const e of eventos) {
    const d = new Date(e.fecha + 'T12:00');
    const m = d.toLocaleDateString('es-ES', { month: 'long', year: 'numeric' });
    if (m !== mes) { html += `<div class="mes">${m}</div>`; mes = m; }
    const fecha = `<span class="fecha"><b>${d.getDate()}</b>${d.toLocaleDateString('es-ES', { month: 'short' }).replace('.', '')}</span>`;
    if (e.tipo === 'pago') {
      html += `<div class="fila">${fecha}<span class="emoji">🤝</span><span class="cuerpo"><span class="titulo">${esc(nombre(e.de_id))} ${verbo(e.de_id, 'pagaste', 'pagó')} a ${e.a_id === estado.yo ? 'ti' : esc(nombre(e.a_id))}</span><span class="sub">Liquidación</span></span><span class="der"><b class="neutro">${euros(e.cent)}</b></span></div>`;
      continue;
    }
    const miParte = e.reparto.find((r) => r.persona_id === estado.yo)?.cent ?? 0;
    const neto = (e.pagador_id === estado.yo ? e.cent : 0) - miParte;
    const der = neto > 0 ? `<span class="positivo">prestaste<b>${euros(neto)}</b></span>` : neto < 0 ? `<span class="negativo">te prestaron<b>${euros(-neto)}</b></span>` : '<span class="neutro">no participas</span>';
    html += `<button class="fila" data-gasto="${e.id}">${fecha}<span class="emoji">${esc(e.categoria)}</span><span class="cuerpo"><span class="titulo">${esc(e.descripcion)}</span><span class="sub">${esc(nombre(e.pagador_id))} ${verbo(e.pagador_id, 'pagaste', 'pagó')} ${euros(e.cent)}</span></span><span class="der">${der}</span></button>`;
    if (estado.abierto === e.id) {
      html += `<div class="detalle">${e.reparto.map((r) => `<div><span>${esc(nombre(r.persona_id))} ${verbo(r.persona_id, 'debes', 'debe')}</span><b>${euros(r.cent)}</b></div>`).join('')}
        <div style="margin-top:8px"><button class="btn sec peq" data-borrar="${e.id}">🗑 Eliminar gasto</button></div></div>`;
    }
  }
  return html + '</div>';
}

function listaSaldos(g) {
  const maxAbs = Math.max(1, ...Object.values(g.saldos).map(Math.abs));
  const personas = g.miembros.map((p) => `<div class="fila">${avatar(p)}<span class="cuerpo"><span class="titulo">${esc(p.id === estado.yo ? 'Tú' : p.nombre)}</span>
    <span class="sub ${clase(g.saldos[p.id])}">${g.saldos[p.id] > 0 ? verbo(p.id, 'recibes', 'recibe') : g.saldos[p.id] < 0 ? verbo(p.id, 'debes', 'debe') : 'al día'} <b>${euros(Math.abs(g.saldos[p.id]))}</b></span>
    <div style="height:5px;border-radius:3px;margin-top:5px;width:${Math.round(Math.abs(g.saldos[p.id]) / maxAbs * 100)}%;background:${g.saldos[p.id] >= 0 ? 'var(--verde)' : 'var(--naranja)'}"></div></span></div>`).join('');
  const deudas = g.deudas.length ? g.deudas.map((d) => `<div class="deuda">${avatar(persona(d.de))}<span class="texto"><b>${esc(nombre(d.de))}</b> ${d.de === estado.yo ? 'debes' : 'debe'} <b class="negativo">${euros(d.cent)}</b> a <b>${d.a === estado.yo ? 'ti' : esc(nombre(d.a))}</b></span>
    ${d.de === estado.yo || d.a === estado.yo ? `<button class="btn peq" data-liquidar="${d.de}:${d.a}:${d.cent}">Liquidar</button>` : ''}</div>`).join('')
    : '<div class="vacio" style="padding:24px"><div class="grande">🎉</div><p>¡Todo saldado!</p></div>';
  return `<div class="mes">Cómo saldar las cuentas</div><div class="lista" style="flex:none">${deudas}</div><div class="mes">Saldo de cada persona</div><div class="lista">${personas}</div>`;
}

// ---------- Hojas modales ----------
function abrirHoja(html) { $hoja.innerHTML = `<div class="panel">${html}</div>`; $hoja.hidden = false; $hoja.querySelector('input')?.focus(); }
const cerrarHoja = () => { $hoja.hidden = true; $hoja.innerHTML = ''; };
const errorHoja = (m) => { let e = $hoja.querySelector('.error'); if (!e) { e = document.createElement('div'); e.className = 'error'; $hoja.querySelector('form').prepend(e); } e.textContent = m; };

function hojaGasto() {
  const g = estado.grupo;
  abrirHoja(`<h2>Nuevo gasto</h2><form data-form="gasto">
    <div class="campo"><label>Descripción</label><input name="descripcion" placeholder="Cena, gasolina, alquiler…" required></div>
    <div class="campo"><label>Importe</label><div class="importe"><input name="importe" type="number" step="0.01" min="0.01" inputmode="decimal" placeholder="0,00" required><span>€</span></div></div>
    <div class="campo"><label>Categoría</label><div class="categorias" data-categorias>${CATEGORIAS.map((c, i) => `<button type="button" data-cat="${c}" class="${i ? '' : 'on'}">${c}</button>`).join('')}</div></div>
    <div class="campo"><label>Pagado por</label><select name="pagador">${g.miembros.map((m) => `<option value="${m.id}" ${m.id === estado.yo ? 'selected' : ''}>${esc(m.id === estado.yo ? 'Tú' : m.nombre)}</option>`).join('')}</select></div>
    <div class="campo"><label>Fecha</label><input name="fecha" type="date" value="${new Date().toISOString().slice(0, 10)}"></div>
    <div class="segmento" data-modo><button type="button" data-m="igual" class="on">A partes iguales</button><button type="button" data-m="exacto">Importes exactos</button></div>
    <div data-reparto>${g.miembros.map((m) => `<label class="marca">${avatar(m)}<span class="nombre">${esc(m.id === estado.yo ? 'Tú' : m.nombre)}</span><input class="num" data-parte="${m.id}" type="number" step="0.01" min="0" placeholder="0,00" hidden><input type="checkbox" data-part="${m.id}" checked></label>`).join('')}</div>
    <p data-resumen style="margin:10px 0;color:var(--gris);font-size:13px"></p>
    <button class="btn ancho">Guardar gasto</button></form>`);
  actualizarResumenGasto();
}

const modoGasto = () => $hoja.querySelector('[data-modo] .on').dataset.m;
function actualizarResumenGasto() {
  const f = $hoja.querySelector('form[data-form="gasto"]'); if (!f) return;
  const total = Math.round(Number(f.importe.value || 0) * 100), r = $hoja.querySelector('[data-resumen]');
  if (modoGasto() === 'igual') {
    const n = f.querySelectorAll('[data-part]:checked').length;
    r.textContent = n && total ? `${euros(Math.floor(total / n))} por persona (${n})` : '';
  } else {
    const suma = [...f.querySelectorAll('[data-parte]')].reduce((a, i) => a + Math.round(Number(i.value || 0) * 100), 0);
    r.innerHTML = `Asignado ${euros(suma)} de ${euros(total)} · <b class="${suma === total ? 'positivo' : 'negativo'}">${suma === total ? 'cuadra ✓' : `faltan ${euros(total - suma)}`}</b>`;
  }
}

function hojaGrupo() {
  abrirHoja(`<h2>Nuevo grupo</h2><form data-form="grupo">
    <div class="campo"><label>Nombre</label><input name="nombre" placeholder="Viaje a Lisboa, Piso…" required></div>
    <div class="campo"><label>Icono</label><div class="categorias" data-categorias>${['👥', '🏠', '✈️', '🏖️', '🍻', '🎓', '❤️', '🚗'].map((c, i) => `<button type="button" data-cat="${c}" class="${i ? '' : 'on'}">${c}</button>`).join('')}</div></div>
    <div class="campo"><label>Otras personas (separadas por comas)</label><input name="miembros" placeholder="Lucía, Marcos, Ana"></div>
    <button class="btn ancho">Crear grupo</button></form>`);
}
function hojaMiembro() {
  abrirHoja(`<h2>Añadir persona</h2><form data-form="miembro"><div class="campo"><label>Nombre</label><input name="nombre" required></div><button class="btn ancho">Añadir al grupo</button></form>`);
}

// ---------- Acciones ----------
const ir = (hash) => { location.hash = hash; };
async function pintar() {
  try {
    estado.personas = await api('/personas');
    if (!estado.yo || !persona(estado.yo)) return vistaEntrar();
    const m = location.hash.match(/^#\/grupo\/(\d+)/);
    if (m) { estado.grupo = await api('/grupos/' + m[1]); vistaGrupo(); }
    else { estado.grupos = await api('/grupos?yo=' + estado.yo); vistaGrupos(); }
  } catch (e) { $app.innerHTML = `<div class="vacio"><p>${esc(e.message)}</p></div>`; }
}
window.addEventListener('hashchange', () => { estado.pestana = 'gastos'; estado.abierto = null; pintar(); });

document.addEventListener('click', async (ev) => {
  const t = ev.target.closest('button');
  if (!t) { if (ev.target === $hoja) cerrarHoja(); return; }
  const d = t.dataset;
  try {
    if (d.yo) { estado.yo = Number(d.yo); localStorage.setItem('yo', d.yo); location.hash === '#/' ? pintar() : ir('#/'); }
    else if (d.grupo) ir('#/grupo/' + d.grupo);
    else if (d.accion === 'volver') ir('#/');
    else if (d.accion === 'salir') { localStorage.removeItem('yo'); estado.yo = null; pintar(); }
    else if (d.accion === 'nuevo-grupo') hojaGrupo();
    else if (d.accion === 'nuevo-gasto') hojaGasto();
    else if (d.accion === 'anadir-miembro') hojaMiembro();
    else if (d.pestana) { estado.pestana = d.pestana; vistaGrupo(); }
    else if (d.gasto) { estado.abierto = estado.abierto === Number(d.gasto) ? null : Number(d.gasto); vistaGrupo(); }
    else if (d.borrar) { estado.grupo = await api('/gastos/' + d.borrar, 'DELETE'); estado.abierto = null; vistaGrupo(); }
    else if (d.liquidar) {
      const [de, a, c] = d.liquidar.split(':').map(Number);
      estado.grupo = await api(`/grupos/${estado.grupo.id}/pagos`, 'POST', { de, a, importe: c / 100 }); vistaGrupo();
    }
    else if (d.cat) t.parentElement.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b === t));
    else if (d.m) {
      t.parentElement.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b === t));
      const exacto = d.m === 'exacto';
      $hoja.querySelectorAll('[data-parte]').forEach((i) => { i.hidden = !exacto; });
      $hoja.querySelectorAll('[data-part]').forEach((i) => { i.hidden = exacto; });
      actualizarResumenGasto();
    }
  } catch (e) { alert(e.message); }
});
document.addEventListener('input', actualizarResumenGasto);
document.addEventListener('change', actualizarResumenGasto);

document.addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const f = ev.target, tipo = f.dataset.form;
  try {
    if (f.hasAttribute('data-nueva-persona')) {
      const p = await api('/personas', 'POST', { nombre: f.nombre.value });
      estado.yo = p.id; localStorage.setItem('yo', p.id); return pintar();
    }
    const cat = f.querySelector('[data-categorias] .on')?.dataset.cat;
    if (tipo === 'grupo') {
      const g = await api('/grupos', 'POST', { nombre: f.nombre.value, emoji: cat, creador: estado.yo, miembros: f.miembros.value.split(',').map((x) => x.trim()).filter(Boolean) });
      cerrarHoja(); ir('#/grupo/' + g.id);
    } else if (tipo === 'miembro') {
      estado.grupo = await api(`/grupos/${estado.grupo.id}/miembros`, 'POST', { nombre: f.nombre.value }); cerrarHoja(); vistaGrupo();
    } else if (tipo === 'gasto') {
      const cuerpo = { descripcion: f.descripcion.value, importe: f.importe.value, pagador: f.pagador.value, fecha: f.fecha.value, categoria: cat, modo: modoGasto() };
      if (cuerpo.modo === 'exacto') cuerpo.partes = Object.fromEntries([...f.querySelectorAll('[data-parte]')].map((i) => [i.dataset.parte, i.value]));
      else cuerpo.participantes = [...f.querySelectorAll('[data-part]:checked')].map((i) => Number(i.dataset.part));
      estado.grupo = await api(`/grupos/${estado.grupo.id}/gastos`, 'POST', cuerpo); cerrarHoja(); estado.pestana = 'gastos'; vistaGrupo();
    }
  } catch (e) { errorHoja(e.message); }
});

pintar();
