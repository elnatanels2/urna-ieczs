# Módulo VVPAT: voto impresso verificável (referência: urna paraguaia)

Objetivo: cada voto digital tem um comprovante em papel conferido pelo próprio eleitor antes de ser contabilizado, e depositado em urna física lacrada, permitindo auditoria independente do software.

## Fluxo
1. Eleitor digita a chapa e aperta CONFIRMA na tela.
2. O sistema NÃO grava o voto ainda. Cria um registro `voto_impresso` com status PENDENTE e envia à impressora um papel com: nome/número da chapa (ou BRANCO/NULO), código de validação aleatório (ex.: 12 caracteres), QR com o hash do voto, eleição e seção.
3. O papel aparece por uma janela transparente (no simulador, a tela "CONFIRA SEU VOTO IMPRESSO") por até 30 segundos. O eleitor não toca o papel.
4. O eleitor escolhe:
   - ACEITO: o voto é gravado (voto + comparecimento na mesma transação), o papel é cortado e cai na urna física lacrada. Status ACEITO.
   - REJEITO ou tempo esgotado: o papel é marcado ANULADO (carimbo "ANULADO" impresso e depositado em compartimento separado), o voto digital não é gravado, o evento vai ao audit_log e o eleitor pode refazer até N vezes (padrão 2). Ao exceder, chama o mesário.
5. O eleitor nunca recebe o papel do voto (evita compra de voto). Recebe apenas o comprovante de comparecimento, sem o conteúdo do voto.

## Sigilo
- O papel NÃO contém matrícula, nome, CPF, horário preciso nem número sequencial que revele a ordem de votação.
- O código de validação é aleatório (CSPRNG), sem relação com o eleitor.
- A ordem física dos papéis na urna não pode ser correlacionada com a ordem de comparecimento: cortar e deixar cair solto, nunca em rolo sequencial.

## Modelo de dados
`voto_impresso` (id, eleicao_id, codigo_validacao UNIQUE, hash_voto, tipo, chapa_numero, status [PENDENTE, ACEITO, ANULADO], bloco_horario, hash_anterior, hash_atual).
Append-only: mudança de status gera novo registro, nunca UPDATE.

## Validação do voto impresso
- Validador público: informa o código ou lê o QR do papel e o sistema confirma se o voto existe, o tipo e se está ACEITO ou ANULADO, sem revelar nada do eleitor.
- Conciliação pós-eleição, comparando papel x digital:
  - Modo completo: o auditor digita ou escaneia (QR) todos os papéis e o sistema compara totais por chapa.
  - Modo amostragem: sorteio verificável (seed registrada no audit_log) de X% das urnas/seções, conferência manual e relatório estatístico.
- Qualquer divergência gera `RelatorioDivergencia` com os códigos envolvidos e bloqueia o status APURADA até um ADMIN registrar a decisão, também auditada.
- A urna física tem lacre numerado registrado no audit_log (colocação, rompimento, abertura).

## Hardware
Interface `ImpressoraVotoPort`: `imprimir(VotoImpressoDTO)`, `cortarEDepositar()`, `anular()`, `status()`.
Adaptadores: `EscPosAdapter` (impressora térmica USB/rede) e `SimuladorAdapter` (PDF e tela, para desenvolvimento e testes).
Falhas (sem papel, papel preso, impressora offline): o voto NÃO é gravado, o evento é logado e o mesário é acionado.

## Critérios de aceite
- Nenhum voto digital é gravado sem papel correspondente em status ACEITO.
- Papel e registro digital têm o mesmo `hash_voto`.
- Cancelamentos são registrados e limitados.
- Conciliação detecta qualquer divergência induzida nos testes.
- Nenhum dado de identificação do eleitor no papel.

## Observação
A urna paraguaia serve como inspiração conceitual (voto impresso conferido pelo eleitor e depositado em urna física). Detalhes exatos de hardware e procedimento oficial do TSJE não estão modelados; consulte a documentação oficial se precisar de aderência estrita.
