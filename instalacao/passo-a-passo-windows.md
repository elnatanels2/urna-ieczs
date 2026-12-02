# Urna nova no Windows

Faça estes passos no computador da seção, com a Epson TM-T20 ligada na USB. O computador central já deve estar ligado na mesma rede.

## 1. Preparar o atalho

Abra o PowerShell nesta pasta e rode:

```powershell
powershell -ExecutionPolicy Bypass -File .\instalar.ps1
```

O script pergunta o IP do computador central e o identificador da urna. Ele baixa o QZ Tray 2.3, abre o instalador e deixa o atalho **Abrir Urna** na área de trabalho.

Conclua o instalador do QZ até o fim. Se o Windows pedir permissão, autorize.

## 2. Deixar o QZ aberto

Abra o QZ Tray. O ícone fica na bandeja, perto do relógio. Ele precisa estar aberto sempre que a urna for usada. Nas opções do app, marque para abrir com o Windows.

## 3. Certificado deste Windows

No ícone do QZ:

1. **Advanced** → **Site Manager**.
2. Botão **+** → **Create New**.
3. Confirme criar as chaves, instalar e copiar.
4. Aceite o controle de conta, se o Windows pedir.
5. Na área de trabalho aparece a pasta **QZ Tray Demo Cert**, com `digital-certificate.txt` e `private-key.pem`.

Esse par só vale neste Windows. Outra urna gera o dela.

## 4. Impressora

A TM-T20 precisa existir no Windows com o nome que será escolhido na Administração. Se ela ainda não foi instalada, use o instalador da Epson e anote o nome exato em Configurações → Bluetooth e dispositivos → Impressoras.

1. No navegador deste Windows, abra `http://IP-DO-CENTRAL:4200`.
2. Entre como administrador (`admin` / `admin123` na demonstração).
3. Abra a aba **Impressora**.
4. **Buscar impressoras**. No aviso do QZ, marque **Remember this decision** e clique em **Allow**.
5. Escolha a Epson pelo nome que o Windows mostrou.
6. Cole o conteúdo inteiro de `digital-certificate.txt` em **Certificado**.
7. Cole o conteúdo inteiro de `private-key.pem` em **Chave privada**.
8. **Salvar**.
9. **Testar impressão**. Se o aviso aparecer de novo, marque **Remember** e **Allow** mais esta vez.

Sai uma linha “Teste TM-T20” e o papel corta. A partir daí a janela não deve voltar.

Se o teste não cortar o papel, a impressora está passando pelo driver gráfico. No Windows, instale-a de novo como **Generic / Text Only** (em português, **Genérico / Somente texto**) na porta USB da Epson e escolha esse nome na aba Impressora.

## 5. Abrir a urna

Dê dois cliques em **Abrir Urna** na área de trabalho. A tela da seção abre. O mesário entra com o login de mesário, escolhe esta urna e imprime a zerésima.

## 6. Conferir antes da votação

- O ícone do QZ está na bandeja.
- A zerésima saiu na térmica, com corte, sem a janela do QZ.
- Um voto de ensaio imprime o comprovante e corta.
- O boletim de urna e o boletim A4 continuam no diálogo do navegador. Isso é esperado.
