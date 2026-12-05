import test from 'node:test';
import assert from 'node:assert/strict';
process.env.BD = ':memory:';
const { repartoIgual, simplificar, servidor } = await import('./servidor.js');

test('reparto igual conserva el total', () => {
  const r = repartoIgual(1000, [1, 2, 3]);
  assert.equal(Object.values(r).reduce((a, b) => a + b, 0), 1000);
});
test('simplificar salda todo con pocos pagos', () => {
  const d = simplificar(new Map([[1, 3000], [2, -1000], [3, -2000]]));
  assert.deepEqual(d, [{ de: 3, a: 1, cent: 2000 }, { de: 2, a: 1, cent: 1000 }]);
});
test('API: gasto, saldos y liquidación', async () => {
  await new Promise((r) => servidor.listen(0, r));
  const base = `http://localhost:${servidor.address().port}/api`;
  const llamar = async (ruta, m = 'GET', b) => (await fetch(base + ruta, { method: m, body: b && JSON.stringify(b) })).json();
  const a = await llamar('/personas', 'POST', { nombre: 'Ana' });
  const g = await llamar('/grupos', 'POST', { nombre: 'Piso', creador: a.id, miembros: ['Beto'] });
  const beto = g.miembros.find((m) => m.nombre === 'Beto');
  const r = await llamar(`/grupos/${g.id}/gastos`, 'POST', { descripcion: 'Luz', importe: 50, pagador: a.id, participantes: [a.id, beto.id] });
  assert.equal(r.saldos[a.id], 2500);
  assert.deepEqual(r.deudas, [{ de: beto.id, a: a.id, cent: 2500 }]);
  const l = await llamar(`/grupos/${g.id}/pagos`, 'POST', { de: beto.id, a: a.id, importe: 25 });
  assert.deepEqual(l.deudas, []);
  const mal = await llamar(`/grupos/${g.id}/gastos`, 'POST', { descripcion: 'x', importe: 10, pagador: a.id, modo: 'exacto', partes: { [a.id]: 3 } });
  assert.match(mal.error, /no suman/);
  servidor.close();
});
