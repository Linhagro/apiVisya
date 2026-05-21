const fetch = (...args) => import('node-fetch').then(({default: f}) => f(...args));

const base = 'http://localhost:3000/api/v1';

const endpoints = [
  '/ping',
  '/test-db',
  '/health',
  '/clientes',
  '/logistica/clientes?nome=JOAO',
  '/vendedores',
  '/carteira?codvend=148',
  '/pedidos-pendentes',
  '/contatos?empresa=linhagro',
  '/despesas?mes=2026-03&empresa=linhagro',
  '/despesas-financeiro?empresa=linhagro',
  '/inadimplencia/dashboard?dataIni=2025-01-01&dataFim=2025-12-31',
  '/vendas/dashboard?dataIni=2025-01-01&dataFim=2025-12-31',
  '/estoque?codemp=30',
  '/precos?descricao=UREIA',
  '/gamificacao?inicio=2026-01-01&fim=2026-01-31',
  '/geocode?q=Vitoria ES',
  '/logistica/tomtom/incidentes?bbox=-40.5,-20.5,-40,-20'
];

(async () => {
  for (const path of endpoints) {
    try {
      const res = await fetch(base + path);
      console.log(path, '->', res.status);
    } catch (e) {
      console.error(path, '-> ERRO', e.message);
    }
  }
})();
