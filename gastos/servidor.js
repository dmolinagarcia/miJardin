// Gastos compartidos: servidor sin dependencias (node:http + node:sqlite).
import http from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, existsSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = fileURLToPath(new URL('.', import.meta.url));
const PUERTO = Number(process.env.PUERTO || 8090);
const db = new DatabaseSync(process.env.BD || join(RAIZ, 'gastos.db'));
db.exec(`
PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS personas (id INTEGER PRIMARY KEY, nombre TEXT NOT NULL, color INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS grupos (id INTEGER PRIMARY KEY, nombre TEXT NOT NULL, emoji TEXT NOT NULL DEFAULT '👥');
CREATE TABLE IF NOT EXISTS miembros (grupo_id INTEGER NOT NULL REFERENCES grupos(id) ON DELETE CASCADE, persona_id INTEGER NOT NULL REFERENCES personas(id), PRIMARY KEY (grupo_id, persona_id));
CREATE TABLE IF NOT EXISTS gastos (id INTEGER PRIMARY KEY, grupo_id INTEGER NOT NULL REFERENCES grupos(id) ON DELETE CASCADE, descripcion TEXT NOT NULL, cent INTEGER NOT NULL, pagador_id INTEGER NOT NULL REFERENCES personas(id), fecha TEXT NOT NULL, categoria TEXT NOT NULL DEFAULT '🧾');
CREATE TABLE IF NOT EXISTS reparto (gasto_id INTEGER NOT NULL REFERENCES gastos(id) ON DELETE CASCADE, persona_id INTEGER NOT NULL REFERENCES personas(id), cent INTEGER NOT NULL, PRIMARY KEY (gasto_id, persona_id));
CREATE TABLE IF NOT EXISTS pagos (id INTEGER PRIMARY KEY, grupo_id INTEGER NOT NULL REFERENCES grupos(id) ON DELETE CASCADE, de_id INTEGER NOT NULL REFERENCES personas(id), a_id INTEGER NOT NULL REFERENCES personas(id), cent INTEGER NOT NULL, fecha TEXT NOT NULL);
`);

class ErrorApi extends Error { constructor(msg, estado = 400) { super(msg); this.estado = estado; } }
const exigir = (cond, msg) => { if (!cond) throw new ErrorApi(msg); };
const hoy = () => new Date().toISOString().slice(0, 10);
const todos = (sql, ...p) => db.prepare(sql).all(...p);
const uno = (sql, ...p) => db.prepare(sql).get(...p);
const ejecutar = (sql, ...p) => db.prepare(sql).run(...p);
const transaccion = (fn) => { db.exec('BEGIN'); try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; } };

// Reparte `total` céntimos entre `ids` a partes iguales; el resto va a los primeros.
export function repartoIgual(total, ids) {
  const base = Math.floor(total / ids.length);
  let resto = total - base * ids.length;
  return Object.fromEntries(ids.map((id) => [id, base + (resto-- > 0 ? 1 : 0)]));
}

// Saldo de cada persona del grupo (positivo: le deben; negativo: debe).
function saldos(grupoId) {
  const s = new Map(todos('SELECT persona_id FROM miembros WHERE grupo_id = ?', grupoId).map((m) => [m.persona_id, 0]));
  const suma = (id, c) => s.set(id, (s.get(id) ?? 0) + c);
  for (const g of todos('SELECT id, pagador_id, cent FROM gastos WHERE grupo_id = ?', grupoId)) {
    suma(g.pagador_id, g.cent);
    for (const r of todos('SELECT persona_id, cent FROM reparto WHERE gasto_id = ?', g.id)) suma(r.persona_id, -r.cent);
  }
  for (const p of todos('SELECT de_id, a_id, cent FROM pagos WHERE grupo_id = ?', grupoId)) { suma(p.de_id, p.cent); suma(p.a_id, -p.cent); }
  return s;
}

// Simplifica deudas: el mayor deudor paga al mayor acreedor, hasta saldar todo.
export function simplificar(mapa) {
  const deben = [], reciben = [];
  for (const [id, c] of mapa) { if (c < 0) deben.push([id, -c]); else if (c > 0) reciben.push([id, c]); }
  const orden = (a, b) => b[1] - a[1];
  const res = [];
  while (deben.length && reciben.length) {
    deben.sort(orden); reciben.sort(orden);
    const m = Math.min(deben[0][1], reciben[0][1]);
    res.push({ de: deben[0][0], a: reciben[0][0], cent: m });
    deben[0][1] -= m; reciben[0][1] -= m;
    if (!deben[0][1]) deben.shift();
    if (!reciben[0][1]) reciben.shift();
  }
  return res;
}

