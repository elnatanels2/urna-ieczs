# Instalação de uma urna nova

Copie esta pasta para o computador da urna (pendrive ou rede). O sistema em si fica no computador central. A urna só abre o site, o QZ Tray e a impressora térmica.

Escolha um guia e siga na ordem. Não pule o certificado: sem ele a janela de confirmação do QZ volta em toda impressão.

- Mac: [passo-a-passo-mac.md](passo-a-passo-mac.md). O script [mac/instalar.command](mac/instalar.command) baixa o QZ Tray e cria o atalho.
- Windows: [passo-a-passo-windows.md](passo-a-passo-windows.md). O script [windows/instalar.ps1](windows/instalar.ps1) faz o mesmo.

Antes de começar, no computador central:

1. A eleição e a urna já estão cadastradas na Administração. Anote o identificador, por exemplo `SECAO-1`.
2. Anote o IP desse computador na rede, por exemplo `192.168.0.10`. O endereço da urna será `http://192.168.0.10:4200/urna/SECAO-1`.
3. Confirme que outro computador da mesma rede abre esse endereço no navegador.
