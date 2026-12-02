# Urna nova no Mac

Faça estes passos no Mac que ficará na seção, com a Epson TM-T20 ligada na USB. O computador central já deve estar ligado na mesma rede.

## 1. Preparar o atalho

Dê dois cliques em `mac/instalar.command`.

Se o Mac recusar o arquivo, abra o Terminal nessa pasta e rode:

```bash
chmod +x instalar.command
./instalar.command
```

O script pergunta o IP do computador central e o identificador da urna. Ele baixa o QZ Tray 2.3, abre o instalador e deixa o atalho **Abrir Urna** na mesa.

Conclua o instalador do QZ até o fim. Se o macOS pedir para abrir o app baixado da internet, autorize.

## 2. Deixar o QZ aberto

Abra o QZ Tray. O ícone fica na barra de menus, no alto da tela. Ele precisa estar aberto sempre que a urna for usada. Nas opções do app, marque para abrir ao iniciar o Mac.

## 3. Certificado deste Mac

Ainda no ícone do QZ:

1. **Advanced** → **Site Manager**.
2. Botão **+** → **Create New**.
3. Confirme criar as chaves, instalar e copiar.
4. Aceite a senha do Mac se ele pedir.
5. Na mesa aparece a pasta **QZ Tray Demo Cert**, com `digital-certificate.txt` e `private-key.pem`.

Esse par só vale neste Mac. Outra urna gera o dela.

## 4. Impressora

1. No navegador deste Mac, abra `http://IP-DO-CENTRAL:4200`.
2. Entre como administrador (`admin` / `admin123` na demonstração).
3. Abra a aba **Impressora**.
4. **Buscar impressoras**. No aviso do QZ, marque **Remember this decision** e clique em **Allow**.
5. Escolha a Epson. Se a fila raw `TM_T20_RAW` existir, use esse nome. Se não existir, use o nome que o Mac mostrou.
6. Cole o conteúdo inteiro de `digital-certificate.txt` em **Certificado**.
7. Cole o conteúdo inteiro de `private-key.pem` em **Chave privada**.
8. **Salvar**.
9. **Testar impressão**. Se o aviso aparecer de novo, marque **Remember** e **Allow** mais esta vez.

Sai uma linha “Teste TM-T20” e o papel corta. A partir daí a janela não deve voltar.

O macOS atual recusa `lpadmin -m raw` (“filas brutas não são compatíveis”). A fila é criada com o arquivo `mac/tm-t20-raw.ppd`, que só repassa os bytes da térmica.

No Terminal, a partir da pasta `instalacao/mac`:

```bash
lpinfo -v | grep -i epson
sudo lpadmin -p TM_T20_RAW -E -v "COLE-A-LINHA-usb://" -P "$(pwd)/tm-t20-raw.ppd" -o printer-is-shared=false
sudo cupsenable TM_T20_RAW
sudo cupsaccept TM_T20_RAW
```

`COLE-A-LINHA-usb://` é a linha inteira que o `lpinfo` mostrou, por exemplo `usb://EPSON/TM-T20?serial=...`.

Volte na aba Impressora, busque de novo e escolha `TM_T20_RAW`. O script `instalar.command` faz esse mesmo comando quando você cola a URI.

## 5. Abrir a urna

Dê dois cliques em **Abrir Urna** na mesa. A tela da seção abre. O mesário entra com o login de mesário, escolhe esta urna e imprime a zerésima.

## 6. Conferir antes da votação

- O ícone do QZ está na barra de menus.
- A zerésima saiu na térmica, com corte, sem a janela do QZ.
- Um voto de ensaio imprime o comprovante e corta.
- O boletim de urna e o boletim A4 continuam no diálogo do navegador. Isso é esperado.