function detalleGrupo(id) {
  const g = uno('SELECT * FROM grupos WHERE id = ?', id);
  if (!g) throw new ErrorApi('Grupo no encontrado', 404);
  const miembros = todos('SELECT p.* FROM personas p JOIN miembros m ON m.persona_id = p.id WHERE m.grupo_id = ? ORDER BY p.nombre', id);
  const gastos = todos('SELECT * FROM gastos WHERE grupo_id = ? ORDER BY fecha DESC, id DESC', id)
    .map((x) => ({ ...x, reparto: todos('SELECT persona_id, cent FROM reparto WHERE gasto_id = ?', x.id) }));
  const pagos = todos('SELECT * FROM pagos WHERE grupo_id = ? ORDER BY fecha DESC, id DESC', id);
  const mapa = saldos(id);
  return {
    ...g, miembros, gastos, pagos,
    total: gastos.reduce((a, x) => a + x.cent, 0),
    saldos: Object.fromEntries(mapa),
    deudas: simplificar(mapa),
  };
}

function listaGrupos(yo) {
  return todos('SELECT * FROM grupos ORDER BY id DESC').map((g) => {
    const mapa = saldos(g.id);
    const miembros = todos('SELECT p.id, p.nombre, p.color FROM personas p JOIN miembros m ON m.persona_id = p.id WHERE m.grupo_id = ?', g.id);
    return { ...g, miembros, saldo: mapa.get(yo) ?? null };
  });
}

const cent = (x) => { const n = Math.round(Number(x) * 100); exigir(Number.isFinite(n) && n > 0, 'El importe debe ser mayor que cero'); return n; };
const texto = (x, msg) => { const t = String(x ?? '').trim(); exigir(t, msg); return t.slice(0, 80); };
function persona(nombre) {
  const n = texto(nombre, 'Falta el nombre');
  const e = uno('SELECT * FROM personas WHERE nombre = ? COLLATE NOCASE', n);
  if (e) return e;
  const { lastInsertRowid } = ejecutar('INSERT INTO personas (nombre, color) VALUES (?, ?)', n, uno('SELECT COUNT(*) c FROM personas').c % 8);
  return uno('SELECT * FROM personas WHERE id = ?', lastInsertRowid);
}
const esMiembro = (g, p) => !!uno('SELECT 1 FROM miembros WHERE grupo_id = ? AND persona_id = ?', g, p);

