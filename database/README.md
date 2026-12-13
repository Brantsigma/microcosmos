# database/

Cada universo é um arquivo SQLite próprio (`*.mcosmos`), aberto com o módulo
nativo `node:sqlite` (sem dependência compilada; funciona no Node 22.13+ e no
Electron 45).

O esquema e as migrações estão em `src/persistence/migrations.ts`, para irem
junto no build. Tabelas da v1:

| Tabela | Papel |
|---|---|
| `universe` | metadados: semente, versão do motor, tipo, última hora real vista, velocidade de ausência |
| `events` | diário append-only de tudo que aconteceu |
| `snapshots` | estado completo serializado (diário, ao fechar e após a progressão offline) |
