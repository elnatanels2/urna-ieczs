# Urna eletrônica com voto impresso verificável

Sistema de votação interna (associação, igreja, cooperativa) com cabine, mesário, administração, auditoria e cédula impressa conferida pelo eleitor antes de entrar na apuração. A versão exibida no menu está em `frontend/src/app/versao.ts`.

Este sistema não é urna oficial do TSE nem do TSJE.

## Telas

| Papel | Endereço | Função |
|---|---|---|
| Login | `/` | Entrada de administrador, mesário e auditor |
| Administrador | `/admin` | Urnas, candidatos, zerésima, abertura, encerramento e apuração |
| Mesário | `/mesario` | Escolhe a urna e libera o eleitor pelo CPF |
| Eleitor | `/urna/IDENTIFICADOR` | Vota na cabine depois da liberação do mesário |
| Auditor | `/auditor` | Cadeia de integridade, conciliação papel/digital e boletim |
| Qualquer pessoa | `/validar` | Confere o código do papel sem identificar quem votou |

Cada computador de urna abre `http://IP-DO-SERVIDOR:4200/urna/IDENTIFICADOR` (por exemplo `http://192.168.0.10:4200/urna/SECAO-1`). O identificador é o cadastrado no painel do administrador.

## Como rodar

Pré-requisitos: Node.js 24 e PostgreSQL 16, ou Docker.

### Docker

```bash
docker compose up --build
```

A interface fica em `http://localhost:8080` e a API em `http://localhost:3000`.

### Nesta máquina

```bash
psql -d postgres -c "CREATE ROLE urna LOGIN PASSWORD 'urna';"
psql -d postgres -c "CREATE DATABASE urna OWNER urna;"

cd backend
npm install
DATABASE_URL=postgres://urna:urna@localhost:5432/urna npm run start

cd ../frontend
npm install
npm start
```

Abra `http://127.0.0.1:4200`. O endereço `Network` que o Angular mostra no terminal serve para os outros computadores da mesma rede.

Contas gravadas na base de demonstração (troque antes de uma eleição real): administrador `admin` / `admin123`, mesário `mesario` / `mesario123`, auditor `auditor` / `auditor123`.

## Instalação da urna

O computador da cabine só abre o site, o QZ Tray e a impressora térmica. O passo a passo está em [instalacao/LEIA-ME.md](instalacao/LEIA-ME.md).

## O que entra no repositório

O código, a documentação e os scripts de instalação. Ficam de fora `node_modules`, a pasta de build, o cache do Angular, o arquivo `.env`, fotos de candidatos e as chaves em `backend/data`.

## Documentação

- [docs/APRESENTACAO-CLIENTE.md](docs/APRESENTACAO-CLIENTE.md) — o que o sistema faz no dia da eleição
- [docs/ARQUITETURA.md](docs/ARQUITETURA.md) — módulos e fluxo
- [docs/VVPAT.md](docs/VVPAT.md) — voto impresso conferível
- [docs/CONTRATOS.md](docs/CONTRATOS.md) — contratos da API
- [documentacao-eleicao/LEIA-ME.txt](documentacao-eleicao/LEIA-ME.txt) — pacote para anexar à ata