const rutas = [
  ['GET', /^\/api\/personas$/, () => todos('SELECT * FROM personas ORDER BY nombre')],
  ['POST', /^\/api\/personas$/, (_, c) => persona(c.nombre)],
  ['GET', /^\/api\/grupos$/, (_, __, q) => listaGrupos(Number(q.get('yo')))],
  ['POST', /^\/api\/grupos$/, (_, c) => transaccion(() => {
    const nombre = texto(c.nombre, 'Falta el nombre del grupo');
    const { lastInsertRowid: id } = ejecutar('INSERT INTO grupos (nombre, emoji) VALUES (?, ?)', nombre, String(c.emoji || '👥').slice(0, 8));
    const ids = [...new Set([Number(c.creador), ...(c.miembros || []).map((n) => persona(n).id)])].filter(Boolean);
    exigir(ids.length, 'El grupo necesita al menos un miembro');
    for (const p of ids) ejecutar('INSERT INTO miembros VALUES (?, ?)', id, p);
    return detalleGrupo(id);
  })],
  ['GET', /^\/api\/grupos\/(\d+)$/, ([, id]) => detalleGrupo(Number(id))],
  ['POST', /^\/api\/grupos\/(\d+)\/miembros$/, ([, id], c) => { const p = persona(c.nombre); ejecutar('INSERT OR IGNORE INTO miembros VALUES (?, ?)', Number(id), p.id); return detalleGrupo(Number(id)); }],
  ['DELETE', /^\/api\/grupos\/(\d+)$/, ([, id]) => { ejecutar('DELETE FROM grupos WHERE id = ?', Number(id)); return { ok: true }; }],
  ['POST', /^\/api\/grupos\/(\d+)\/gastos$/, ([, id], c) => transaccion(() => {
    const gid = Number(id), total = cent(c.importe), pagador = Number(c.pagador);
    const desc = texto(c.descripcion, 'Falta la descripción');
    exigir(esMiembro(gid, pagador), 'El pagador no pertenece al grupo');
    let partes;
    if (c.modo === 'exacto') {
      partes = Object.fromEntries(Object.entries(c.partes || {}).map(([k, v]) => [Number(k), Math.round(Number(v) * 100)]).filter(([, v]) => v > 0));
      exigir(Object.keys(partes).length, 'Indica quién participa');
      exigir(Object.values(partes).reduce((a, b) => a + b, 0) === total, 'Las partes no suman el importe');
    } else {
      const ids = [...new Set((c.participantes || []).map(Number))];
      exigir(ids.length, 'Indica quién participa');
      partes = repartoIgual(total, ids);
    }
    for (const p of Object.keys(partes)) exigir(esMiembro(gid, Number(p)), 'Participante ajeno al grupo');
    const { lastInsertRowid: gasto } = ejecutar('INSERT INTO gastos (grupo_id, descripcion, cent, pagador_id, fecha, categoria) VALUES (?, ?, ?, ?, ?, ?)',
      gid, desc, total, pagador, /^\d{4}-\d{2}-\d{2}$/.test(c.fecha) ? c.fecha : hoy(), String(c.categoria || '🧾').slice(0, 8));
    for (const [p, v] of Object.entries(partes)) ejecutar('INSERT INTO reparto VALUES (?, ?, ?)', gasto, Number(p), v);
    return detalleGrupo(gid);
  })],
  ['DELETE', /^\/api\/gastos\/(\d+)$/, ([, id]) => {
    const g = uno('SELECT grupo_id FROM gastos WHERE id = ?', Number(id));
    exigir(g, 'Gasto no encontrado'); ejecutar('DELETE FROM gastos WHERE id = ?', Number(id)); return detalleGrupo(g.grupo_id);
  }],
  ['POST', /^\/api\/grupos\/(\d+)\/pagos$/, ([, id], c) => {
    const gid = Number(id), de = Number(c.de), a = Number(c.a);
    exigir(de !== a && esMiembro(gid, de) && esMiembro(gid, a), 'Pago no válido');
    ejecutar('INSERT INTO pagos (grupo_id, de_id, a_id, cent, fecha) VALUES (?, ?, ?, ?, ?)', gid, de, a, cent(c.importe), hoy());
    return detalleGrupo(gid);
  }],
];

const TIPOS = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml' };

export const servidor = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const enviar = (estado, cuerpo, tipo = 'application/json; charset=utf-8') => { res.writeHead(estado, { 'Content-Type': tipo }); res.end(cuerpo); };
  try {
    if (url.pathname.startsWith('/api/')) {
      let cuerpo = '';
      for await (const t of req) { cuerpo += t; if (cuerpo.length > 1e6) throw new ErrorApi('Cuerpo demasiado grande', 413); }
      const datos = cuerpo ? JSON.parse(cuerpo) : {};
      for (const [metodo, re, fn] of rutas) {
        const m = metodo === req.method && url.pathname.match(re);
        if (m) return enviar(200, JSON.stringify(fn(m, datos, url.searchParams)));
      }
      throw new ErrorApi('No encontrado', 404);
    }
    const ruta = normalize(url.pathname === '/' ? '/index.html' : url.pathname);
    const archivo = join(RAIZ, 'publico', ruta);
    if (ruta.includes('..') || !existsSync(archivo)) return enviar(404, 'No encontrado', 'text/plain');
    enviar(200, readFileSync(archivo), TIPOS[extname(archivo)] || 'application/octet-stream');
  } catch (e) {
    enviar(e.estado || (e instanceof SyntaxError ? 400 : 500), JSON.stringify({ error: e.estado ? e.message : e instanceof SyntaxError ? 'JSON no válido' : 'Error interno' }));
    if (!e.estado && !(e instanceof SyntaxError)) console.error(e);
  }
});

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  servidor.listen(PUERTO, () => console.log(`Gastos compartidos en http://localhost:${PUERTO}`));
}
